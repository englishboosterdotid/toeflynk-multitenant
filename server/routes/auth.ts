import { and, desc, eq, isNull, ne } from 'drizzle-orm'
import { Hono } from 'hono'
import { deleteCookie, getCookie } from 'hono/cookie'
import { z } from 'zod'
import { validateSlug } from '../../shared/constants'
import { defaultSiteDocument } from '../../shared/blocks'
import { config } from '../config'
import { db } from '../db/client'
import {
  attempts,
  certificates,
  entitlements,
  exams,
  notifications,
  orders,
  packages,
  passwordResets,
  pushSubscriptions,
  sessions,
  siteDocuments,
  studentProfiles,
  tenantMembers,
  tenants,
  users,
} from '../db/schema'
import { sha256 } from '../lib/crypto'
import { newId, newToken } from '../lib/ids'
import { hashPassword, verifyPassword } from '../lib/password'
import { SESSION_COOKIE, createSession, destroySession } from '../lib/session'
import {
  consumeRecoveryCode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  signTwoFactorChallenge,
  totpUri,
  verifyTotp,
  verifyTwoFactorChallenge,
} from '../lib/two-factor'
import { emailIdentity, rateLimit, requestIp, resetRateLimit } from '../middleware/rate-limit'
import { recordAudit } from '../services/audit'
import { tenantUrl } from '../services/custom-domain'
import { queueMail, resetPasswordMail, welcomeMail } from '../services/mail'
import type { AppEnv } from '../middleware/auth'

export const authRoutes = new Hono<AppEnv>()

// Brute-force and email-enumeration guards. Applied per-path so each counter
// has its own budget; both IP and submitted email are counted.
authRoutes.use('/login', rateLimit({ kind: 'AUTH', scope: 'auth:login', identity: emailIdentity }))
authRoutes.use('/login/2fa', rateLimit({ kind: 'AUTH', scope: 'auth:login2fa' }))
authRoutes.use('/register', rateLimit({ kind: 'AUTH', scope: 'auth:register', identity: emailIdentity }))
authRoutes.use('/password/forgot', rateLimit({ kind: 'AUTH', scope: 'auth:forgot', identity: emailIdentity }))
authRoutes.use('/password/reset', rateLimit({ kind: 'AUTH', scope: 'auth:reset' }))

const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(160),
  password: z.string().min(8).max(72),
  mode: z.enum(['reseller', 'student']).default('student'),
  tenantName: z.string().min(2).max(80).optional(),
  slug: z.string().min(3).max(30).optional(),
  tenantSlug: z.string().min(3).max(30).optional(),
})

authRoutes.post('/register', async (c) => {
  const body = registerSchema.parse(await c.req.json())
  const email = body.email.toLowerCase().trim()

  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1)
  if (existing[0]) return c.json({ error: 'Email sudah terdaftar' }, 409)

  const passwordHash = await hashPassword(body.password)
  const userId = newId('usr')

  if (body.mode === 'reseller') {
    const slug = (body.slug ?? '').toLowerCase().trim()
    if (!slug) return c.json({ error: 'Slug wajib diisi untuk reseller' }, 422)
    const slugError = validateSlug(slug)
    if (slugError) return c.json({ error: slugError }, 422)

    const taken = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, slug)).limit(1)
    if (taken[0]) return c.json({ error: 'Slug sudah dipakai' }, 409)

    const tenantId = newId('tnt')
    await db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        email,
        passwordHash,
        name: body.name,
        locale: 'id',
      })
      await tx.insert(tenants).values({
        id: tenantId,
        slug,
        name: body.tenantName?.trim() || body.name,
        ownerUserId: userId,
        commissionBps: config.platformCommissionBps,
        brandJson: {
          primary: '#1d4ed8',
          secondary: '#0f172a',
          accent: '#f59e0b',
          font: 'plus-jakarta',
          radius: 16,
          mode: 'light',
        },
        defaultLocale: 'id',
      })
      await tx.insert(tenantMembers).values({
        id: newId('tmb'),
        tenantId,
        userId,
        role: 'owner',
      })
      await tx.insert(siteDocuments).values({
        id: newId('doc'),
        tenantId,
        draftJson: defaultSiteDocument(body.tenantName?.trim() || body.name),
        version: 1,
      })
    })

    await createSession(c, userId)
    queueMail(
      welcomeMail({
        to: email,
        name: body.name,
        brand: body.tenantName?.trim() || body.name,
        url: `${config.publicBaseUrl}/${slug}/admin`,
        brandColor: '#1d4ed8',
      }),
    )
    return c.json({ ok: true, tenantSlug: slug, role: 'owner' }, 201)
  }

  const tenantSlug = (body.tenantSlug ?? '').toLowerCase().trim()
  if (!tenantSlug) return c.json({ error: 'Slug tenant wajib diisi' }, 422)
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, tenantSlug)).limit(1)
  if (!tenant || tenant.status !== 'active') return c.json({ error: 'Tenant tidak ditemukan' }, 404)

  await db.transaction(async (tx) => {
    await tx.insert(users).values({ id: userId, email, passwordHash, name: body.name, locale: tenant.defaultLocale })
    await tx.insert(tenantMembers).values({
      id: newId('tmb'),
      tenantId: tenant.id,
      userId,
      role: 'student',
    })
  })

  await createSession(c, userId)
  queueMail(
    welcomeMail({
      to: email,
      name: body.name,
      brand: tenant.name,
      url: tenantUrl(tenant, '/app'),
      brandColor: (tenant.brandJson as any)?.primary,
    }),
  )
  return c.json({ ok: true, tenantSlug: tenant.slug, role: 'student' }, 201)
})

