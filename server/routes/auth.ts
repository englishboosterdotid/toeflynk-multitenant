import { and, eq, isNull } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { validateSlug } from '../../shared/constants'
import { defaultSiteDocument } from '../../shared/blocks'
import { config } from '../config'
import { db } from '../db/client'
import {
  passwordResets,
  siteDocuments,
  tenantMembers,
  tenants,
  users,
} from '../db/schema'
import { sha256 } from '../lib/crypto'
import { newId, newToken } from '../lib/ids'
import { hashPassword, verifyPassword } from '../lib/password'
import { createSession, destroySession } from '../lib/session'
import { emailIdentity, rateLimit, requestIp, resetRateLimit } from '../middleware/rate-limit'
import { queueMail, resetPasswordMail, welcomeMail } from '../services/mail'
import type { AppEnv } from '../middleware/auth'

export const authRoutes = new Hono<AppEnv>()

// Brute-force and email-enumeration guards. Applied per-path so each counter
// has its own budget; both IP and submitted email are counted.
authRoutes.use('/login', rateLimit({ kind: 'AUTH', scope: 'auth:login', identity: emailIdentity }))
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
      url: `${config.publicBaseUrl}/${tenant.slug}/app`,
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
  })
  return c.json({ ok: true })
})
