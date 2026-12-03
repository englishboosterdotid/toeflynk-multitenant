import { eq, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { ledger, tenants } from '../db/schema'
import { newId } from '../lib/ids'

export function commissionFor(amountIdr: number, bps: number) {
  const commission = Math.round((amountIdr * bps) / 10000)
  return { commission, net: amountIdr - commission }
}

/** Catat penjualan + tambah saldo reseller dalam satu transaksi. */
export async function recordSale(params: {
  tenantId: string
  orderId: string
  amountIdr: number
  memo?: string
}) {
  return db.transaction(async (tx) => {
    const [tenant] = await tx
      .update(tenants)
      .set({ balanceIdr: sql`${tenants.balanceIdr} + ${params.amountIdr}` })
      .where(eq(tenants.id, params.tenantId))
      .returning({ balance: tenants.balanceIdr })

    const balanceAfter = tenant?.balance ?? 0
    await tx.insert(ledger).values({
      id: newId('led'),
      tenantId: params.tenantId,
      type: 'sale',
      orderId: params.orderId,
      amountIdr: params.amountIdr,
      balanceAfter,
      memo: params.memo ?? 'Penjualan paket',
    })
    return balanceAfter
  })
}

export async function recordPayout(params: {
  tenantId: string
  payoutId: string
  amountIdr: number
  memo?: string
}) {
  return db.transaction(async (tx) => {
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, params.tenantId)).limit(1)
    if (!tenant) throw new Error('Tenant tidak ditemukan')
    if (tenant.balanceIdr < params.amountIdr) throw new Error('Saldo tidak mencukupi')

    const [updated] = await tx
      .update(tenants)
      .set({ balanceIdr: sql`${tenants.balanceIdr} - ${params.amountIdr}` })
      .where(eq(tenants.id, params.tenantId))
      .returning({ balance: tenants.balanceIdr })

    await tx.insert(ledger).values({
      id: newId('led'),
      tenantId: params.tenantId,
      type: 'payout',
      payoutId: params.payoutId,
      amountIdr: -params.amountIdr,
      balanceAfter: updated.balance,
      memo: params.memo ?? 'Pencairan saldo',
    })
    return updated.balance
  })
}

export async function adjustBalance(params: {
  tenantId: string
  amountIdr: number
  memo: string
}) {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(tenants)
      .set({ balanceIdr: sql`${tenants.balanceIdr} + ${params.amountIdr}` })
      .where(eq(tenants.id, params.tenantId))
      .returning({ balance: tenants.balanceIdr })

    await tx.insert(ledger).values({
      id: newId('led'),
      tenantId: params.tenantId,
      type: 'adjust',
      amountIdr: params.amountIdr,
      balanceAfter: updated.balance,
      memo: params.memo,
    })
    return updated.balance
  })
}
