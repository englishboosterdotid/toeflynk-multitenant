import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { config } from '../config'
import { db } from '../db/client'
import { orders, packages, passwordResets, tenantMembers, tenants, users } from '../db/schema'
import { normalizeAffiliateCode, recordAffiliateClick, resolveAffiliate } from '../services/affiliate'
import { sha256 } from '../lib/crypto'
import { clientIp } from '../lib/session'
import { newId, newToken } from '../lib/ids'
import { hashPassword } from '../lib/password'
import type { AppEnv } from '../middleware/auth'
import { emailIdentity, rateLimit } from '../middleware/rate-limit'
import { queueMail, resetPasswordMail, setPasswordMail } from '../services/mail'
import { createCharge, getProvider } from '../services/payment'
import { reconcileOrder } from '../services/reconcile'
import { PromoClaimError, claimPromo, normalizeCode, previewPromo } from '../services/promo'
import { tenantUrl } from '../services/custom-domain'

/**
 * Checkout tanpa akun (guest checkout).
 *
 * Pembeli mengisi nama + email, sistem membuat akun di belakang layar lalu
 * langsung membuat pesanan. Karena entitlement, sertifikat, dan riwayat attempt
 * semuanya terikat ke `user_id`, akun tetap harus ada — hanya saja pembeli tidak
 * pernah melihat form pendaftaran.
 *
 * Router ini sengaja dipasang tanpa `requireTenantMember`: memang untuk tamu.
 * `resolveTenant` tetap berjalan karena dipasang global di `/api/t/:slug/*`.
 */
export const checkoutRoutes = new Hono<AppEnv>()

checkoutRoutes.use('/guest', rateLimit({ kind: 'PAYMENT', scope: 'checkout:guest' }))
checkoutRoutes.use('/promo', rateLimit({ kind: 'PAYMENT', scope: 'checkout:promo' }))
checkoutRoutes.use('/affiliate', rateLimit({ kind: 'DEFAULT', scope: 'checkout:affiliate' }))
// Status dan kirim ulang akses diproteksi pasangan invoice+email, jadi pakai
// limit auth (lebih ketat) dan juga membatasi per-email, bukan hanya per-IP.
checkoutRoutes.use(
  '/status',
  rateLimit({ kind: 'AUTH', scope: 'checkout:status', identity: (c) => c.req.query('email') }),
)
checkoutRoutes.use('/resend-access', rateLimit({ kind: 'AUTH', scope: 'checkout:resend', identity: emailIdentity }))

const guestSchema = z.object({
  packageId: z.string().min(3),
  name: z.string().min(2).max(80),
  email: z.string().email().max(160),
  phone: z.string().max(30).optional(),
  method: z.string().optional(),
  promoCode: z.string().max(24).optional(),
  affiliateCode: z.string().max(24).optional(),
})

/**
 * Konfigurasi pembayaran untuk frontend. Client key Midtrans memang publik
 * (dipakai di browser), jadi aman diekspos — server key tidak pernah keluar.
 */
checkoutRoutes.get('/config', (c) => {
  const provider = getProvider()
  const midtrans = provider.name === 'midtrans'
  return c.json({
    provider: provider.name,
    snap: midtrans
      ? {
          clientKey: config.midtrans.clientKey,
          scriptUrl: config.midtrans.isProduction
            ? 'https://app.midtrans.com/snap/snap.js'
            : 'https://app.sandbox.midtrans.com/snap/snap.js',
        }
      : null,
  })
})

/** Catat klik tautan referral. Kode invalid diabaikan — bukan error checkout. */
checkoutRoutes.post('/affiliate/click', async (c) => {
  const tenant = c.get('tenant')!
  const body = z.object({ code: z.string().min(3).max(24) }).parse(await c.req.json())
  const affiliate = await resolveAffiliate(tenant.id, body.code)
  if (!affiliate) return c.json({ ok: false })
  await recordAffiliateClick({
    tenantId: tenant.id,
    affiliateId: affiliate.id,
    path: c.req.header('referer') ?? undefined,
    ip: clientIp(c),
    userAgent: c.req.header('user-agent') ?? undefined,
  })
  return c.json({ ok: true, name: affiliate.name ?? affiliate.email })
})

