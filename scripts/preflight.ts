/**
 * Preflight produksi: periksa env wajib, konfigurasi layanan opsional, serta
 * koneksi dan status migrasi database. Jalankan sebelum deploy / setelah
 * mengubah `.env`: `bun run preflight`.
 *
 * Kode keluar 0 bila tidak ada pemeriksaan berstatus gagal (peringatan boleh).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postgres from 'postgres'
import { config, hasR2 } from '../server/config'

type Status = 'ok' | 'warn' | 'fail'
interface Check {
  name: string
  status: Status
  detail: string
}

const checks: Check[] = []
const add = (name: string, status: Status, detail: string) => checks.push({ name, status, detail })

const DEV_SESSION_SECRET = 'dev-session-secret-change-me-please-32chars'
const DEV_CERT_SECRET = 'dev-cert-secret-change-me-please-32chars'
const DEV_DATABASE_URL = 'postgres://toeflynk:toeflynk@127.0.0.1:5433/toeflynk'
const prod = config.isProd

/* ------------------------------- env dasar ------------------------------- */

if (prod) add('NODE_ENV', 'ok', 'production')
else add('NODE_ENV', 'warn', `${config.nodeEnv} (bukan production — preflight tetap memeriksa kesiapan produksi)`)

if (config.databaseUrl === DEV_DATABASE_URL) {
  add('DATABASE_URL', 'fail', 'masih memakai URL database pengembangan (127.0.0.1:5433)')
} else if (!/^postgres(ql)?:\/\//.test(config.databaseUrl)) {
  add('DATABASE_URL', 'fail', 'format URL tidak dikenali (harus postgres://…)')
} else {
  add('DATABASE_URL', 'ok', 'terisi')
}

if (config.sessionSecret === DEV_SESSION_SECRET || config.sessionSecret.length < 32) {
  add('SESSION_SECRET', 'fail', 'masih nilai default atau kurang dari 32 karakter')
} else {
  add('SESSION_SECRET', 'ok', `panjang ${config.sessionSecret.length} karakter`)
}

if (config.certHmacSecret === DEV_CERT_SECRET || config.certHmacSecret.length < 32) {
  add('CERT_HMAC_SECRET', 'fail', 'masih nilai default atau kurang dari 32 karakter')
} else {
  add('CERT_HMAC_SECRET', 'ok', `panjang ${config.certHmacSecret.length} karakter`)
}

const publicBase = process.env.PUBLIC_BASE_URL?.trim() ?? ''
if (!publicBase) {
  add('PUBLIC_BASE_URL', 'fail', 'belum diatur (fallback ke localhost)')
} else if (prod && !publicBase.startsWith('https://')) {
  add('PUBLIC_BASE_URL', 'fail', 'produksi wajib memakai https://')
} else if (/^https?:\/\/(localhost|127\.)/.test(publicBase)) {
  add('PUBLIC_BASE_URL', 'warn', `${publicBase} (alamat lokal)`)
} else {
  add('PUBLIC_BASE_URL', 'ok', publicBase.replace(/\/$/, ''))
}

/* ------------------------------- pembayaran ------------------------------ */

if (config.paymentProvider === 'mock') {
  add('PAYMENT_PROVIDER', prod ? 'fail' : 'warn', 'mock — pembayaran simulasi, jangan dipakai di produksi')
} else if (config.paymentProvider === 'midtrans') {
  const missing = [!config.midtrans.serverKey && 'MIDTRANS_SERVER_KEY', !config.midtrans.clientKey && 'MIDTRANS_CLIENT_KEY'].filter(Boolean)
  if (missing.length) add('PAYMENT_PROVIDER', 'fail', `midtrans: ${missing.join(', ')} belum diatur`)
  else add('PAYMENT_PROVIDER', 'ok', `midtrans (${config.midtrans.isProduction ? 'production' : 'sandbox'})`)
} else if (config.paymentProvider === 'xendit') {
  const missing = [!config.xendit.secretKey && 'XENDIT_SECRET_KEY', !config.xendit.callbackToken && 'XENDIT_CALLBACK_TOKEN'].filter(Boolean)
  if (missing.length) add('PAYMENT_PROVIDER', 'fail', `xendit: ${missing.join(', ')} belum diatur`)
  else add('PAYMENT_PROVIDER', 'ok', 'xendit')
}

/* --------------------------------- email --------------------------------- */

const resendKey = process.env.RESEND_API_KEY?.trim() ?? ''
if (config.mail.provider === 'console') {
  add('Email', prod ? 'warn' : 'ok', 'MAIL_PROVIDER=console — email hanya ditulis ke log')
} else if (!resendKey) {
  add('Email', 'warn', 'RESEND_API_KEY kosong — email (reset password, undangan) hanya masuk log')
} else {
  add('Email', 'ok', `resend (${config.mail.from})`)
}
if (config.mail.from.includes('.local') && prod) add('MAIL_FROM', 'warn', 'masih domain .local — ganti dengan domain terverifikasi')

