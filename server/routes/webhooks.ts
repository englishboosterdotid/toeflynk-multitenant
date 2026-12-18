import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { db } from '../db/client'
import { orders, subscriptionOrders, webhookEvents } from '../db/schema'
import { newId } from '../lib/ids'
import { recordAudit } from '../services/audit'
import { notifyTenantStaff } from '../services/notifications'
import { getProvider, fulfillOrder } from '../services/payment'
import { fulfillSubscriptionOrder } from '../services/subscriptions'

export const webhookRoutes = new Hono()

webhookRoutes.post('/:provider', async (c) => {
  const name = c.req.param('provider')
  const provider = getProvider()
  if (name !== provider.name) return c.json({ error: 'Provider tidak aktif' }, 404)

  const raw = await c.req.text()
  let body: any
  try {
    body = JSON.parse(raw)
  } catch {
    return c.json({ error: 'Payload tidak valid' }, 400)
  }

  const parsed = provider.parseWebhook(c.req.raw.headers, body)
  if (!parsed) return c.json({ error: 'Signature tidak valid' }, 401)

  const [event] = await db
    .insert(webhookEvents)
    .values({
      id: newId('whk'),
      provider: provider.name,
      eventId: parsed.eventId,
      payloadJson: body,
    })
    .onConflictDoNothing({ target: [webhookEvents.provider, webhookEvents.eventId] })
    .returning()

  if (!event) return c.json({ ok: true, duplicate: true })

  const [order] = await db.select().from(orders).where(eq(orders.invoiceNo, parsed.orderRef)).limit(1)
  const [subscriptionOrder] = order
    ? []
    : await db
        .select()
        .from(subscriptionOrders)
        .where(eq(subscriptionOrders.invoiceNo, parsed.orderRef))
        .limit(1)

  if (!order && !subscriptionOrder) {
    await db
      .update(webhookEvents)
      .set({ processedAt: new Date(), result: 'ignored:order_not_found' })
      .where(eq(webhookEvents.id, event.id))
    return c.json({ ok: true, ignored: 'order_not_found' })
  }

  // Defence in depth: the signature already proves the payload came from the
  // provider, but a mismatched amount means the notification does not describe
  // this order. Refuse rather than grant access for the wrong sum.
  const invoiceNo = order?.invoiceNo ?? subscriptionOrder!.invoiceNo
  const expectedAmount = order?.amountIdr ?? subscriptionOrder!.amountIdr
  if (parsed.amountIdr != null && parsed.amountIdr !== expectedAmount) {
    await db
      .update(webhookEvents)
      .set({ processedAt: new Date(), result: 'ignored:amount_mismatch' })
      .where(eq(webhookEvents.id, event.id))
    console.warn(
      `[webhook] amount mismatch for ${invoiceNo}: provider ${parsed.amountIdr} vs order ${expectedAmount}`,
    )
    return c.json({ ok: true, ignored: 'amount_mismatch' })
  }

  if (subscriptionOrder) {
    switch (parsed.status) {
      case 'paid':
        await fulfillSubscriptionOrder(subscriptionOrder.id)
        break
      case 'failed':
      case 'reversed':
        if (subscriptionOrder.status === 'pending') {
          await db
            .update(subscriptionOrders)
            .set({ status: 'failed' })
            .where(eq(subscriptionOrders.id, subscriptionOrder.id))
        }
        break
      case 'pending':
        break
    }
    await db
      .update(webhookEvents)
      .set({ processedAt: new Date(), result: `subscription:${parsed.status}` })
      .where(eq(webhookEvents.id, event.id))
    return c.json({ ok: true })
  }

  if (!order) return c.json({ ok: true, ignored: 'order_not_found' })

  switch (parsed.status) {
    case 'paid':
      await fulfillOrder(order.id)
      break
    case 'failed':
      // Never downgrade a paid order — late failure notices must not revoke access.
      if (order.status === 'pending') {
        await db.update(orders).set({ status: 'failed' }).where(eq(orders.id, order.id))
      }
      break
    case 'reversed':
      // Refund / chargeback. Order pending cukup digagalkan; order yang sudah
      // lunas ditandai `refunded` dan staf tenant diberi tahu untuk meninjau
      // pencabutan akses (tidak dicabut otomatis agar tidak salah sasaran).
      if (order.status === 'pending') {
        await db.update(orders).set({ status: 'failed' }).where(eq(orders.id, order.id))
      } else if (order.status !== 'refunded') {
        const previousStatus = order.status
        await db
          .update(orders)
          .set({ status: 'refunded', reversedAt: new Date() })
          .where(eq(orders.id, order.id))
        await notifyTenantStaff(order.tenantId, {
          type: 'payment_reversed',
          title: 'Pembayaran dibalik (refund/chargeback)',
          body: `Pesanan ${order.invoiceNo} senilai Rp ${order.amountIdr.toLocaleString('id-ID')} dibalik oleh provider. Tinjau di halaman Pesanan dan cabut akses peserta bila perlu.`,
          href: null,
        })
        await recordAudit({
          tenantId: order.tenantId,
          actorId: null,
          action: 'order.reversed',
          entity: 'order',
          entityId: order.id,
          after: { invoiceNo: order.invoiceNo, amountIdr: order.amountIdr, previousStatus },
        })
      }
      break
    case 'pending':
      // Progress notification — nothing to change.
      break
  }

  await db
    .update(webhookEvents)
    .set({ processedAt: new Date(), result: parsed.status })
    .where(eq(webhookEvents.id, event.id))
  return c.json({ ok: true })
})
