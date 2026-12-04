import { and, eq, ne, sql } from 'drizzle-orm'
import { config } from '../config'
import { db } from '../db/client'
import { notifications, subscriptionOrders, tenantSubscriptions, tenants } from '../db/schema'
import { newId } from '../lib/ids'
import { midtransSignature } from '../lib/midtrans'
import { mapReconcileOutcome } from '../lib/payment-status'
import type { Tier } from './tiers'

const DAY = 24 * 60 * 60 * 1000

/** Naikkan tier tenant exactly once per invoice. Aman dipanggil webhook + reconcile. */
export async function fulfillSubscriptionOrder(orderId: string) {
  const [order] = await db.select().from(subscriptionOrders).where(eq(subscriptionOrders.id, orderId)).limit(1)
  if (!order) return { ok: false as const, reason: 'order_not_found' }
  if (order.status === 'paid') return { ok: true as const, already: true as const }

  const [tenant] = await db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, order.tenantId))
    .limit(1)
  const now = new Date()
  const startedAt = now
  const expiresAt = new Date(now.getTime() + order.periodDays * DAY)

  const claimed = await db.transaction(async (tx) => {
    const updated = await tx
      .update(subscriptionOrders)
      .set({ status: 'paid', paidAt: now })
      .where(and(eq(subscriptionOrders.id, order.id), ne(subscriptionOrders.status, 'paid')))
      .returning({ id: subscriptionOrders.id })
    if (updated.length === 0) return false

    await tx
      .insert(tenantSubscriptions)
      .values({
        tenantId: order.tenantId,
        tier: order.tier,
        status: 'active',
        startedAt,
        expiresAt,
      })
      .onConflictDoUpdate({
        target: tenantSubscriptions.tenantId,
        set: { tier: order.tier, status: 'active', startedAt, expiresAt },
      })

    await tx.insert(notifications).values({
      id: newId('ntf'),
      tenantId: order.tenantId,
      userId: order.requestedBy,
      type: 'subscription_paid',
      title: 'Langganan aktif',
      body: `Paket ${order.tier} aktif sampai ${expiresAt.toLocaleDateString('id-ID')}.`,
      href: tenant ? `/${tenant.slug}/admin/langganan` : null,
    })
    return true
  })

  return claimed ? { ok: true as const, already: false as const } : { ok: true as const, already: true as const }
}

/** Tandai invoice langganan yang sudah lewat batas pembayaran. */
export async function expireSubscriptionOrders() {
  const rows = await db
    .update(subscriptionOrders)
    .set({ status: 'expired' })
    .where(
      and(
        eq(subscriptionOrders.status, 'pending'),
        sql`${subscriptionOrders.expiresAt} <= now()`,
      ),
    )
    .returning({ id: subscriptionOrders.id })
  return rows.length
}

const apiBase = () =>
  config.midtrans.isProduction ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com'

/** Fallback bila webhook Midtrans tidak sampai. */
export async function reconcileSubscriptionOrder(orderId: string) {
  const [order] = await db.select().from(subscriptionOrders).where(eq(subscriptionOrders.id, orderId)).limit(1)
  if (!order) return { outcome: 'unknown' as const, detail: 'order_not_found' }
  if (order.status === 'paid') return { outcome: 'paid' as const, detail: 'already' }
  if (order.provider !== 'midtrans') return { outcome: 'unknown' as const, detail: 'not_reconcilable' }

  try {
    const res = await fetch(`${apiBase()}/v2/${encodeURIComponent(order.invoiceNo)}/status`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Basic ${Buffer.from(`${config.midtrans.serverKey}:`).toString('base64')}`,
      },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return { outcome: 'unknown' as const, detail: 'status_unavailable' }

    const data: any = await res.json().catch(() => ({}))
    const signature = midtransSignature({
      orderId: String(data.order_id ?? ''),
      statusCode: String(data.status_code ?? ''),
      grossAmount: String(data.gross_amount ?? ''),
      serverKey: config.midtrans.serverKey,
    })
    if (signature !== data.signature_key) return { outcome: 'unknown' as const, detail: 'signature_mismatch' }
    if (Number(data.gross_amount) !== order.amountIdr) {
      return { outcome: 'unknown' as const, detail: 'amount_mismatch' }
    }

    const outcome = mapReconcileOutcome(
      String(data.transaction_status ?? ''),
      String(data.fraud_status ?? 'accept'),
    )
    if (!outcome) return { outcome: 'unknown' as const, detail: 'unrecognised_status' }

    if (outcome === 'paid') {
      const result = await fulfillSubscriptionOrder(order.id)
      return result.ok ? { outcome: 'paid' as const } : { outcome: 'unknown' as const, detail: 'fulfill_failed' }
    }
    if (outcome === 'pending') return { outcome: 'pending' as const }

    await db
      .update(subscriptionOrders)
      .set({ status: outcome === 'expired' ? 'expired' : 'failed' })
      .where(and(eq(subscriptionOrders.id, order.id), eq(subscriptionOrders.status, 'pending')))
    return { outcome }
  } catch (error) {
    return {
      outcome: 'unknown' as const,
      detail: error instanceof Error ? error.message : 'network_error',
    }
  }
}

export const subscriptionTier = (tier: string): Tier =>
  tier === 'starter' || tier === 'pro' || tier === 'business' ? tier : 'free'