/**
 * Cek kode promo sebelum pembeli menekan bayar. Endpoint publik karena
 * checkout guest tidak punya sesi; kode tidak memberi data tenant lain karena
 * query-nya selalu dibatasi oleh tenant dari slug.
 */
checkoutRoutes.get('/promo/:code', async (c) => {
  const tenant = c.get('tenant')!
  const packageId = c.req.query('packageId') ?? ''
  const [pkg] = await db
    .select({ id: packages.id, priceIdr: packages.priceIdr })
    .from(packages)
    .where(and(eq(packages.id, packageId), eq(packages.tenantId, tenant.id), eq(packages.isActive, true)))
    .limit(1)
  if (!pkg) return c.json({ error: 'Paket tidak ditemukan' }, 404)

  const check = await previewPromo(tenant.id, c.req.param('code'), pkg.priceIdr)
  if (!check.ok) return c.json({ error: check.error }, 400)
  return c.json({
    code: normalizeCode(c.req.param('code')),
    priceIdr: pkg.priceIdr,
    discountIdr: check.discountIdr,
    totalIdr: pkg.priceIdr - check.discountIdr,
  })
})

/**
 * Cek status pesanan tanpa login. Invoice + email yang sama dengan form
 * checkout dipakai sebagai kunci; tidak ada data tenant lain yang bisa bocor
 * karena query selalu dibatasi `tenant.id` dari slug.
 */
checkoutRoutes.get('/status', async (c) => {
  const tenant = c.get('tenant')!
  const invoiceNo = (c.req.query('invoice') ?? '').trim().toUpperCase()
  const email = (c.req.query('email') ?? '').trim().toLowerCase()

  if (!invoiceNo || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return c.json({ error: 'Nomor pesanan dan email wajib diisi.' }, 400)
  }

  const load = () =>
    db
      .select({
        order: orders,
        pkg: { id: packages.id, name: packages.name, examType: packages.examType },
        user: { id: users.id, name: users.name, status: users.status },
      })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .innerJoin(packages, eq(packages.id, orders.packageId))
      .where(
        and(
          eq(orders.tenantId, tenant.id),
          eq(orders.invoiceNo, invoiceNo),
          eq(users.email, email),
        ),
      )
      .limit(1)

  let row = (await load())[0]
  if (!row) return c.json({ error: 'Pesanan tidak ditemukan. Periksa nomor dan email Anda.' }, 404)

  // Tombol "perbarui status" sengaja eksplisit: rekonsiliasi ke Midtrans bisa
  // memakan waktu beberapa detik, jadi tidak dilakukan pada setiap render.
  if (c.req.query('refresh') === '1' && row.order.status === 'pending') {
    await reconcileOrder(row.order.id).catch(() => undefined)
    row = (await load())[0] ?? row
  }

  const paid = row.order.status === 'paid' || row.order.status === 'fulfilled'

  return c.json({
    tenant: {
      slug: tenant.slug,
      name: tenant.name,
      logoUrl: tenant.logoUrl,
      brand: tenant.brandJson,
    },
    order: {
      id: row.order.id,
      invoiceNo: row.order.invoiceNo,
      status: row.order.status,
      isPaid: paid,
      packageName: row.pkg.name,
      examType: row.pkg.examType,
      amountIdr: row.order.amountIdr,
      discountIdr: row.order.discountIdr,
      createdAt: row.order.createdAt,
      paidAt: row.order.paidAt,
      expiresAt: row.order.expiresAt,
      instructions: row.order.instructions,
    },
    accessUrl: `/${tenant.slug}/masuk`,
  })
})

/**
 * Kirim ulang tautan akses. Selalu menjawab sukses agar endpoint ini tidak
 * dipakai untuk menebak email/invoice yang terdaftar.
 */
