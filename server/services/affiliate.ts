import { and, eq, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { affiliateClicks, affiliateConversions, affiliates, ledger, tenants } from '../db/schema'
import { newId } from '../lib/ids'
import { normalizeCode } from './promo'

export const normalizeAffiliateCode = normalizeCode

/** Komisi afiliasi dihitung dari net reseller, bukan dari gross pembeli. */
export const affiliateCommission = (netIdr: number, commissionBps: number) =>
  Math.round((netIdr * commissionBps) / 10000)

/** Kode afiliasi selalu dijamin milik tenant yang sedang diproses. */
export async function resolveAffiliate(tenantId: string, code: string) {
  const [row] = await db
    .select()
    .from(affiliates)
    .where(
      and(
        eq(affiliates.tenantId, tenantId),
        eq(affiliates.code, normalizeAffiliateCode(code)),
        eq(affiliates.status, 'active'),
      ),
    )
    .limit(1)
  return row ?? null
}

export async function recordAffiliateClick(params: {
  tenantId: string
  affiliateId: string
  path?: string
  ip?: string
  userAgent?: string
}) {
  await db.insert(affiliateClicks).values({
    id: newId('afc'),
    tenantId: params.tenantId,
    affiliateId: params.affiliateId,
    path: params.path ?? null,
    ip: params.ip ?? null,
    userAgent: params.userAgent ?? null,
  })
}

/**
 * Komisi dibayar dari net reseller, bukan dari gross pembeli — jadi tidak
 * mengurangi bagian platform. `onConflictDoNothing` + cek returning membuat
 * pemanggilan ulang (webhook + reconcile) tidak mencatat komisi dua kali.
 */
export async function creditAffiliate(params: {
  tenantId: string
  affiliateId: string
  orderId: string
  netIdr: number
  memo?: string
}) {
  const [affiliate] = await db
    .select()
    .from(affiliates)
    .where(and(eq(affiliates.id, params.affiliateId), eq(affiliates.tenantId, params.tenantId)))
    .limit(1)
  if (!affiliate) return null

  const commissionIdr = affiliateCommission(params.netIdr, affiliate.commissionBps)
  if (commissionIdr <= 0) return null

  return db.transaction(async (tx) => {
    const [conversion] = await tx
      .insert(affiliateConversions)
      .values({
        id: newId('afv'),
        tenantId: params.tenantId,
        affiliateId: affiliate.id,
        orderId: params.orderId,
        commissionIdr,
        status: 'paid',
      })
      .onConflictDoNothing({ target: affiliateConversions.orderId })
      .returning({ id: affiliateConversions.id })
    if (!conversion) return null

    const [updated] = await tx
      .update(tenants)
      .set({ balanceIdr: sql`${tenants.balanceIdr} - ${commissionIdr}` })
      .where(eq(tenants.id, params.tenantId))
      .returning({ balance: tenants.balanceIdr })

    await tx.insert(ledger).values({
      id: newId('led'),
      tenantId: params.tenantId,
      type: 'affiliate_commission',
      orderId: params.orderId,
      amountIdr: -commissionIdr,
      balanceAfter: updated?.balance ?? 0,
      memo: params.memo ?? `Komisi afiliasi ${affiliate.code}`,
    })
    return commissionIdr
  })
}
