import { and, eq, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { packages, subscriptionPlans, tenantSubscriptions } from '../db/schema'

export const TIERS = ['free', 'starter', 'pro', 'business'] as const
export type Tier = (typeof TIERS)[number]

export const TIER_LABEL: Record<Tier, string> = {
  free: 'Free',
  starter: 'Starter',
  pro: 'Pro',
  business: 'Business',
}

export const TIER_LIMITS: Record<Tier, { packages: number; promo: boolean; affiliate: boolean }> = {
  free: { packages: 1, promo: false, affiliate: false },
  starter: { packages: 5, promo: true, affiliate: false },
  pro: { packages: Infinity, promo: true, affiliate: true },
  business: { packages: Infinity, promo: true, affiliate: true },
}

export const TIER_FEATURES: Record<Tier, string[]> = {
  free: ['1 paket', 'Ujian & sertifikat', '1 tenant'],
  starter: ['5 paket', 'Kode promo', 'Panel website', 'Template sertifikat'],
  pro: ['Paket tanpa batas', 'Afiliasi & referral', 'Semua metode pembayaran', 'Template sertifikat'],
  business: ['Semua fitur Pro', 'Custom domain', 'Prioritas dukungan'],
}

export const tierRank = (tier: Tier) => TIERS.indexOf(tier)

/** Dipanggil saat boot: pastikan katalog plan ada dan tenant lama tetap Pro. */
export async function ensureTiers() {
  await db
    .insert(subscriptionPlans)
    .values(
      TIERS.map((tier, index) => ({
        id: `plan_${tier}`,
        tier,
        name: TIER_LABEL[tier],
        priceIdr: [0, 149000, 399000, 999000][index],
        periodDays: 30,
        featuresJson: TIER_FEATURES[tier],
        isActive: true,
        sortOrder: index,
      })),
    )
    .onConflictDoNothing({ target: subscriptionPlans.tier })

  // Tenant yang sudah berjalan sebelum fitur ini ada tidak boleh tiba-tiba
  // turun ke Free dan kehilangan promo/afiliasi yang sudah dipakai.
  await db.execute(sql`
    insert into tenant_subscriptions (tenant_id, tier, status, started_at)
    select id, 'pro', 'active', now() from tenants
    where not exists (select 1 from tenant_subscriptions ts where ts.tenant_id = tenants.id)
    on conflict do nothing
  `)
}

/** Tier aktif saja; yang expired/canceled jatuh ke free. */
export async function activeTier(tenantId: string): Promise<Tier> {
  const [row] = await db
    .select()
    .from(tenantSubscriptions)
    .where(eq(tenantSubscriptions.tenantId, tenantId))
    .limit(1)
  if (!row || row.status !== 'active') return 'free'
  if (row.expiresAt && row.expiresAt <= new Date()) return 'free'
  return row.tier
}

export async function remainingPackages(tenantId: string): Promise<number> {
  const tier = await activeTier(tenantId)
  const limit = TIER_LIMITS[tier].packages
  if (!Number.isFinite(limit)) return Infinity
  const [count] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(packages)
    .where(eq(packages.tenantId, tenantId))
  return Math.max(0, limit - (count?.n ?? 0))
}

/** Paket yang sudah ada tidak pernah dihapus; hanya creation yang dibatasi. */
export async function canCreatePackage(tenantId: string) {
  return (await remainingPackages(tenantId)) > 0
}

export async function tenantWithTier(tenantId: string) {
  const [row] = await db
    .select({ tier: tenantSubscriptions.tier, status: tenantSubscriptions.status, expiresAt: tenantSubscriptions.expiresAt })
    .from(tenantSubscriptions)
    .where(eq(tenantSubscriptions.tenantId, tenantId))
    .limit(1)
  return { tier: row?.tier ?? 'free', status: row?.status ?? 'active', expiresAt: row?.expiresAt ?? null }
}

export async function setTenantTier(params: {
  tenantId: string
  tier: Tier
  periodDays: number | null
}) {
  const now = new Date()
  const expiresAt = params.periodDays
    ? new Date(now.getTime() + params.periodDays * 24 * 60 * 60 * 1000)
    : null
  await db
    .insert(tenantSubscriptions)
    .values({
      tenantId: params.tenantId,
      tier: params.tier,
      status: 'active',
      startedAt: now,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: tenantSubscriptions.tenantId,
      set: { tier: params.tier, status: 'active', startedAt: now, expiresAt },
    })
  return { tier: params.tier, expiresAt }
}

export async function deactivateExpiredSubscriptions() {
  const rows = await db
    .update(tenantSubscriptions)
    .set({ status: 'expired' })
    .where(and(eq(tenantSubscriptions.status, 'active'), sql`${tenantSubscriptions.expiresAt} is not null and ${tenantSubscriptions.expiresAt} <= now()`))
    .returning({ tenantId: tenantSubscriptions.tenantId })
  return rows.length
}

export async function assertFeature(tenantId: string, feature: keyof typeof TIER_LIMITS.free) {
  const tier = await activeTier(tenantId)
  return { allowed: TIER_LIMITS[tier][feature] as boolean, tier }
}
