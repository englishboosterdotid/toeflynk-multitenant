import { and, eq, isNull, lt, lte, or } from 'drizzle-orm'
import { db } from '../db/client'
import { webhookDeliveries, webhookEndpoints } from '../db/schema'
import { hmac } from '../lib/crypto'
import { newId } from '../lib/ids'

/**
 * Tanda tangan webhook: HMAC-SHA256 dari `${timestamp}.${body}`. Penerima
 * sebaiknya menolak timestamp yang selisihnya lebih dari 5 menit.
 */
export function webhookSignature(secret: string, timestamp: string, body: string) {
  return hmac(secret, `${timestamp}.${body}`)
}

async function postEndpoint(endpoint: typeof webhookEndpoints.$inferSelect, event: string, payload: unknown) {
  const body = JSON.stringify({ event, createdAt: new Date().toISOString(), data: payload })
  const timestamp = String(Math.floor(Date.now() / 1000))
  const res = await fetch(endpoint.url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-toeflynk-event': event,
      'x-toeflynk-timestamp': timestamp,
      'x-toeflynk-signature': webhookSignature(endpoint.secret, timestamp, body),
    },
    body,
    signal: AbortSignal.timeout(10_000),
  })
  return { ok: res.ok, status: res.status }
}

/** Kirim ke semua endpoint tenant yang berlangganan event. Tidak mem-blokir route. */
export async function triggerWebhooks(tenantId: string, event: string, payload: Record<string, any>) {
  const endpoints = await db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.tenantId, tenantId), eq(webhookEndpoints.status, 'active')))
  const targets = endpoints.filter((e) => e.eventsJson.includes('*') || e.eventsJson.includes(event))

  await Promise.all(
    targets.map(async (endpoint) => {
      const [delivery] = await db
        .insert(webhookDeliveries)
        .values({
          id: newId('whd'),
          tenantId,
          endpointId: endpoint.id,
          event,
          payloadJson: payload,
          attempts: 1,
        })
        .returning()
      try {
        const result = await postEndpoint(endpoint, event, payload)
        await db
          .update(webhookDeliveries)
          .set({
            success: result.ok,
            responseStatus: result.status,
            lastError: result.ok ? null : `HTTP ${result.status}`,
            deliveredAt: result.ok ? new Date() : null,
            nextAttemptAt: result.ok ? null : new Date(Date.now() + 60_000),
          })
          .where(eq(webhookDeliveries.id, delivery.id))
      } catch (error) {
        await db
          .update(webhookDeliveries)
          .set({
            success: false,
            lastError: error instanceof Error ? error.message.slice(0, 300) : 'Gagal mengirim',
            nextAttemptAt: new Date(Date.now() + 60_000),
          })
          .where(eq(webhookDeliveries.id, delivery.id))
      }
    }),
  )
}

/** Worker retry: maksimal 5 percobaan dengan jeda 1 menit. */
export async function retryFailedWebhooks(limit = 20) {
  const rows = await db
    .select()
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.success, false),
        lt(webhookDeliveries.attempts, 5),
        or(isNull(webhookDeliveries.nextAttemptAt), lte(webhookDeliveries.nextAttemptAt, new Date())),
      ),
    )
    .limit(limit)

  let retried = 0
  for (const row of rows) {
    const [endpoint] = await db
      .select()
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.id, row.endpointId))
      .limit(1)
    if (!endpoint || endpoint.status !== 'active') continue

    try {
      const result = await postEndpoint(endpoint, row.event, row.payloadJson)
      await db
        .update(webhookDeliveries)
        .set({
          success: result.ok,
          responseStatus: result.status,
          attempts: row.attempts + 1,
          lastError: result.ok ? null : `HTTP ${result.status}`,
          deliveredAt: result.ok ? new Date() : null,
          nextAttemptAt: result.ok ? null : new Date(Date.now() + 60_000),
        })
        .where(eq(webhookDeliveries.id, row.id))
      retried += 1
    } catch (error) {
      await db
        .update(webhookDeliveries)
        .set({
          attempts: row.attempts + 1,
          lastError: error instanceof Error ? error.message.slice(0, 300) : 'Gagal mengirim',
          nextAttemptAt: new Date(Date.now() + 60_000),
        })
        .where(eq(webhookDeliveries.id, row.id))
    }
  }
  return retried
}