authRoutes.post('/login', async (c) => {
  const body = z
    .object({ email: z.string().email(), password: z.string().min(1) })
    .parse(await c.req.json())

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, body.email.toLowerCase().trim()))
    .limit(1)

  if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
    return c.json({ error: 'Email atau kata sandi salah' }, 401)
  }
  if (user.status !== 'active') return c.json({ error: 'Akun tidak aktif' }, 403)

  // Bila 2FA aktif, jangan buat sesi dulu — minta kode TOTP lewat token tantangan.
  if (user.twoFactorEnabled && user.twoFactorSecret) {
    return c.json({
      ok: false,
      twoFactorRequired: true,
      challengeToken: signTwoFactorChallenge(user.id, config.sessionSecret),
    })
  }

  return finishLogin(c, user)
})

async function finishLogin(c: any, user: typeof users.$inferSelect) {
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id))
  await createSession(c, user.id)

  // Successful login wipes the brute-force budget for this account + host.
  resetRateLimit('auth:login', `id:${user.email.toLowerCase().trim()}`)
  resetRateLimit('auth:login', `ip:${requestIp(c)}`)

  const memberships = await db
    .select({ slug: tenants.slug, name: tenants.name, role: tenantMembers.role })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
    .where(eq(tenantMembers.userId, user.id))

  return c.json({
    ok: true,
    user: { id: user.id, name: user.name, email: user.email, isSuperadmin: user.isSuperadmin },
    memberships,
  })
}

authRoutes.post('/login/2fa', async (c) => {
  const body = z
    .object({ challengeToken: z.string().min(20).max(1000), code: z.string().min(4).max(12) })
    .parse(await c.req.json())

  const challenge = verifyTwoFactorChallenge(body.challengeToken, config.sessionSecret)
  if (!challenge.ok) return c.json({ error: 'Sesi verifikasi kedaluwarsa. Silakan masuk kembali.' }, 401)

  const [user] = await db.select().from(users).where(eq(users.id, challenge.userId)).limit(1)
  if (!user || user.status !== 'active' || !user.twoFactorEnabled || !user.twoFactorSecret) {
    return c.json({ error: 'Verifikasi dua langkah tidak tersedia untuk akun ini' }, 400)
  }

  if (verifyTotp(user.twoFactorSecret, body.code)) {
    resetRateLimit('auth:login2fa', `ip:${requestIp(c)}`)
    return finishLogin(c, user)
  }

  // Kode pemulihan sekali pakai bila perangkat autentikator hilang.
  const recovery = consumeRecoveryCode(user.twoFactorRecoveryCodes, body.code)
  if (recovery.ok) {
    await db
      .update(users)
      .set({ twoFactorRecoveryCodes: recovery.remaining })
      .where(eq(users.id, user.id))
    resetRateLimit('auth:login2fa', `ip:${requestIp(c)}`)
    return finishLogin(c, user)
  }

  return c.json({ error: 'Kode verifikasi tidak valid' }, 401)
})

authRoutes.post('/logout', async (c) => {
  await destroySession(c)
  return c.json({ ok: true })
})

authRoutes.get('/me', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ user: null, memberships: [] })
  const memberships = await db
    .select({
      tenantId: tenantMembers.tenantId,
      role: tenantMembers.role,
      slug: tenants.slug,
      name: tenants.name,
      logoUrl: tenants.logoUrl,
    })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
    .where(eq(tenantMembers.userId, user.id))

  return c.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      locale: user.locale,
      isSuperadmin: user.isSuperadmin,
      avatarUrl: user.avatarUrl,
      twoFactorEnabled: user.twoFactorEnabled,
    },
    memberships,
  })
})

