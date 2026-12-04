import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { affiliateConversions, affiliatePayouts, affiliates, ledger, tenants } from '../db/schema'
import { newId } from '../lib/ids'

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0]

export class AffiliatePayoutError extends Error {
  constructor(
    message: string,
    public status: 400 | 404 | 409 | 500 = 400,
  ) {
    super(message)
  }
}

/**
 * Komisi afiliasi sudah dipotong dari saldo tenant saat konversi. Pencairan
 * hanya melepaskan komisi itu ke afiliasi — saldo tenant tidak boleh dipotong
 * dua kali. Jumlah pending ikut dipesan supaya dua pengajuan tidak overlap.
 */
export function availableAffiliatePayoutIdr(earningsIdr: number, reservedIdr: number) {
  return Math.max(0, Math.max(0, earningsIdr) - Math.max(0, reservedIdr))
}

export interface AffiliatePayoutBalance {
  affiliateId: string
  earningsIdr: number
  reservedIdr: number
  paidIdr: number
  availableIdr: number
}

/** Pendapatan komisi dikurangi pengajuan pending/paid; rejected melepaskan cadangan. */
export async function affiliatePayoutBalances(tenantId: string, executor: Executor = db) {
  const [earnings, payouts] = await Promise.all([
    executor
      .select({
        affiliateId: affiliateConversions.affiliateId,
        amount: sql<number>`coalesce(sum(${affiliateConversions.commissionIdr}),0)::int`,
      })
      .from(affiliateConversions)
      .where(and(eq(affiliateConversions.tenantId, tenantId), eq(affiliateConversions.status, 'paid')))
      .groupBy(affiliateConversions.affiliateId),
    executor
      .select({
        affiliateId: affiliatePayouts.affiliateId,
        status: affiliatePayouts.status,
        amount: sql<number>`coalesce(sum(${affiliatePayouts.amountIdr}),0)::int`,
      })
      .from(affiliatePayouts)
      .where(eq(affiliatePayouts.tenantId, tenantId))
      .groupBy(affiliatePayouts.affiliateId, affiliatePayouts.status),
  ])

  const map = new Map<string, AffiliatePayoutBalance>()
  const ensure = (affiliateId: string) => {
    let row = map.get(affiliateId)
    if (!row) {
      row = { affiliateId, earningsIdr: 0, reservedIdr: 0, paidIdr: 0, availableIdr: 0 }
      map.set(affiliateId, row)
    }
    return row
  }

  for (const row of earnings) ensure(row.affiliateId).earningsIdr = row.amount ?? 0
  for (const row of payouts) {
    const entry = ensure(row.affiliateId)
    if (row.status !== 'rejected') entry.reservedIdr += row.amount ?? 0
    if (row.status === 'paid') entry.paidIdr += row.amount ?? 0
  }
  for (const entry of map.values()) {
    entry.availableIdr = availableAffiliatePayoutIdr(entry.earningsIdr, entry.reservedIdr)
  }
  return map
}

export async function listTenantAffiliatePayouts(tenantId: string) {
  const [balances, rows] = await Promise.all([
    affiliatePayoutBalances(tenantId),
    db
      .select({ payout: affiliatePayouts, affiliate: affiliates })
      .from(affiliatePayouts)
      .innerJoin(
        affiliates,
        and(eq(affiliates.id, affiliatePayouts.affiliateId), eq(affiliates.tenantId, affiliatePayouts.tenantId)),
      )
      .where(eq(affiliatePayouts.tenantId, tenantId))
      .orderBy(desc(affiliatePayouts.createdAt))
      .limit(100),
  ])

  return rows.map(({ payout, affiliate }) => ({
    ...payout,
    affiliateCode: affiliate.code,
    affiliateName: affiliate.name,
    affiliateEmail: affiliate.email,
    availableIdr: balances.get(affiliate.id)?.availableIdr ?? 0,
  }))
}

export async function listAffiliatePayoutsForAdmin() {
  const rows = await db
    .select({ payout: affiliatePayouts, affiliate: affiliates, tenant: tenants })
    .from(affiliatePayouts)
    .innerJoin(
      affiliates,
      and(eq(affiliates.id, affiliatePayouts.affiliateId), eq(affiliates.tenantId, affiliatePayouts.tenantId)),
    )
    .innerJoin(tenants, eq(tenants.id, affiliatePayouts.tenantId))
    .orderBy(desc(affiliatePayouts.createdAt))
    .limit(200)

  return rows.map(({ payout, affiliate, tenant }) => ({
    ...payout,
    affiliateCode: affiliate.code,
    affiliateName: affiliate.name ?? affiliate.email,
    affiliateEmail: affiliate.email,
    tenantId: tenant.id,
    tenantName: tenant.name,
    tenantSlug: tenant.slug,
  }))
}

