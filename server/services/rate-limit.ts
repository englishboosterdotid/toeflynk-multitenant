/**
 * Rate limiting — in-memory sliding window.
 *
 * Adapted from the legacy project's Redis-backed limiter, simplified: Toeflynk
 * runs as a single Node process, so a Map with periodic eviction is enough and
 * removes a hard Redis dependency. If the platform is later scaled horizontally,
 * swap `store` for a Redis client — the public surface stays the same.
 *
 * Two axes are tracked per request:
 *   - IP based     → stops a single host from hammering an endpoint
 *   - Identity based → stops distributed guessing against one account
 */

import { config } from '../config'

const WINDOW_MS = 15 * 60 * 1000

export const LIMITS = {
  /** General API traffic. */
  DEFAULT: 60,
  /** Login, register, password reset — brute force surface. */
  AUTH: 5,
  /** Checkout, webhooks. */
  PAYMENT: 10,
  /** Data-heavy reads (result review, exports). */
  STRICT: 20,
} as const

export type RateLimitKind = keyof typeof LIMITS

type Entry = { hits: number[] }

const store = new Map<string, Entry>()

/** Evict entries whose every hit has fallen out of the window. */
function sweep(now = Date.now()) {
  const cutoff = now - WINDOW_MS
  for (const [key, entry] of store) {
    const live = entry.hits.filter((ts) => ts > cutoff)
    if (live.length === 0) store.delete(key)
    else entry.hits = live
  }
}

let sweeper: ReturnType<typeof setInterval> | null = null
function ensureSweeper() {
  if (sweeper) return
  sweeper = setInterval(() => sweep(), WINDOW_MS)
  // Never keep the process alive just for cleanup.
  if (typeof sweeper.unref === 'function') sweeper.unref()
}
ensureSweeper()

export interface RateLimitResult {
  ok: boolean
  limit: number
  remaining: number
  /** Epoch ms when the oldest hit expires and a slot frees up. */
  reset: number
  /** Seconds until retry is allowed (for the Retry-After header). */
  retryAfter: number
}

/**
 * Register one hit and report whether the caller is still within budget.
 * `scope` namespaces the counter so unrelated endpoints don't share a budget.
 */
export function hit(scope: string, identity: string, kind: RateLimitKind): RateLimitResult {
  const limit = LIMITS[kind]
  const key = `${scope}:${identity}`
  const now = Date.now()
  const cutoff = now - WINDOW_MS

  let entry = store.get(key)
  if (!entry) {
    entry = { hits: [] }
    store.set(key, entry)
  }

  entry.hits = entry.hits.filter((ts) => ts > cutoff)

  if (entry.hits.length >= limit) {
    const oldest = entry.hits[0]
    const reset = oldest + WINDOW_MS
    return {
      ok: false,
      limit,
      remaining: 0,
      reset,
      retryAfter: Math.max(1, Math.ceil((reset - now) / 1000)),
    }
  }

  entry.hits.push(now)
  return {
    ok: true,
    limit,
    remaining: limit - entry.hits.length,
    reset: entry.hits[0] + WINDOW_MS,
    retryAfter: 0,
  }
}

/** Clear the budget for a key — call after a successful auth so honest users aren't punished. */
export function reset(scope: string, identity: string) {
  store.delete(`${scope}:${identity}`)
}

/**
 * Best-effort client IP.
 *
 * Proxy headers are only consulted when `TRUST_PROXY=true`, because a directly
 * exposed app would otherwise let anyone spoof `X-Forwarded-For` and rotate
 * through unlimited budgets.
 */
export function clientIp(headers: Headers, remoteAddress?: string): string {
  const remote = remoteAddress?.replace(/^::ffff:/, '') || undefined

  if (config.trustProxy) {
    const cf = headers.get('cf-connecting-ip')
    if (cf) return cf.trim()
    const xff = headers.get('x-forwarded-for')
    if (xff) return xff.split(',')[0].trim()
    const real = headers.get('x-real-ip')
    if (real) return real.trim()
  }

  return remote || 'local'
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.floor(result.reset / 1000)),
  }
  if (!result.ok) headers['Retry-After'] = String(result.retryAfter)
  return headers
}

export function stats() {
  return { backend: 'memory', entries: store.size, windowMs: WINDOW_MS, limits: LIMITS }
}
