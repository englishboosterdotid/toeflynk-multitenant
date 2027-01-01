import { and, eq, isNotNull } from 'drizzle-orm'
import type { Context, Next } from 'hono'
import { db } from '../db/client'
import { tenants } from '../db/schema'
import { customDomainRoute, isPlatformHost, normalizeHost } from '../services/custom-domain'
import type { AppEnv } from './auth'

/**
 * Kenali tenant dari domain kustom (bila `Host` bukan domain platform).
 * Host yang tidak terdaftar tidak dilayani untuk halaman HTML (404), sehingga
 * domain yang diarahkan sembarangan ke server tidak menampilkan situs platform.
 */
export async function resolveCustomDomain(c: Context<AppEnv>, next: Next) {
  const host = normalizeHost(c.req.header('host'))
  if (!host || isPlatformHost(host)) {
    c.set('customTenant', null)
    return next()
  }

  const [tenant] = await db
    .select()
    .from(tenants)
    .where(and(eq(tenants.customDomain, host), isNotNull(tenants.customDomainVerifiedAt)))
    .limit(1)

  if (!tenant || tenant.status !== 'active') {
    c.set('customTenant', null)
    if (c.req.method === 'GET' || c.req.method === 'HEAD') {
      const path = c.req.path
      if (!path.startsWith('/api/') && !path.startsWith('/assets/') && !/\.[a-z0-9]+$/i.test(path)) {
        return c.text('Domain tidak terdaftar.', 404)
      }
    }
    return next()
  }

  c.set('customTenant', tenant)
  await next()
}

/** Arahkan path root domain kustom ke `/<slug>/...` dan tolak path milik tenant lain. */
export async function routeCustomDomain(c: Context<AppEnv>, next: Next) {
  const tenant = c.get('customTenant')
  if (!tenant) return next()
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return next()

  const url = new URL(c.req.url)
  const route = customDomainRoute(c.req.path, url.search, tenant.slug)
  if (route.action === 'redirect') return c.redirect(route.location, 302)
  if (route.action === 'notFound') return c.text('Halaman tidak ditemukan.', 404)
  await next()
}