export interface RequestAffiliatePayoutInput {
  tenantId: string
  affiliateId: string
  amountIdr: number
  bank: string
  accountNumber: string
  accountHolder: string
  requestedBy: string
  requestKey?: string
  note?: string
}

/** Membuat pengajuan sekali per requestKey; pengajuan ulang mengembalikan baris lama. */
export async function requestAffiliatePayout(input: RequestAffiliatePayoutInput) {
  return db.transaction(async (tx) => {
    const [affiliate] = await tx
      .select()
      .from(affiliates)
      .where(and(eq(affiliates.id, input.affiliateId), eq(affiliates.tenantId, input.tenantId)))
      .limit(1)
    if (!affiliate) throw new AffiliatePayoutError('Afiliasi tidak ditemukan', 404)

    const requestKey = input.requestKey?.trim() || `auto-${newId('afp')}`
    const findByKey = () =>
      tx
        .select()
        .from(affiliatePayouts)
        .where(and(eq(affiliatePayouts.tenantId, input.tenantId), eq(affiliatePayouts.requestKey, requestKey)))
        .limit(1)

    const [existing] = await findByKey()
    if (existing) return { payout: existing, replayed: true }

    const balances = await affiliatePayoutBalances(input.tenantId, tx)
    const availableIdr = balances.get(affiliate.id)?.availableIdr ?? 0
    if (input.amountIdr > availableIdr) {
      throw new AffiliatePayoutError(
        `Komisi yang tersedia hanya ${availableIdr.toLocaleString('id-ID')}`,
        400,
      )
    }

    const [created] = await tx
      .insert(affiliatePayouts)
      .values({
        id: newId('afp'),
        tenantId: input.tenantId,
        affiliateId: affiliate.id,
        amountIdr: input.amountIdr,
        bank: input.bank,
        accountNumber: input.accountNumber,
        accountHolder: input.accountHolder,
        status: 'pending',
        requestedBy: input.requestedBy,
        requestKey,
        note: input.note?.trim() || null,
      })
      .onConflictDoNothing({ target: [affiliatePayouts.tenantId, affiliatePayouts.requestKey] })
      .returning()

    if (!created) {
      const [raced] = await findByKey()
      if (!raced) throw new AffiliatePayoutError('Gagal membuat pengajuan pencairan', 500)
      return { payout: raced, replayed: true }
    }
    return { payout: created, replayed: false }
  })
}

export interface ReviewAffiliatePayoutInput {
  id: string
  tenantId?: string
  reviewerId: string
  decision: 'paid' | 'rejected'
  proofUrl?: string
  note?: string
}

/**
 * Status berpindah hanya sekali dari pending. Audit ledger sengaja bernilai 0
 * karena komisi sudah dikurangi saat konversi; saldo tenant tidak diubah lagi.
 */
export async function reviewAffiliatePayout(input: ReviewAffiliatePayoutInput) {
  return db.transaction(async (tx) => {
    const [payout] = await tx
      .select()
      .from(affiliatePayouts)
      .where(
        input.tenantId
          ? and(eq(affiliatePayouts.id, input.id), eq(affiliatePayouts.tenantId, input.tenantId))
          : eq(affiliatePayouts.id, input.id),
      )
      .limit(1)
    if (!payout) throw new AffiliatePayoutError('Pencairan tidak ditemukan', 404)
    if (payout.status !== 'pending') throw new AffiliatePayoutError('Pencairan sudah diproses', 409)

    const [updated] = await tx
      .update(affiliatePayouts)
      .set({
        status: input.decision,
        reviewedBy: input.reviewerId,
        reviewedAt: new Date(),
        ...(input.decision === 'paid' ? { proofUrl: input.proofUrl?.trim() || null } : {}),
        ...(input.decision === 'rejected' ? { note: input.note?.trim() || null } : {}),
      })
      .where(and(eq(affiliatePayouts.id, payout.id), eq(affiliatePayouts.status, 'pending')))
      .returning()
    if (!updated) throw new AffiliatePayoutError('Pencairan sudah diproses', 409)

    const [tenant] = await tx
      .select({ balanceIdr: tenants.balanceIdr })
      .from(tenants)
      .where(eq(tenants.id, payout.tenantId))
      .limit(1)

    await tx.insert(ledger).values({
      id: newId('led'),
      tenantId: payout.tenantId,
      type: input.decision === 'paid' ? 'affiliate_payout' : 'affiliate_payout_rejected',
      payoutId: payout.id,
      amountIdr: 0,
      balanceAfter: tenant?.balanceIdr ?? 0,
      memo:
        input.decision === 'paid'
          ? `Komisi afiliasi ${payout.amountIdr} dibayarkan (${payout.id})`
          : `Pengajuan komisi afiliasi ${payout.id} ditolak`,
    })
    return updated
  })
}
