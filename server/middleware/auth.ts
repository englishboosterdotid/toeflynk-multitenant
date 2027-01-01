import { and, eq } from 'drizzle-orm'
import type { Context, Next } from 'hono'
import { db } from '../db/client'
import { tenantMembers, tenants } from '../db/schema'
import type { Tenant, User } from '../db/schema'
import type { TenantRole } from '../../shared/types'
import { sessionUser } from '../lib/session'

export type AppEnv = {
  Variables: {
    user: User | null
    tenant: Tenant | null
    /** Terisi bila request datang lewat domain kustom tenant yang sudah terverifikasi. */
    customTenant: Tenant | null
    membership: { role: TenantRole } | null
    apiKey: { id: string; tenantId: string; scopes: string[] } | null
  }
}

export async function attachSession(c: Context<AppEnv>, next: Next) {
  const user = await sessionUser(c as any)
  c.set('user', user)
  await next()
}

export async function requireAuth(c: Context<AppEnv>, next: Next) {
  if (!c.get('user')) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  await next()
}

export async function requireSuperadmin(c: Context<AppEnv>, next: Next) {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  if (!user.isSuperadmin) return c.json({ error: 'Akses khusus admin platform' }, 403)
  await next()
}

export async function resolveTenant(c: Context<AppEnv>, next: Next) {
  const slug = c.req.param('slug')
  if (!slug) return c.json({ error: 'Tenant tidak ditemukan' }, 404)
  const rows = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1)
  const tenant = rows[0]
  if (!tenant || tenant.status !== 'active') {
    return c.json({ error: 'Tenant tidak ditemukan atau tidak aktif' }, 404)
  }
  c.set('tenant', tenant)
  await next()
}

export async function resolveMembership(c: Context<AppEnv>, next: Next) {
  const user = c.get('user')
  const tenant = c.get('tenant')
  if (user && tenant) {
    const rows = await db
      .select({ role: tenantMembers.role })
      .from(tenantMembers)
      .where(and(eq(tenantMembers.tenantId, tenant.id), eq(tenantMembers.userId, user.id)))
      .limit(1)
    c.set('membership', rows[0] ?? null)
  }
  await next()
}

export async function requireTenantAdmin(c: Context<AppEnv>, next: Next) {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  if (user.isSuperadmin) return next()
  const membership = c.get('membership')
  if (!membership || (membership.role !== 'owner' && membership.role !== 'staff')) {
    return c.json({ error: 'Akses khusus pengelola tenant' }, 403)
  }
  await next()
}

export async function requireTenantMember(c: Context<AppEnv>, next: Next) {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  if (user.isSuperadmin) return next()
  if (!c.get('membership')) return c.json({ error: 'Anda bukan anggota tenant ini' }, 403)
  await next()
}

/** Pastikan resource milik tenant yang sedang diakses (anti kebocoran lintas tenant). */
export function sameTenant(resourceTenantId: string, c: Context<AppEnv>) {
  const tenant = c.get('tenant')
  const user = c.get('user')
  if (user?.isSuperadmin) return true
  return Boolean(tenant && tenant.id === resourceTenantId)
}
