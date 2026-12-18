import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { config } from '../config'
import { db } from '../db/client'
import { pushSubscriptions, tenants } from '../db/schema'
import { newId } from '../lib/ids'
import type { AppEnv } from '../middleware/auth'
import { pushConfigured, sendPushToUsers } from '../services/push'

export const pushRoutes = new Hono<AppEnv>()

pushRoutes.get('/key', (c) => c.json({ publicKey: pushConfigured() ? config.push.publicKey : null }))

pushRoutes.post('/subscribe', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const body = z
    .object({
      endpoint: z.string().url().max(800),
      keys: z.object({ p256dh: z.string().min(10).max(300), auth: z.string().min(4).max(120) }),
      tenantSlug: z.string().max(40).optional(),
    })
    .parse(await c.req.json())

  let tenantId: string | null = null
  if (body.tenantSlug) {
    const [tenant] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.slug, body.tenantSlug))
      .limit(1)
    tenantId = tenant?.id ?? null
  }

  await db
    .insert(pushSubscriptions)
    .values({
      id: newId('psh'),
      userId: user.id,
      tenantId,
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      userAgent: c.req.header('user-agent') ?? null,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId: user.id, tenantId, p256dh: body.keys.p256dh, auth: body.keys.auth },
    })
  return c.json({ ok: true })
})

pushRoutes.delete('/subscribe', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  const body = z.object({ endpoint: z.string().min(10).max(800) }).parse(await c.req.json())
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.endpoint, body.endpoint), eq(pushSubscriptions.userId, user.id)))
  return c.json({ ok: true })
})

pushRoutes.post('/test', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Silakan masuk terlebih dahulu' }, 401)
  if (!pushConfigured()) return c.json({ error: 'Push notification belum dikonfigurasi di server.' }, 400)
  const result = await sendPushToUsers([user.id], {
    title: 'Notifikasi uji',
    body: 'Push notification aktif di perangkat ini.',
    url: '/',
    tag: 'test',
  })
  return c.json({ ok: true, ...result })
})