checkoutRoutes.post('/resend-access', async (c) => {
  const tenant = c.get('tenant')!
  const body = z
    .object({ invoiceNo: z.string().min(6).max(40), email: z.string().email().max(160) })
    .parse(await c.req.json())
  const email = body.email.toLowerCase().trim()
  const invoiceNo = body.invoiceNo.trim().toUpperCase()

  const [row] = await db
    .select({ user: { id: users.id, name: users.name, status: users.status } })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .where(
      and(
        eq(orders.tenantId, tenant.id),
        eq(orders.invoiceNo, invoiceNo),
        eq(users.email, email),
      ),
    )
    .limit(1)

  if (row && row.user.status === 'active') {
    const token = newToken()
    await db.insert(passwordResets).values({
      id: newId('rst'),
      userId: row.user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    })

    queueMail(
      resetPasswordMail({
        to: email,
        name: row.user.name,
        url: `${config.publicBaseUrl}/reset?token=${encodeURIComponent(token)}`,
        brand: tenant.name,
        brandColor: (tenant.brandJson as any)?.primary,
        statusUrl: tenantUrl(tenant, `/status-pesanan?invoice=${encodeURIComponent(invoiceNo)}&email=${encodeURIComponent(email)}`),
      }),
      { tenantId: tenant.id },
    )
  }

  return c.json({ ok: true, message: 'Jika pesanan ditemukan, tautan akses dikirim ke email Anda.' })
})

/** Ringkasan paket untuk halaman checkout — publik, tanpa data sensitif. */
checkoutRoutes.get('/:packageId', async (c) => {
  const tenant = c.get('tenant')!
  const [pkg] = await db
    .select()
    .from(packages)
    .where(
      and(
        eq(packages.id, c.req.param('packageId')),
        eq(packages.tenantId, tenant.id),
        eq(packages.isActive, true),
      ),
    )
    .limit(1)

  if (!pkg) return c.json({ error: 'Paket tidak ditemukan' }, 404)

  return c.json({
    tenant: { slug: tenant.slug, name: tenant.name, logoUrl: tenant.logoUrl, brand: tenant.brandJson },
    package: {
      id: pkg.id,
      name: pkg.name,
      priceIdr: pkg.priceIdr,
      durationDays: pkg.durationDays,
      attemptLimit: pkg.attemptLimit,
      examType: pkg.examType,
      features: pkg.featuresJson,
    },
  })
})