/* --------------------------------- storage -------------------------------- */

if (hasR2) {
  const missing = [!config.r2.bucket && 'R2_BUCKET', !config.r2.publicBaseUrl && 'R2_PUBLIC_BASE_URL'].filter(Boolean)
  if (missing.length) add('Storage R2', 'warn', `R2 aktif tetapi ${missing.join(', ')} kosong`)
  else add('Storage R2', 'ok', `bucket ${config.r2.bucket}`)
} else if (process.env.R2_ACCOUNT_ID || process.env.R2_ACCESS_KEY_ID || process.env.R2_SECRET_ACCESS_KEY) {
  add('Storage R2', 'fail', 'konfigurasi R2 tidak lengkap (butuh R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)')
} else {
  add('Storage R2', 'warn', 'R2_* kosong — berkas disimpan di volume lokal (tidak cocok untuk multi-instance)')
}

/* --------------------------------- web push ------------------------------- */

if (config.push.publicKey && config.push.privateKey) {
  add('Web Push (VAPID)', 'ok', 'kunci terpasang')
} else if (config.push.publicKey || config.push.privateKey) {
  add('Web Push (VAPID)', 'fail', 'VAPID_PUBLIC_KEY dan VAPID_PRIVATE_KEY harus diisi berpasangan')
} else {
  add('Web Push (VAPID)', 'warn', 'VAPID kosong — notifikasi push dilewati')
}

/* ------------------------------ domain kustom ----------------------------- */

const cfToken = config.customDomain.cloudflareApiToken
const cfZone = config.customDomain.cloudflareZoneId
if (Boolean(cfToken) !== Boolean(cfZone)) {
  add('Domain kustom', 'warn', 'CLOUDFLARE_API_TOKEN dan CLOUDFLARE_ZONE_ID harus diisi berpasangan')
} else if (cfToken && cfZone) {
  add('Domain kustom', 'ok', 'Cloudflare for SaaS aktif')
} else {
  add('Domain kustom', 'ok', 'verifikasi lewat TXT/CNAME (Cloudflare opsional tidak aktif)')
}

/* --------------------------------- proxy --------------------------------- */

if (config.trustProxy) add('TRUST_PROXY', 'ok', 'aktif (hanya di belakang reverse proxy yang Anda kendalikan)')
else if (prod) add('TRUST_PROXY', 'warn', 'false — rate limit memakai IP koneksi langsung; aktifkan bila di belakang proxy')

/* -------------------------------- database ------------------------------- */

let sql: ReturnType<typeof postgres> | null = null
try {
  sql = postgres(config.databaseUrl, { max: 1, connect_timeout: 8, onnotice: () => {} })
  await sql`select 1`
  add('Database', 'ok', 'terhubung')

  try {
    const journal = JSON.parse(readFileSync(resolve('drizzle/meta/_journal.json'), 'utf8')) as { entries?: unknown[] }
    const expected = journal.entries?.length ?? 0
    const [row] = await sql<{ n: number }[]>`select count(*)::int as n from drizzle.__drizzle_migrations`
    const applied = row?.n ?? 0
    if (applied >= expected) add('Migrasi', 'ok', `${applied}/${expected} migrasi diterapkan`)
    else add('Migrasi', 'fail', `${expected - applied} migrasi tertunda — jalankan bun run db:migrate`)
  } catch (error) {
    add('Migrasi', 'warn', `tidak dapat memeriksa status migrasi: ${error instanceof Error ? error.message : String(error)}`)
  }

  try {
    const [tenantRow] = await sql<{ n: number }[]>`select count(*)::int as n from tenants`
    add('Data tenant', (tenantRow?.n ?? 0) > 0 ? 'ok' : 'warn', `${tenantRow?.n ?? 0} tenant terdaftar`)
  } catch {
    add('Data tenant', 'fail', 'tabel tenants belum ada — jalankan bun run db:migrate')
  }
} catch (error) {
  add('Database', 'fail', `tidak dapat terhubung: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  if (sql) await sql.end({ timeout: 2 }).catch(() => {})
}

/* --------------------------------- output -------------------------------- */

const icon: Record<Status, string> = { ok: '✓', warn: '!', fail: '✗' }
console.log('Preflight Toeflynk\n')
for (const check of checks) {
  console.log(`${icon[check.status]} ${check.name.padEnd(20)} ${check.detail}`)
}
const counts = {
  ok: checks.filter((c) => c.status === 'ok').length,
  warn: checks.filter((c) => c.status === 'warn').length,
  fail: checks.filter((c) => c.status === 'fail').length,
}
console.log(`\nRingkasan: ${counts.ok} ok, ${counts.warn} peringatan, ${counts.fail} gagal`)
if (counts.fail > 0) {
  console.log('Perbaiki butir bertanda ✗ sebelum menjalankan di produksi.')
  process.exit(1)
}
console.log('Siap dipakai di produksi.')
process.exit(0)
