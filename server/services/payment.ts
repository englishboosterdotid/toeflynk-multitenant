import { and, eq, ne } from 'drizzle-orm'
import { config } from '../config'
import { db } from '../db/client'
import { entitlements, notifications, orders, packages, payments, tenants, users } from '../db/schema'
import { newId } from '../lib/ids'
import { midtransEventId, midtransSignature } from '../lib/midtrans'
import { mapTransactionStatus } from '../lib/payment-status'
import { creditAffiliate } from './affiliate'
import { recordSale } from './ledger'
import { triggerWebhooks } from './webhooks-out'
import { orderReceiptMail, queueMail } from './mail'

export interface ChargeInput {
  orderId: string
  invoiceNo: string
  amountIdr: number
  customerName: string
  customerEmail: string
  description: string
}

/**
 * Cara pembeli menyelesaikan pembayaran. Ini yang menentukan UI di frontend:
 *   - redirect → lempar browser ke halaman penyedia
 *   - embed    → render UI penyedia di dalam halaman kita (Snap.js)
 *   - va/qris/ewallet → kita gambar sendiri dari `instructions` (Core API)
 */
export type ChargeMode = 'redirect' | 'embed' | 'va' | 'qris' | 'ewallet'

/** Detail yang dibutuhkan halaman pembayaran milik kita sendiri (mode Core API). */
export interface PaymentInstructions {
  /** 'bca_va' | 'qris' | 'gopay' | … */
  method: string
  label: string
  amountIdr: number
  expiresAt?: string | null
  /** Nomor VA atau payload QR. */
  code?: string | null
  /** Deeplink e-wallet. */
  deeplink?: string | null
  steps: string[]
}

export interface ChargeResult {
  mode: ChargeMode
  providerRef: string
  /** Dipakai saat mode = 'redirect'. */
  redirectUrl: string | null
  /** Dipakai saat mode = 'embed' — token untuk Snap.js. */
  embedToken?: string | null
  /** Dipakai saat mode = 'va' | 'qris' | 'ewallet'. */
  instructions?: PaymentInstructions | null
  status: 'pending' | 'paid'
  raw?: Record<string, any>
}

/**
 * Outcome of a webhook notification. Deliberately not a boolean: payment
 * providers send progress notifications (`pending`) and reversals (`refund`,
 * `chargeback`) that must not be treated as either success or failure.
 */
export type WebhookStatus = 'paid' | 'pending' | 'failed' | 'reversed'

export interface WebhookEvent {
  eventId: string
  orderRef: string
  status: WebhookStatus
  /** Amount reported by the provider, when available — used to reject mismatches. */
  amountIdr?: number
}

export interface PaymentProvider {
  name: string
  createCharge(input: ChargeInput): Promise<ChargeResult>
  /** Validasi tanda tangan webhook; return null bila tidak valid. */
  parseWebhook(headers: Headers, body: any): WebhookEvent | null
}

/**
 * Midtrans mengirim notifikasi ke URL dashboard yang bersifat global per akun.
 * `X-Override-Notification` membuat URL itu per transaksi, sehingga satu akun
 * bisa dipakai banyak aplikasi tanpa webhook saling menimpa.
 */
