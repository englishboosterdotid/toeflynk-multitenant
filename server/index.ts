import { serve } from '@hono/node-server'
import { app } from './app'
import { config } from './config'
import { sql } from './db/client'
import { runMigrations } from './db/migrate'
import { sweepExpiredOrders, sweepExpiredSubscriptions } from './services/maintenance'
import { purgeSentMails, retryFailedMails } from './services/mail'
import { sendPendingOrderReminders } from './services/order-reminders'
import { sendExamStartReminders } from './services/exam-reminders'
import { expireSubscriptionOrders } from './services/subscriptions'
import { deactivateExpiredSubscriptions, ensureTiers } from './services/tiers'
import { retryFailedWebhooks } from './services/webhooks-out'

await runMigrations()
await ensureTiers()

const server = serve(
  { fetch: app.fetch, port: config.port, hostname: '0.0.0.0' },
  (info) => {
    console.log(`✓ Toeflynk API siap di http://localhost:${info.port} (${config.nodeEnv})`)
  },
)

/**
 * Sapuan pesanan kedaluwarsa. Dijalankan di proses yang sama supaya tidak butuh
 * cron eksternal; `unref()` membuat timer ini tidak menahan proses saat shutdown.
 * Bisa juga dipicu manual: `bun run db:sweep`.
 */
const sweep = setInterval(() => {
  Promise.all([sweepExpiredOrders(), sweepExpiredSubscriptions(), expireSubscriptionOrders()])
    .then(([orders, subscriptions, checkoutOrders]) => {
      if (orders > 0) console.log(`✓ ${orders} pesanan kedaluwarsa ditutup`)
      if (subscriptions > 0) console.log(`✓ ${subscriptions} langganan kedaluwarsa ditutup`)
      if (checkoutOrders > 0) console.log(`✓ ${checkoutOrders} checkout langganan kedaluwarsa ditutup`)
    })
    .catch((error) => console.error('✗ sapuan gagal:', error))
}, 10 * 60_000)
sweep.unref()

/**
 * Worker email: coba ulang pengiriman yang gagal dengan backoff. Email tidak
 * pernah menggagalkan transaksi, jadi worker ini berjalan terpisah dari route.
 */
const mailWorker = setInterval(() => {
  retryFailedMails()
    .then(({ processed }) => {
      if (processed > 0) console.log(`✓ ${processed} email dicoba ulang`)
    })
    .catch((error) => console.error('✗ worker email gagal:', error))
}, 60_000)
mailWorker.unref()

/** Coba ulang webhook tenant yang gagal. */
const webhookWorker = setInterval(() => {
  retryFailedWebhooks()
    .then((count) => {
      if (count > 0) console.log(`✓ ${count} webhook dicoba ulang`)
    })
    .catch((error) => console.error('✗ worker webhook gagal:', error))
}, 60_000)
webhookWorker.unref()

/**
 * Pengingat pesanan pending yang mendekati kedaluwarsa. Jalan tiap 5 menit
 * supaya jendela 90 menit sebelum `expiresAt` tidak pernah terlewat.
 */
const reminderWorker = setInterval(() => {
  sendPendingOrderReminders()
    .then(({ sent }) => {
      if (sent > 0) console.log(`✓ ${sent} pengingat pembayaran dikirim`)
    })
    .catch((error) => console.error('✗ worker pengingat gagal:', error))
}, 5 * 60_000)
reminderWorker.unref()

/** Pengingat ujian yang akan dibuka (≤ 65 menit lagi) untuk peserta terkait. */
const examReminderWorker = setInterval(() => {
  sendExamStartReminders()
    .then(({ reminded }) => {
      if (reminded > 0) console.log(`✓ ${reminded} pengingat jadwal ujian dikirim`)
    })
    .catch((error) => console.error('✗ worker pengingat ujian gagal:', error))
}, 5 * 60_000)
examReminderWorker.unref()

// Tautan reset kata sandi ada di isi email — buang baris lama yang sudah terkirim.
void purgeSentMails().catch((error) => console.error('✗ purge email gagal:', error))

const shutdown = async () => {
  clearInterval(sweep)
  clearInterval(mailWorker)
  clearInterval(webhookWorker)
  clearInterval(reminderWorker)
  clearInterval(examReminderWorker)
  server.close()
  await sql.end({ timeout: 5 })
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