authRoutes.patch('/me', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const body = z
    .object({ name: z.string().min(2).max(80).optional(), locale: z.enum(['id', 'en']).optional() })
    .parse(await c.req.json())
  await db.update(users).set(body).where(eq(users.id, user.id))
  return c.json({ ok: true })
})

/* --------------------------- 2FA (TOTP) ---------------------------- */

authRoutes.post('/2fa/setup', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  if (user.twoFactorEnabled) return c.json({ error: 'Verifikasi dua langkah sudah aktif' }, 409)

  const secret = generateTotpSecret()
  await db.update(users).set({ twoFactorSecret: secret }).where(eq(users.id, user.id))
  return c.json({
    secret,
    otpauthUrl: totpUri({ secret, email: user.email }),
    issuer: 'Toeflynk',
  })
})

authRoutes.post('/2fa/enable', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const body = z.object({ code: z.string().min(4).max(12) }).parse(await c.req.json())

  const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1)
  if (!row?.twoFactorSecret) return c.json({ error: 'Jalankan penyiapan 2FA terlebih dahulu' }, 400)
  if (row.twoFactorEnabled) return c.json({ error: 'Verifikasi dua langkah sudah aktif' }, 409)
  if (!verifyTotp(row.twoFactorSecret, body.code)) return c.json({ error: 'Kode verifikasi tidak valid' }, 400)

  const recoveryCodes = generateRecoveryCodes()
  await db
    .update(users)
    .set({
      twoFactorEnabled: true,
      twoFactorRecoveryCodes: recoveryCodes.map(hashRecoveryCode),
    })
    .where(eq(users.id, user.id))
  return c.json({ ok: true, recoveryCodes })
})

/** Buat ulang kode pemulihan (kode lama langsung tidak berlaku). */
authRoutes.post('/2fa/recovery-codes', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const body = z.object({ password: z.string().min(1) }).parse(await c.req.json())

  const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1)
  if (!row) return c.json({ error: 'Akun tidak ditemukan' }, 404)
  if (!row.twoFactorEnabled) return c.json({ error: 'Verifikasi dua langkah belum aktif' }, 400)
  if (!(await verifyPassword(body.password, row.passwordHash))) {
    return c.json({ error: 'Kata sandi salah' }, 401)
  }

  const recoveryCodes = generateRecoveryCodes()
  await db
    .update(users)
    .set({ twoFactorRecoveryCodes: recoveryCodes.map(hashRecoveryCode) })
    .where(eq(users.id, user.id))
  return c.json({ recoveryCodes })
})

authRoutes.post('/2fa/disable', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const body = z
    .object({ password: z.string().min(1), code: z.string().max(12).optional() })
    .parse(await c.req.json())

  const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1)
  if (!row) return c.json({ error: 'Akun tidak ditemukan' }, 404)
  if (!(await verifyPassword(body.password, row.passwordHash))) {
    return c.json({ error: 'Kata sandi salah' }, 401)
  }
  if (row.twoFactorEnabled && row.twoFactorSecret) {
    const totpOk = Boolean(body.code && verifyTotp(row.twoFactorSecret, body.code))
    const recovery = totpOk || !body.code ? { ok: false, remaining: row.twoFactorRecoveryCodes ?? [] } : consumeRecoveryCode(row.twoFactorRecoveryCodes, body.code)
    if (!totpOk && !recovery.ok) {
      return c.json({ error: 'Kode verifikasi tidak valid' }, 400)
    }
  }

  await db
    .update(users)
    .set({ twoFactorEnabled: false, twoFactorSecret: null, twoFactorRecoveryCodes: null })
    .where(eq(users.id, user.id))
  return c.json({ ok: true })
})

/* -------------------------- ganti kata sandi ------------------------ */

authRoutes.post('/password/change', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const body = z
    .object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8).max(72),
    })
    .parse(await c.req.json())

  const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1)
  if (!row) return c.json({ error: 'Akun tidak ditemukan' }, 404)
  if (!(await verifyPassword(body.currentPassword, row.passwordHash))) {
    return c.json({ error: 'Kata sandi saat ini salah' }, 401)
  }
  if (await verifyPassword(body.newPassword, row.passwordHash)) {
    return c.json({ error: 'Kata sandi baru tidak boleh sama dengan yang lama' }, 400)
  }

  const currentHash = currentSessionHash(c)
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash: await hashPassword(body.newPassword) }).where(eq(users.id, user.id))
    await tx
      .delete(sessions)
      .where(
        currentHash
          ? and(eq(sessions.userId, user.id), ne(sessions.tokenHash, currentHash))
          : eq(sessions.userId, user.id),
      )
  })
  return c.json({ ok: true })
})

