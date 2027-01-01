import { config } from '../config'

/**
 * Base URL for canonical/OG tags — honors custom domain, then PUBLIC_BASE_URL,
 * else derives from the request.
 */
export function baseUrl(c: any): string {
  const custom = typeof c.get === 'function' ? (c.get('customTenant') as { customDomain?: string | null } | null) : null
  if (custom?.customDomain) {
    const forwarded = c.req.header('x-forwarded-proto')
    return `${forwarded ?? 'https'}://${custom.customDomain}`
  }
  const explicit = process.env.PUBLIC_BASE_URL
  if (explicit) return explicit.replace(/\/$/, '')
  const host = c.req.header('host') ?? `localhost:${config.port}`
  const forwarded = c.req.header('x-forwarded-proto')
  const proto = forwarded ?? (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https')
  return `${proto}://${host}`
}