export function midtransRequestHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Basic ${Buffer.from(`${config.midtrans.serverKey}:`).toString('base64')}`,
  }
  const notificationUrl = new URL('/api/webhooks/midtrans', config.publicBaseUrl)
  if (!['localhost', '127.0.0.1'].includes(notificationUrl.hostname)) {
    headers['X-Override-Notification'] = notificationUrl.toString()
  }
  return headers
}

const mockProvider: PaymentProvider = {
  name: 'mock',
  async createCharge(input) {
    return {
      mode: 'redirect',
      providerRef: `MOCK-${input.invoiceNo}`,
      redirectUrl: `/bayar/mock/${input.orderId}`,
      status: 'pending',
    }
  },
  parseWebhook(headers, body) {
    if (headers.get('x-mock-secret') !== config.sessionSecret) return null
    return {
      eventId: String(body.event_id ?? body.order_id),
      orderRef: String(body.order_id),
      status: body.status === 'paid' ? 'paid' : 'pending',
    }
  },
}

const midtransProvider: PaymentProvider = {
  name: 'midtrans',
  async createCharge(input) {
    const base = config.midtrans.isProduction
      ? 'https://app.midtrans.com'
      : 'https://app.sandbox.midtrans.com'
    const res = await fetch(`${base}/snap/v1/transactions`, {
      method: 'POST',
      headers: midtransRequestHeaders(),
      body: JSON.stringify({
        transaction_details: { order_id: input.invoiceNo, gross_amount: input.amountIdr },
        customer_details: { first_name: input.customerName, email: input.customerEmail },
        item_details: [
          { id: input.orderId, price: input.amountIdr, quantity: 1, name: input.description.slice(0, 50) },
        ],
      }),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new Error(`Midtrans menolak transaksi: ${detail.slice(0, 200)}`)
    }
    const data: any = await res.json()
    return {
      // Snap di-embed di halaman kita supaya pembeli tidak meninggalkan domain
      // tenant. redirect_url tetap disimpan sebagai fallback (mis. popup diblokir).
      mode: 'embed',
      providerRef: data.token,
      redirectUrl: data.redirect_url ?? null,
      embedToken: data.token,
      status: 'pending',
      raw: data,
    }
  },
  parseWebhook(_headers, body) {
    const signature = midtransSignature({
      orderId: String(body.order_id),
      statusCode: String(body.status_code),
      grossAmount: String(body.gross_amount),
      serverKey: config.midtrans.serverKey,
    })
    if (signature !== body.signature_key) return null

    // `capture` is only final once fraud screening accepts it. Anything still
    // `challenge` must stay pending — fulfilling there would hand out access
    // for a payment that may yet be denied.
    const txn = String(body.transaction_status)
    const fraud = String(body.fraud_status ?? 'accept')
    // Status tak dikenal diperlakukan gagal, sama seperti sebelumnya — tapi
    // pemetaannya kini tinggal di satu tempat yang ada tesnya.
    const status: WebhookStatus = mapTransactionStatus(txn, fraud) ?? 'failed'

    return {
      // gross_amount ikut jadi bagian eventId: tanpa itu, notifikasi dengan
      // nominal salah bisa menduduki kunci dedupe dan membuat notifikasi asli
      // (order/status yang sama, nominal benar) dibuang sebagai duplikat.
      eventId: midtransEventId(body),
      orderRef: String(body.order_id),
      status,
      amountIdr: body.gross_amount != null ? Math.round(Number(body.gross_amount)) : undefined,
    }
  },
}

const xenditProvider: PaymentProvider = {
  name: 'xendit',
  async createCharge(input) {
    const res = await fetch('https://api.xendit.co/v2/invoices', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${config.xendit.secretKey}:`).toString('base64')}`,
      },
      body: JSON.stringify({
        external_id: input.invoiceNo,
        amount: input.amountIdr,
        description: input.description,
        payer_email: input.customerEmail,
        customer: { given_names: input.customerName },
        success_redirect_url: `${config.publicBaseUrl}/`,
      }),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new Error(`Xendit menolak transaksi: ${detail.slice(0, 200)}`)
    }
    const data: any = await res.json()
    return {
      mode: 'redirect',
      providerRef: data.id,
      redirectUrl: data.invoice_url ?? null,
      status: 'pending',
      raw: data,
    }
  },
  parseWebhook(headers, body) {
    if (headers.get('x-callback-token') !== config.xendit.callbackToken) return null
    const raw = String(body.status).toUpperCase()
    const status: WebhookStatus =
      raw === 'PAID' || raw === 'SETTLED'
        ? 'paid'
        : raw === 'EXPIRED' || raw === 'FAILED'
          ? 'failed'
          : 'pending'
    return { eventId: String(body.id), orderRef: String(body.external_id), status, amountIdr: Number(body.paid_amount ?? body.amount) }
  },
}

/* ------------------------ Core API (VA / QRIS / e-wallet) ------------------------ */

/**
 * Metode yang kita tagih lewat Core API, bukan Snap. Alasannya: halaman Snap
 * menampilkan nama merchant akun Midtrans (English Booster), bukan nama tenant.
 * Dengan Core API kita menggambar sendiri halaman instruksinya memakai brand
 * tenant, dan status transaksinya bisa dicek lewat `/v2/{order_id}/status`.
 */
export const CORE_METHODS = {
  bca_va: { label: 'BCA Virtual Account', mode: 'va' as const, steps: ['Buka aplikasi BCA Mobile / KlikBCA', 'Pilih Transfer Virtual Account', `Masukkan nomor VA di bawah`, 'Konfirmasi pembayaran'] },
  mandiri_va: { label: 'Mandiri Virtual Account', mode: 'va' as const, steps: ['Buka aplikasi Livin’ atau ATM Mandiri', 'Pilih Bayar / Transfer Virtual Account', 'Masukkan nomor VA di bawah', 'Konfirmasi pembayaran'] },
  bni_va: { label: 'BNI Virtual Account', mode: 'va' as const, steps: ['Buka aplikasi BNI Mobile / ATM BNI', 'Pilih Transfer Virtual Account', 'Masukkan nomor VA di bawah', 'Konfirmasi pembayaran'] },
  bri_va: { label: 'BRI Virtual Account', mode: 'va' as const, steps: ['Buka aplikasi BRImo / ATM BRI', 'Pilih Transfer Virtual Account', 'Masukkan nomor VA di bawah', 'Konfirmasi pembayaran'] },
  permata_va: { label: 'Permata Virtual Account', mode: 'va' as const, steps: ['Buka aplikasi PermataMobile / ATM Permata', 'Pilih Transfer Virtual Account', 'Masukkan nomor VA di bawah', 'Konfirmasi pembayaran'] },
  qris: { label: 'QRIS', mode: 'qris' as const, steps: ['Buka aplikasi pembayaran apa pun yang mendukung QRIS', 'Pindai kode QR di bawah', 'Periksa nominal lalu konfirmasi'] },
  gopay: { label: 'GoPay', mode: 'ewallet' as const, steps: ['Buka tautan GoPay di bawah', 'Periksa nominal lalu bayar dalam aplikasi GoPay'] },
  shopeepay: { label: 'ShopeePay', mode: 'ewallet' as const, steps: ['Buka tautan ShopeePay di bawah', 'Periksa nominal lalu bayar dalam aplikasi Shopee'] },
}

export type CoreMethod = keyof typeof CORE_METHODS

export function isCoreMethod(value: unknown): value is CoreMethod {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CORE_METHODS, value)
}

export function coreChargeBody(method: CoreMethod, input: ChargeInput) {
  const base = {
    transaction_details: { order_id: input.invoiceNo, gross_amount: input.amountIdr },
    customer_details: { first_name: input.customerName, email: input.customerEmail },
    item_details: [
      { id: input.orderId, price: input.amountIdr, quantity: 1, name: input.description.slice(0, 50) },
    ],
  }

  switch (method) {
    case 'bca_va':
    case 'mandiri_va':
    case 'bni_va':
    case 'bri_va':
      return { ...base, payment_type: 'bank_transfer', bank_transfer: { bank: method.slice(0, -3) } }
    case 'permata_va':
      return { ...base, payment_type: 'permata' }
    case 'qris':
      return { ...base, payment_type: 'qris' }
    case 'gopay':
      return { ...base, payment_type: 'gopay', gopay: { enable_callback: true } }
    case 'shopeepay':
      return { ...base, payment_type: 'shopeepay' }
  }
}

export async function createCoreCharge(input: ChargeInput, method: CoreMethod): Promise<ChargeResult> {
  const base = config.midtrans.isProduction ? 'https://app.midtrans.com' : 'https://api.sandbox.midtrans.com'
  const res = await fetch(`${base}/v2/charge`, {
    method: 'POST',
    headers: midtransRequestHeaders(),
    body: JSON.stringify(coreChargeBody(method, input)),
    signal: AbortSignal.timeout(15_000),
  })

  const data: any = await res.json().catch(() => ({}))
  if (!res.ok || data.status_code && Number(data.status_code) >= 400) {
    throw new Error(`Midtrans menolak transaksi: ${String(data.status_message ?? res.status).slice(0, 200)}`)
  }

  const actions: { name?: string; url?: string }[] = Array.isArray(data.actions) ? data.actions : []
  const qrUrl = actions.find((a) => a.name === 'generate-qr-code')?.url ?? null
  const deeplink = actions.find((a) => /deeplink/i.test(a.name ?? ''))?.url ?? null
  const vaNumber =
    data.va_numbers?.[0]?.va_number ?? data.permata_va_number ?? null

  const cfg = CORE_METHODS[method]
  const instructions: PaymentInstructions = {
    method,
    label: cfg.label,
    amountIdr: input.amountIdr,
    expiresAt: data.expiry_time ?? null,
    code: method === 'qris' || method === 'gopay' ? qrUrl : vaNumber,
    deeplink,
    steps: cfg.steps,
  }

  return {
    mode: cfg.mode,
    providerRef: String(data.transaction_id ?? data.order_id),
    redirectUrl: null,
    embedToken: null,
    instructions,
    status: String(data.transaction_status) === 'settlement' ? 'paid' : 'pending',
    raw: data,
  }
}

export function getProvider(): PaymentProvider {
  if (config.paymentProvider === 'midtrans') return midtransProvider
  if (config.paymentProvider === 'xendit') return xenditProvider
  return mockProvider
}

/**
 * Satu pintu pembuatan transaksi. Tanpa `method` tetap memakai Snap (embed) —
 * perilaku lama tidak berubah. Metode Core API hanya dipakai saat Midtrans aktif.
 */
export async function createCharge(input: ChargeInput, method?: string): Promise<ChargeResult> {
  const provider = getProvider()
  if (provider.name === 'midtrans' && isCoreMethod(method)) {
    return createCoreCharge(input, method)
  }
  return provider.createCharge(input)
}

/** Tandai order lunas + buat entitlement + catat ledger. Idempoten. */
export async function fulfillOrder(orderId: string) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1)
  if (!order) return { ok: false, reason: 'order_not_found' as const }
  if (order.status === 'paid' || order.status === 'fulfilled') {
    return { ok: true, already: true as const }
  }

  const [pkg] = await db.select().from(packages).where(eq(packages.id, order.packageId)).limit(1)
  if (!pkg) return { ok: false, reason: 'package_not_found' as const }

  const now = new Date()
  const expiresAt = new Date(now.getTime() + pkg.durationDays * 24 * 60 * 60 * 1000)

  // Klaim order secara atomik. Webhook dan rekonsiliasi bisa tiba bersamaan;
  // tanpa guard ini keduanya lolos pengecekan status di atas dan user menerima
  // dua entitlement dari satu pembayaran.
  const claimed = await db.transaction(async (tx) => {
    const updated = await tx
      .update(orders)
      .set({ status: 'fulfilled', paidAt: now })
      .where(and(eq(orders.id, order.id), ne(orders.status, 'fulfilled'), ne(orders.status, 'paid')))
      .returning({ id: orders.id })

    if (updated.length === 0) return false

    await tx.insert(entitlements).values({
      id: newId('ent'),
      tenantId: order.tenantId,
      userId: order.userId,
      packageId: order.packageId,
      examId: pkg.examId,
      orderId: order.id,
      examType: pkg.examType,
      attemptsTotal: pkg.attemptLimit,
      attemptsUsed: 0,
      startsAt: now,
      expiresAt,
      status: 'active',
    })

    await tx.insert(payments).values({
      id: newId('pay'),
      orderId: order.id,
      provider: order.provider,
      providerTxnId: order.providerRef,
      amountIdr: order.amountIdr,
      status: 'paid',
      method: order.provider,
    })

    await tx.insert(notifications).values({
      id: newId('ntf'),
      tenantId: order.tenantId,
      userId: order.userId,
      type: 'order_paid',
      title: 'Pembayaran diterima',
      body: `${pkg.name} sudah aktif. Selamat mengerjakan simulasi.`,
      href: null,
    })

    return true
  })

  if (!claimed) return { ok: true, already: true as const }

  await recordSale({
    tenantId: order.tenantId,
    orderId: order.id,
    amountIdr: order.resellerNetIdr,
    memo: `Penjualan ${pkg.name}`,
  })

  if (order.affiliateId) {
    await creditAffiliate({
      tenantId: order.tenantId,
      affiliateId: order.affiliateId,
      orderId: order.id,
      netIdr: order.resellerNetIdr,
    })
  }

  // Webhook tenant tidak boleh menggagalkan fulfillment yang sudah commit.
  void triggerWebhooks(order.tenantId, 'order.paid', {
    orderId: order.id,
    invoiceNo: order.invoiceNo,
    amountIdr: order.amountIdr,
    paidAt: now.toISOString(),
  }).catch(() => {})

  // Struk dikirim setelah transaksi commit — kegagalan email tidak membatalkan pesanan.
  const [buyer] = await db
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, order.userId))
    .limit(1)
  const [tenant] = await db
    .select({ slug: tenants.slug, name: tenants.name, brand: tenants.brandJson })
    .from(tenants)
    .where(eq(tenants.id, order.tenantId))
    .limit(1)

  if (buyer?.email && tenant) {
    queueMail(
      orderReceiptMail({
        to: buyer.email,
        name: buyer.name,
        brand: tenant.name,
        brandColor: (tenant.brand as any)?.primary,
        invoiceNo: order.invoiceNo,
        packageName: pkg.name,
        amountLabel: `Rp ${order.amountIdr.toLocaleString('id-ID')}`,
        attempts: pkg.attemptLimit,
        expiresAt: expiresAt.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
        url: `${config.publicBaseUrl}/${tenant.slug}/app`,
        statusUrl: `${config.publicBaseUrl}/${tenant.slug}/status-pesanan?invoice=${encodeURIComponent(order.invoiceNo)}&email=${encodeURIComponent(buyer.email)}`,
      }),
      { tenantId: order.tenantId },
    )
  }

  return { ok: true, already: false as const }
}
