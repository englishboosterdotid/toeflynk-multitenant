import { existsSync } from 'node:fs'

// Bun memuat .env otomatis; Node 22 perlu dibantu.
if (!process.env.DATABASE_URL) {
  try {
    if (typeof (process as any).loadEnvFile === 'function') (process as any).loadEnvFile()
  } catch {
    /* abaikan */
  }
}

const env = (key: string, fallback = ''): string => process.env[key] ?? fallback
const num = (key: string, fallback: number): number => {
  const raw = process.env[key]
  const parsed = raw ? Number(raw) : NaN
  return Number.isFinite(parsed) ? parsed : fallback
}

export const config = {
  nodeEnv: env('NODE_ENV', 'development'),
  isProd: env('NODE_ENV', 'development') === 'production',
  port: num('PORT', 3000),
  publicBaseUrl: env('PUBLIC_BASE_URL', `http://localhost:${num('PORT', 3000)}`).replace(/\/$/, ''),
  databaseUrl: env('DATABASE_URL', 'postgres://toeflynk:toeflynk@127.0.0.1:5433/toeflynk'),
  sessionSecret: env('SESSION_SECRET', 'dev-session-secret-change-me-please-32chars'),
  certHmacSecret: env('CERT_HMAC_SECRET', 'dev-cert-secret-change-me-please-32chars'),
  paymentProvider: env('PAYMENT_PROVIDER', 'mock') as 'mock' | 'midtrans' | 'xendit',
  midtrans: {
    serverKey: env('MIDTRANS_SERVER_KEY'),
    clientKey: env('MIDTRANS_CLIENT_KEY'),
    isProduction: env('MIDTRANS_IS_PRODUCTION', 'false') === 'true',
  },
  xendit: {
    secretKey: env('XENDIT_SECRET_KEY'),
    callbackToken: env('XENDIT_CALLBACK_TOKEN'),
  },
  platformCommissionBps: num('PLATFORM_COMMISSION_BPS', 500),
  maxUploadMb: num('MAX_UPLOAD_MB', 8),
  mail: {
    provider: env('MAIL_PROVIDER', 'resend') as 'console' | 'resend',
    from: env('MAIL_FROM', 'Toeflynk <no-reply@toeflynk.local>'),
    replyTo: env('MAIL_REPLY_TO') || undefined,
  },
  /**
   * Gateway WhatsApp generik (mis. Fonnte/Wablas via adapter HTTP). Bila URL
   * atau token kosong, pesan hanya ditulis ke log (mode demo) — sama seperti email.
   */
  whatsapp: {
    provider: env('WHATSAPP_PROVIDER', 'auto') as 'auto' | 'console' | 'gateway',
    gatewayUrl: env('WHATSAPP_GATEWAY_URL'),
    gatewayToken: env('WHATSAPP_GATEWAY_TOKEN'),
  },
  /** Web Push (PWA). Kosongkan untuk menonaktifkan; buat dengan `bun run push:keys`. */
  push: {
    publicKey: env('VAPID_PUBLIC_KEY'),
    privateKey: env('VAPID_PRIVATE_KEY'),
    subject: env('VAPID_SUBJECT', 'mailto:support@toeflynk.id'),
  },
  r2: {
    accountId: env('R2_ACCOUNT_ID'),
    accessKeyId: env('R2_ACCESS_KEY_ID'),
    secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
    bucket: env('R2_BUCKET', 'toeflynk'),
    publicBaseUrl: env('R2_PUBLIC_BASE_URL').replace(/\/$/, ''),
    endpoint: env('R2_ENDPOINT'),
  },
  uploadDir: env('UPLOAD_DIR', 'public/uploads'),
  /** Domain kustom tenant + integrasi opsional Cloudflare for SaaS. */
  customDomain: {
    /** Host tambahan yang dianggap domain platform (pisahkan koma), selain host PUBLIC_BASE_URL. */
    platformHosts: env('PLATFORM_HOSTS')
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
    /** Target CNAME custom hostname (mis. cname.toeflynk.id dari Cloudflare for SaaS). */
    cnameTarget: env('CUSTOM_DOMAIN_CNAME_TARGET').trim().toLowerCase().replace(/\.$/, ''),
    cloudflareApiToken: env('CLOUDFLARE_API_TOKEN'),
    cloudflareZoneId: env('CLOUDFLARE_ZONE_ID'),
  },
  /**
   * Only trust X-Forwarded-For / CF-Connecting-IP when the app sits behind a
   * reverse proxy we control. Otherwise a client could spoof the header and
   * sidestep the rate limiter by pretending to be a new IP on every request.
   */
  trustProxy: env('TRUST_PROXY', 'false') === 'true',
}

export const hasR2 = Boolean(
  config.r2.accountId && config.r2.accessKeyId && config.r2.secretAccessKey,
)

export const uploadRoot = existsSync(config.uploadDir) ? config.uploadDir : 'public/uploads'
