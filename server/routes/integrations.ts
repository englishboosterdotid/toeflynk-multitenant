import { desc, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { db } from '../db/client'
import { attempts, orders, packages, tenantMembers, users } from '../db/schema'
import type { AppEnv } from '../middleware/auth'
import { hasScope, requireApiKey } from '../middleware/api-key'
import { rateLimit } from '../middleware/rate-limit'

/**
 * API publik untuk integrasi reseller. Selalu tenant-scoped lewat API key —
 * tidak ada query param tenant yang bisa disalahgunakan.
 */
export const integrationRoutes = new Hono<AppEnv>()
integrationRoutes.use('*', requireApiKey)
integrationRoutes.use('*', rateLimit({ kind: 'DEFAULT', scope: 'api:integration' }))

const forbid = (c: any) => c.json({ error: 'Scope API key tidak mencukupi' }, 403)

integrationRoutes.get('/orders', async (c) => {
  if (!hasScope(c, 'orders:read')) return forbid(c)
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.tenantId, c.get('tenant')!.id))
    .orderBy(desc(orders.createdAt))
    .limit(100)
  return c.json({
    orders: rows.map((o) => ({
      id: o.id,
      invoiceNo: o.invoiceNo,
      amountIdr: o.amountIdr,
      discountIdr: o.discountIdr,
      status: o.status,
      promoCode: o.promoCode,
      paidAt: o.paidAt,
      createdAt: o.createdAt,
    })),
  })
})

integrationRoutes.get('/attempts', async (c) => {
  if (!hasScope(c, 'attempts:read')) return forbid(c)
  const rows = await db
    .select()
    .from(attempts)
    .where(eq(attempts.tenantId, c.get('tenant')!.id))
    .orderBy(desc(attempts.startedAt))
    .limit(100)
  return c.json({
    attempts: rows.map((a) => ({
      id: a.id,
      status: a.status,
      totalScore: a.totalScore,
      band: a.band,
      flagged: a.flagged,
      integrityScore: a.integrityScore,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
    })),
  })
})

integrationRoutes.get('/packages', async (c) => {
  if (!hasScope(c, 'packages:read')) return forbid(c)
  const rows = await db
    .select()
    .from(packages)
    .where(eq(packages.tenantId, c.get('tenant')!.id))
    .orderBy(desc(packages.createdAt))
    .limit(100)
  return c.json({
    packages: rows.map((p) => ({
      id: p.id,
      name: p.name,
      priceIdr: p.priceIdr,
      durationDays: p.durationDays,
      attemptLimit: p.attemptLimit,
      isActive: p.isActive,
    })),
  })
})

integrationRoutes.get('/students', async (c) => {
  if (!hasScope(c, 'students:read')) return forbid(c)
  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email, createdAt: users.createdAt })
    .from(tenantMembers)
    .innerJoin(users, eq(users.id, tenantMembers.userId))
    .where(eq(tenantMembers.tenantId, c.get('tenant')!.id))
    .limit(100)
  return c.json({ students: rows })
})
