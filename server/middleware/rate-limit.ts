import type { Context, MiddlewareHandler } from 'hono'
import {
  clientIp,
  hit,
  rateLimitHeaders,
  reset as resetBudget,
  type RateLimitKind,
} from '../services/rate-limit'

/**
 * Client IP for a Hono context. `@hono/node-server` exposes the raw socket via
 * `c.env.incoming`, which is the only trustworthy source when we are not behind
 * a proxy.
 */
export function requestIp(c: Context): string {
  const incoming = (c.env as any)?.incoming
  const remote: string | undefined =
    incoming?.socket?.remoteAddress ?? incoming?.connection?.remoteAddress
  return clientIp(c.req.raw.headers, remote)
}

interface Options {
  kind?: RateLimitKind
  /** Namespace for the counter. Defaults to method + path. */
  scope?: string
  /**
   * Only count these methods. Lets a single path host both a cheap read and an
   * expensive write (e.g. GET vs POST /orders) without the read eating the
   * write's budget.
   */
  methods?: string[]
  /**
   * Also count against this identity (e.g. the submitted email) so that a
   * botnet rotating IPs still exhausts a per-account budget.
   */
  identity?: (c: Context) => string | undefined | Promise<string | undefined>
  /** Skip counting entirely (e.g. health checks). */
  skip?: (c: Context) => boolean
}

function deny(c: Context, result: ReturnType<typeof hit>) {
  const headers = rateLimitHeaders(result)
  return c.json(
    {
      error: 'Terlalu banyak percobaan. Silakan coba lagi nanti.',
      retryAfter: result.retryAfter,
    },
    429,
    headers,
  )
}

/**
 * Hono middleware enforcing a per-IP (and optionally per-identity) budget.
 * Successful requests decrement the budget; failures are counted too, which is
 * what we want for login (a wrong password still costs a slot).
 */
export function rateLimit(options: Options = {}): MiddlewareHandler {
  const kind = options.kind ?? 'DEFAULT'

  return async (c, next) => {
    if (options.skip?.(c)) return next()
    if (options.methods && !options.methods.includes(c.req.method)) return next()

    const scope = options.scope ?? `${c.req.method}:${c.req.routePath || c.req.path}`
    const ip = requestIp(c)

    const ipResult = hit(scope, `ip:${ip}`, kind)
    if (!ipResult.ok) return deny(c, ipResult)

    if (options.identity) {
      const raw = await options.identity(c)
      const identity = raw?.toLowerCase().trim()
      if (identity) {
        const idResult = hit(scope, `id:${identity}`, kind)
        if (!idResult.ok) return deny(c, idResult)
      }
    }

    await next()

    // Surface the budget on successful responses too, so clients can back off
    // proactively instead of discovering the limit the hard way.
    for (const [key, value] of Object.entries(rateLimitHeaders(ipResult))) {
      if (key !== 'Retry-After') c.header(key, value)
    }
  }
}

/** Read the `email` field from a JSON body without consuming the stream twice. */
export async function emailIdentity(c: Context): Promise<string | undefined> {
  try {
    const clone = c.req.raw.clone()
    const body = (await clone.json()) as { email?: unknown }
    return typeof body.email === 'string' ? body.email : undefined
  } catch {
    return undefined
  }
}

export { resetBudget as resetRateLimit }
