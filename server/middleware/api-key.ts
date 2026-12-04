import { eq } from 'drizzle-orm'
import type { Context, Next } from 'hono'
import { db } from '../db/client'
import { apiKeys, tenants } from '../db/schema'
import { sha256 } from '../lib/crypto'
import type { AppEnv } from './auth'

/**
 * API key untuk integrasi tenant. Key mentah tidak pernah disimpan — hanya
 * hash SHA256 dan prefix untuk ditampilkan di dashboard.
 */
export async function requireApiKey(c: Context<AppEnv>, next: Next) {
  const raw = c.req.header('x-api-key')?.trim()
  if (!raw) return c.json({ error: 'Header X-API-Key diperlukan' }, 401)

  const [key] = await db.select().from(apiKeys).where(eq(apiKeys.keyHash, sha256(raw))).limit(1)
  if (!key || key.revokedAt) return c.json({ error: 'API key tidak valid' }, 403)

  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, key.tenantId)).limit(1)
  if (!tenant || tenant.status !== 'active') return c.json({ error: 'Tenant tidak aktif' }, 403)

  c.set('tenant', tenant)
  c.set('apiKey', {
    id: key.id,
    tenantId: key.tenantId,
    scopes: key.scopesJson,
  })

  void db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, key.id)).catch(() => {})
  await next()
}

export function hasScope(c: Context<AppEnv>, scope: string) {
  const scopes = c.get('apiKey')?.scopes ?? []
  return scopes.includes('*') || scopes.includes(scope)
}
