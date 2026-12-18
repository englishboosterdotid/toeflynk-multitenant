/**
 * Web Push (PWA) untuk pengumuman & info penting. Memakai VAPID; bila kunci
 * belum diisi, pengiriman dilewati diam-diam (fitur lain tetap jalan).
 */
import * as webpushNs from 'web-push'
import { eq, inArray } from 'drizzle-orm'
import { config } from '../config'
import { db } from '../db/client'
import { pushSubscriptions } from '../db/schema'

// web-push adalah paket CommonJS; di ESM Node fungsinya ada di `.default`.
const webpush: typeof import('web-push') = ((webpushNs as any).default ?? webpushNs) as typeof import('web-push')

export function pushConfigured() {
  return Boolean(config.push.publicKey && config.push.privateKey)
}

export interface PushPayload {
  title: string
  body: string
  url?: string
  tag?: string
}

export async function sendPushToUsers(userIds: string[], payload: PushPayload) {
  if (!pushConfigured() || userIds.length === 0) return { sent: 0, removed: 0, skipped: true }

  webpush.setVapidDetails(config.push.subject, config.push.publicKey, config.push.privateKey)
  const subscriptions = await db
    .select()
    .from(pushSubscriptions)
    .where(inArray(pushSubscriptions.userId, userIds))

  let sent = 0
  let removed = 0
  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload),
          { TTL: 60 * 60 * 24 },
        )
        sent++
      } catch (error: any) {
        const status = error?.statusCode
        if (status === 404 || status === 410) {
          await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id)).catch(() => {})
          removed++
        }
      }
    }),
  )
  return { sent, removed, skipped: false }
}