/* --------------------------- sesi aktif ---------------------------- */

function currentSessionHash(c: any) {
  const token = getCookie(c, SESSION_COOKIE)
  return token ? sha256(token) : null
}

authRoutes.get('/sessions', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const currentHash = currentSessionHash(c)
  const rows = await db
    .select({
      id: sessions.id,
      ip: sessions.ip,
      userAgent: sessions.userAgent,
      createdAt: sessions.createdAt,
      expiresAt: sessions.expiresAt,
      tokenHash: sessions.tokenHash,
    })
    .from(sessions)
    .where(eq(sessions.userId, user.id))
    .orderBy(desc(sessions.createdAt))
    .limit(50)

  return c.json({
    sessions: rows.map((row) => ({
      id: row.id,
      ip: row.ip,
      userAgent: row.userAgent,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      current: currentHash !== null && row.tokenHash === currentHash,
    })),
  })
})

authRoutes.delete('/sessions/:id', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const currentHash = currentSessionHash(c)
  const [row] = await db
    .select({ id: sessions.id, tokenHash: sessions.tokenHash })
    .from(sessions)
    .where(and(eq(sessions.id, c.req.param('id')), eq(sessions.userId, user.id)))
    .limit(1)
  if (!row) return c.json({ error: 'Sesi tidak ditemukan' }, 404)

  await db.delete(sessions).where(and(eq(sessions.id, row.id), eq(sessions.userId, user.id)))
  const isCurrent = currentHash !== null && row.tokenHash === currentHash
  if (isCurrent) deleteCookie(c, SESSION_COOKIE, { path: '/' })
  return c.json({ ok: true, current: isCurrent })
})

authRoutes.post('/sessions/revoke-others', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const currentHash = currentSessionHash(c)
  const rows = await db
    .delete(sessions)
    .where(
      currentHash
        ? and(eq(sessions.userId, user.id), ne(sessions.tokenHash, currentHash))
        : eq(sessions.userId, user.id),
    )
    .returning({ id: sessions.id })
  return c.json({ ok: true, revoked: rows.length })
})

/* --------------------- ekspor & hapus akun -------------------------- */

/** Unduh seluruh data pribadi milik pengguna yang sedang masuk (format JSON). */
authRoutes.get('/export', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)

  const [profile] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      locale: users.locale,
      twoFactorEnabled: users.twoFactorEnabled,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, user.id))
    .limit(1)

  const memberships = await db
    .select({ tenant: tenants.name, slug: tenants.slug, role: tenantMembers.role, joinedAt: tenantMembers.createdAt })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
    .where(eq(tenantMembers.userId, user.id))

  const myOrders = await db
    .select({
      invoiceNo: orders.invoiceNo,
      packageName: packages.name,
      amountIdr: orders.amountIdr,
      discountIdr: orders.discountIdr,
      status: orders.status,
      createdAt: orders.createdAt,
      paidAt: orders.paidAt,
    })
    .from(orders)
    .leftJoin(packages, eq(packages.id, orders.packageId))
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt))

  const myEntitlements = await db
    .select({
      packageName: packages.name,
      examType: entitlements.examType,
      attemptsTotal: entitlements.attemptsTotal,
      attemptsUsed: entitlements.attemptsUsed,
      expiresAt: entitlements.expiresAt,
      status: entitlements.status,
    })
    .from(entitlements)
    .leftJoin(packages, eq(packages.id, entitlements.packageId))
    .where(eq(entitlements.userId, user.id))

  const myAttempts = await db
    .select({
      attemptId: attempts.id,
      examTitle: exams.title,
      examType: exams.examType,
      status: attempts.status,
      totalScore: attempts.totalScore,
      band: attempts.band,
      integrityScore: attempts.integrityScore,
      flagged: attempts.flagged,
      startedAt: attempts.startedAt,
      submittedAt: attempts.submittedAt,
    })
    .from(attempts)
    .leftJoin(exams, eq(exams.id, attempts.examId))
    .where(eq(attempts.userId, user.id))
    .orderBy(desc(attempts.startedAt))

  const myCertificates = await db
    .select({
      serial: certificates.serial,
      examTitle: certificates.examTitle,
      scoreLabel: certificates.scoreLabel,
      status: certificates.status,
      issuedAt: certificates.issuedAt,
    })
    .from(certificates)
    .innerJoin(attempts, eq(attempts.id, certificates.attemptId))
    .where(eq(attempts.userId, user.id))

  return c.json({
    exportedAt: new Date().toISOString(),
    profile,
    memberships,
    orders: myOrders,
    entitlements: myEntitlements,
    attempts: myAttempts,
    certificates: myCertificates,
  })
})