checkoutRoutes.post('/guest', async (c) => {
  const tenant = c.get('tenant')!
  const body = guestSchema.parse(await c.req.json())
  const email = body.email.toLowerCase().trim()

  const [pkg] = await db
    .select()
    .from(packages)
    .where(and(eq(packages.id, body.packageId), eq(packages.tenantId, tenant.id), eq(packages.isActive, true)))
    .limit(1)
  if (!pkg) return c.json({ error: 'Paket tidak ditemukan' }, 404)

  const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1)

  let userId: string
  let createdAccount = false

  if (existing) {
    if (existing.status !== 'active') return c.json({ error: 'Akun dengan email ini tidak aktif' }, 403)
    userId = existing.id

    // Pastikan ia anggota tenant ini; kalau belum, tambahkan sebagai siswa.
    const [membership] = await db
      .select({ id: tenantMembers.id })
      .from(tenantMembers)
      .where(and(eq(tenantMembers.tenantId, tenant.id), eq(tenantMembers.userId, userId)))
      .limit(1)

    if (!membership) {
      await db.insert(tenantMembers).values({ id: newId('tmb'), tenantId: tenant.id, userId, role: 'student' })
    }
  } else {
    userId = newId('usr')
    // Kata sandi acak yang tidak pernah dikirim ke siapa pun: akun hanya bisa
    // diakses lewat tautan "buat kata sandi" di email. Ini mencegah akun tamu
    // punya kata sandi yang bisa ditebak.
    const placeholder = await hashPassword(newToken())

    await db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        email,
        passwordHash: placeholder,
        name: body.name.trim(),
        phone: body.phone?.trim() || null,
        locale: tenant.defaultLocale,
      })
      await tx.insert(tenantMembers).values({
        id: newId('tmb'),
        tenantId: tenant.id,
        userId,
        role: 'student',
      })
    })
    createdAccount = true
  }

  // Kode promo dicek lebih dulu supaya pembeli mendapat pesan yang jelas
  // sebelum akun/order dibuat. Klaim kuota tetap dilakukan di dalam transaksi.
  const promoCode = body.promoCode ? normalizeCode(body.promoCode) : null
  let discountIdr = 0
  if (promoCode) {
    const check = await previewPromo(tenant.id, promoCode, pkg.priceIdr)
    if (!check.ok) return c.json({ error: check.error }, 400)
    discountIdr = check.discountIdr
  }
  const amountIdr = pkg.priceIdr - discountIdr
  // Referral tidak boleh menggagalkan checkout kalau kodenya salah/hapus.
  const affiliate = body.affiliateCode
    ? await resolveAffiliate(tenant.id, body.affiliateCode)
    : null

  // Buat pesanan — sama persis dengan jalur siswa yang sudah login.
  const commissionBps = tenant.commissionBps
  const commissionIdr = Math.round((amountIdr * commissionBps) / 10000)
  const orderId = newId('ord')
  const invoiceNo = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${orderId.slice(-6).toUpperCase()}`
  const provider = getProvider()

  try {
    await db.transaction(async (tx) => {
      await tx.insert(orders).values({
        id: orderId,
        invoiceNo,
        tenantId: tenant.id,
        userId,
        packageId: pkg.id,
        amountIdr,
        discountIdr,
        promoCode,
        affiliateId: affiliate?.id ?? null,
        commissionBps,
        commissionIdr,
        resellerNetIdr: amountIdr - commissionIdr,
        status: 'pending',
        provider: provider.name,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
      if (promoCode) {
        const claim = await claimPromo(tx, {
          tenantId: tenant.id,
          code: promoCode,
          amountIdr: pkg.priceIdr,
          userId,
          orderId,
        })
        if (!claim.ok) throw new PromoClaimError(claim.error)
      }
    })
  } catch (error) {
    if (error instanceof PromoClaimError) return c.json({ error: error.message }, 409)
    throw error
  }

  const charge = await createCharge(
    {
      orderId,
      invoiceNo,
      amountIdr,
      customerName: body.name.trim(),
      customerEmail: email,
      description: `${pkg.name} — ${tenant.name}`,
    },
    body.method,
  )

  await db
    .update(orders)
    .set({
      providerRef: charge.providerRef,
      redirectUrl: charge.redirectUrl,
      instructions: charge.instructions as Record<string, any> | null,
    })
    .where(eq(orders.id, orderId))

  // Hanya akun baru yang butuh tautan pembuatan kata sandi. Pemilik akun lama
  // sudah punya kata sandi sendiri.
  if (createdAccount) {
    const token = newToken()
    await db.insert(passwordResets).values({
      id: newId('rst'),
      userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 1000 * 60 * 60),
    })

    queueMail(
      setPasswordMail({
        to: email,
        name: body.name.trim(),
        url: `${config.publicBaseUrl}/reset?token=${encodeURIComponent(token)}`,
        brand: tenant.name,
        brandColor: (tenant.brandJson as any)?.primary,
        packageName: pkg.name,
        statusUrl: tenantUrl(tenant, `/status-pesanan?invoice=${encodeURIComponent(invoiceNo)}&email=${encodeURIComponent(email)}`),
      }),
      { tenantId: tenant.id },
    )
  }

  return c.json(
    {
      order: { id: orderId, invoiceNo, amountIdr, discountIdr, promoCode, status: charge.status, provider: provider.name },
      mode: charge.mode,
      method: body.method ?? 'snap',
      redirectUrl: charge.redirectUrl,
      embedToken: charge.embedToken ?? null,
      instructions: charge.instructions ?? null,
      createdAccount,
      email,
    },
    201,
  )
})
