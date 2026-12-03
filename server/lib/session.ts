import { eq } from 'drizzle-orm'
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { config } from '../config'
import { db } from '../db/client'
import { sessions, users } from '../db/schema'
import { sha256 } from './crypto'
import { newId, newToken } from './ids'

export const SESSION_COOKIE = 'sid'
const MAX_AGE = 60 * 60 * 24 * 30

export async function createSession(c: Context, userId: string) {
  const token = newToken()
  await db.insert(sessions).values({
    id: newId('ses'),
    userId,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + MAX_AGE * 1000),
    ip: clientIp(c),
    userAgent: c.req.header('user-agent') ?? null,
  })
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: config.publicBaseUrl.startsWith('https://'),
    path: '/',
    maxAge: MAX_AGE,
  })
  return token
}

export async function destroySession(c: Context) {
  const token = getCookie(c, SESSION_COOKIE)
  if (token) {
    await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)))
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
}

export async function sessionUser(c: Context) {
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return null
  const rows = await db
    .select({ user: users, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, sha256(token)))
    .limit(1)
  const row = rows[0]
  if (!row) return null
  if (row.expiresAt.getTime() < Date.now()) {
    await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)))
    return null
  }
  return row.user
}

export function clientIp(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  const real = c.req.header('x-real-ip')
  if (real) return real
  try {
    return (c.env as any)?.remoteAddr ?? ''
  } catch {
    return ''
  }
}