/**
 * Hapus akun (anonimisasi). Data ujian & transaksi tetap disimpan tanpa
 * identitas untuk kewajiban hukum/akuntansi. Pemilik tenant ditolak agar
 * lembaga tidak yatim; superadmin ditolak.
 */
authRoutes.delete('/account', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const body = z
    .object({ password: z.string().min(1), confirm: z.string() })
    .parse(await c.req.json())

  if (body.confirm.trim().toUpperCase() !== 'HAPUS') {
    return c.json({ error: 'Ketik HAPUS untuk mengonfirmasi penghapusan akun' }, 400)
  }
  if (user.isSuperadmin) {
    return c.json({ error: 'Akun superadmin tidak dapat dihapus dari halaman ini' }, 403)
  }
  const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1)
  if (!row || !(await verifyPassword(body.password, row.passwordHash))) {
    return c.json({ error: 'Kata sandi salah' }, 401)
  }
  const owned = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.ownerUserId, user.id))
    .limit(1)
  if (owned.length) {
    return c.json(
      { error: 'Akun ini adalah pemilik lembaga. Transfer kepemilikan atau hubungi dukungan sebelum menghapus akun.' },
      409,
    )
  }

  const placeholder = await hashPassword(newToken())
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        email: `deleted+${user.id}@toeflynk.invalid`,
        name: 'Akun Dihapus',
        phone: null,
        avatarUrl: null,
        passwordHash: placeholder,
        status: 'deleted',
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorRecoveryCodes: null,
      })
      .where(eq(users.id, user.id))
    await tx.delete(sessions).where(eq(sessions.userId, user.id))
    await tx.delete(passwordResets).where(eq(passwordResets.userId, user.id))
    await tx.delete(tenantMembers).where(eq(tenantMembers.userId, user.id))
    await tx.delete(notifications).where(eq(notifications.userId, user.id))
    await tx.delete(studentProfiles).where(eq(studentProfiles.userId, user.id))
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id))
  })

  await recordAudit({
    tenantId: null,
    actorId: user.id,
    action: 'account.delete',
    entity: 'user',
    entityId: user.id,
    after: { anonymized: true },
  })
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
  return c.json({ ok: true })
})

authRoutes.post('/password/forgot', async (c) => {
  const body = z.object({ email: z.string().email() }).parse(await c.req.json())
  const [user] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(eq(users.email, body.email.toLowerCase().trim()))
    .limit(1)

  if (user) {
    const token = newToken()
    await db.insert(passwordResets).values({
      id: newId('rst'),
      userId: user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 1000 * 60 * 60),
    })

    const [membership] = await db
      .select({ name: tenants.name, brand: tenants.brandJson })
      .from(tenantMembers)
      .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
      .where(eq(tenantMembers.userId, user.id))
      .limit(1)

    queueMail(
      resetPasswordMail({
        to: body.email.toLowerCase().trim(),
        name: user.name,
        url: `${config.publicBaseUrl}/reset?token=${encodeURIComponent(token)}`,
        brand: membership?.name ?? 'Toeflynk',
        brandColor: (membership?.brand as any)?.primary,
      }),
    )
  }

  // Selalu balas sama agar tidak membocorkan email mana yang terdaftar.
  return c.json({ ok: true, message: 'Jika email terdaftar, tautan reset telah dikirim.' })
})

authRoutes.post('/password/reset', async (c) => {
  const body = z
    .object({ token: z.string().min(10), password: z.string().min(8).max(72) })
    .parse(await c.req.json())

  const [row] = await db
    .select()
    .from(passwordResets)
    .where(and(eq(passwordResets.tokenHash, sha256(body.token)), isNull(passwordResets.usedAt)))
    .limit(1)

  if (!row || row.expiresAt.getTime() < Date.now()) {
    return c.json({ error: 'Token reset tidak valid atau kedaluwarsa' }, 400)
  }
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash: await hashPassword(body.password) }).where(eq(users.id, row.userId))
    await tx.update(passwordResets).set({ usedAt: new Date() }).where(eq(passwordResets.id, row.id))
    // Sesi lama tidak boleh tetap hidup setelah kata sandi direset.
    await tx.delete(sessions).where(eq(sessions.userId, row.userId))
  })
  return c.json({ ok: true })
})
