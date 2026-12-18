/**
 * Pengingat pesanan pending yang mendekati kedaluwarsa.
 *
 * Worker memanggil ini berkala; `reminderSentAt` diklaim dengan UPDATE
 * bersyarat sebelum email diantrekan supaya dua worker tidak mengirim dua kali.
 */
import { and, asc, eq, gt, isNull, lte } from 'drizzle-orm'
import { config } from '../config'
import { db } from '../db/client'
import { orders, packages, tenants, users } from '../db/schema'
import { orderReminderMail, queueMail } from './mail'
import { orderReminderWhatsApp, sendWhatsAppSafe } from './whatsapp'

/** Kirim pengingat bila sisa waktu <= 90 menit (worker jalan tiap 5 menit). */
export const REMINDER_LEAD_MINUTES = 90
/** Jangan ingatkan pesanan yang baru saja dibuat. */
export const REMINDER_MIN_AGE_MINUTES = 10

export function isRemindable(
  order: {
    status: string
    expiresAt: Date
    reminderSentAt: Date | null
    createdAt: Date
  },
  now = new Date(),
) {
  if (order.status !== 'pending') return false
  if (order.reminderSentAt) return false
  const remaining = order.expiresAt.getTime() - now.getTime()
  if (remaining <= 0) return false
  if (remaining > REMINDER_LEAD_MINUTES * 60_000) return false
  if (now.getTime() - order.createdAt.getTime() < REMINDER_MIN_AGE_MINUTES * 60_000) return false
  return true
}

export function formatExpiryLabel(date: Date) {
  return date.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  })
}

export async function sendPendingOrderReminders(now = new Date(), limit = 50) {
  const until = new Date(now.getTime() + REMINDER_LEAD_MINUTES * 60_000)
  const rows = await db
    .select({ order: orders, user: users, pkg: packages, tenant: tenants })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .innerJoin(packages, eq(packages.id, orders.packageId))
    .innerJoin(tenants, eq(tenants.id, orders.tenantId))
    .where(
      and(
        eq(orders.status, 'pending'),
        isNull(orders.reminderSentAt),
        gt(orders.expiresAt, now),
        lte(orders.expiresAt, until),
      ),
    )
    .orderBy(asc(orders.expiresAt))
    .limit(limit)

  let sent = 0
  for (const { order, user, pkg, tenant } of rows) {
    if (!isRemindable(order, now)) continue
    if (user.status !== 'active') continue

    // Klaim dulu; kalau worker lain sudah mengklaim, returning kosong.
    const claimed = await db
      .update(orders)
      .set({ reminderSentAt: now })
      .where(and(eq(orders.id, order.id), eq(orders.status, 'pending'), isNull(orders.reminderSentAt)))
      .returning({ id: orders.id })
    if (!claimed.length) continue

    const email = user.email
    const url = `${config.publicBaseUrl}/${tenant.slug}/status-pesanan?invoice=${encodeURIComponent(order.invoiceNo)}&email=${encodeURIComponent(email)}`
    const amountLabel = `Rp ${order.amountIdr.toLocaleString('id-ID')}`
    const expiresLabel = formatExpiryLabel(order.expiresAt)
    queueMail(
      orderReminderMail({
        to: email,
        name: user.name,
        brand: tenant.name,
        brandColor: (tenant.brandJson as any)?.primary,
        invoiceNo: order.invoiceNo,
        packageName: pkg.name,
        amountLabel,
        expiresAt: expiresLabel,
        url,
      }),
      { tenantId: tenant.id },
    )
    if (user.phone) {
      sendWhatsAppSafe({
        to: user.phone,
        text: orderReminderWhatsApp({
          name: user.name,
          brand: tenant.name,
          packageName: pkg.name,
          invoiceNo: order.invoiceNo,
          amountLabel,
          expiresAt: expiresLabel,
          url,
        }),
      })
    }
    sent++
  }

  return { sent, candidates: rows.length }
}
