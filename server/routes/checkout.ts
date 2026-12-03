import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { config } from '../config'
import { db } from '../db/client'
import { orders, packages, passwordResets, tenantMembers, tenants, users } from '../db/schema'
import { sha256 } from '../lib/crypto'
import { newId, newToken } from '../lib/ids'
import { hashPassword } from '../lib/password'
import type { AppEnv } from '../middleware/auth'
import { rateLimit } from '../middleware/rate-limit'
import { queueMail, setPasswordMail } from '../services/mail'
import { createCharge, getProvider } from '../services/payment'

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

const guestSchema = z.object({
  packageId: z.string().min(3),
  name: z.string().min(2).max(80),
  email: z.string().email().max(160),
  phone: z.string().max(30).optional(),
  method: z.string().optional(),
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

  // Buat pesanan — sama persis dengan jalur siswa yang sudah login.
  const commissionBps = tenant.commissionBps
  const commissionIdr = Math.round((pkg.priceIdr * commissionBps) / 10000)
  const orderId = newId('ord')
  const invoiceNo = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${orderId.slice(-6).toUpperCase()}`
  const provider = getProvider()

  await db.insert(orders).values({
    id: orderId,
    invoiceNo,
    tenantId: tenant.id,
    userId,
    packageId: pkg.id,
    amountIdr: pkg.priceIdr,
    commissionBps,
    commissionIdr,
    resellerNetIdr: pkg.priceIdr - commissionIdr,
    status: 'pending',
    provider: provider.name,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  })

  const charge = await createCharge(
    {
      orderId,
      invoiceNo,
      amountIdr: pkg.priceIdr,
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
      }),
      { tenantId: tenant.id },
    )
  }

  return c.json(
    {
      order: { id: orderId, invoiceNo, amountIdr: pkg.priceIdr, status: charge.status, provider: provider.name },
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
