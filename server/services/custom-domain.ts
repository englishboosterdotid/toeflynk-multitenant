import { resolveCname, resolveTxt } from 'node:dns/promises'
import { config } from '../config'
import type { Tenant } from '../db/schema'

/* ------------------------------ host & domain ------------------------------ */

const DOMAIN_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/** Host dari header Host/URL: huruf kecil, tanpa port, tanpa titik akhir. */
export function normalizeHost(value: string | undefined | null): string {
  let host = String(value ?? '').trim().toLowerCase()
  if (!host) return ''
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    return end > 0 ? host.slice(0, end + 1) : host
  }
  host = host.split(':')[0]
  return host.replace(/\.$/, '')
}

/** Rapikan input domain dari pengguna: buang protokol, path, port, dan huruf besar. */
export function normalizeDomainInput(value: string): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .split('/')[0]
    .split('?')[0]
    .split('#')[0]
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
}

export function isValidDomain(domain: string): boolean {
  return DOMAIN_RE.test(domain)
}

function platformBaseHost(): string {
  try {
    return normalizeHost(new URL(config.publicBaseUrl).host)
  } catch {
    return ''
  }
}

export function platformHosts(): Set<string> {
  const hosts = new Set<string>(['localhost', '127.0.0.1', '[::1]', '::1'])
  const base = platformBaseHost()
  if (base) hosts.add(base)
  for (const host of config.customDomain.platformHosts) hosts.add(normalizeHost(host))
  return hosts
}

/** Apakah host adalah domain platform (bukan domain kustom tenant). */
export function isPlatformHost(host: string): boolean {
  if (!host) return true
  if (platformHosts().has(host)) return true
  // Akses langsung lewat IP server (mis. health check internal) tetap dianggap platform.
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
}

/** Domain yang tidak boleh dipakai sebagai domain kustom tenant. */
export function isReservedDomain(domain: string): boolean {
  if (!domain) return true
  if (platformHosts().has(domain)) return true
  const base = platformBaseHost()
  if (base && !base.startsWith('localhost') && !/^\d+\./.test(base) && domain.endsWith(`.${base}`)) return true
  if (domain.endsWith('.localhost') || domain.endsWith('.local') || domain.endsWith('.internal')) return true
  if (domain.endsWith('.test') || domain.endsWith('.example') || domain.endsWith('.invalid')) return true
  return false
}

/* ------------------------------ routing di domain kustom ------------------------------ */

const TENANT_ROOTS = ['/app', '/admin', '/masuk', '/daftar', '/lupa', '/checkout', '/status-pesanan', '/blog']
const GLOBAL_ROOTS = ['/login', '/register', '/forgot', '/reset', '/docs', '/legal', '/keamanan']

export type DomainRoute = { action: 'next' } | { action: 'redirect'; location: string } | { action: 'notFound' }

/**
 * Aturan path pada domain kustom tenant:
 * - `/` dan path milik tenant (`/app`, `/admin`, `/masuk`, …) diarahkan ke `/<slug>/...`;
 * - `/<slug>/...`, API, aset statis, dan halaman global platform dilayani apa adanya;
 * - path lain (termasuk slug tenant lain) → 404 agar domain hanya melayani tenant pemiliknya.
 */
export function customDomainRoute(path: string, search: string, slug: string): DomainRoute {
  if (
    path === '/api' ||
    path.startsWith('/api/') ||
    path.startsWith('/assets/') ||
    path.startsWith('/v/') ||
    path.startsWith('/verify/') ||
    path.startsWith('/uploads/') ||
    path.startsWith('/.well-known/') ||
    path === '/sw.js' ||
    path === '/manifest.webmanifest' ||
    path === '/robots.txt' ||
    path === '/favicon.ico'
  ) {
    return { action: 'next' }
  }
  const prefix = `/${slug}`
  if (path === prefix || path.startsWith(`${prefix}/`)) return { action: 'next' }
  if (/\.[a-z0-9]+$/i.test(path)) return { action: 'notFound' }
  if (path === '/') return { action: 'redirect', location: `${prefix}${search}` }
  // blog bahasa Inggris ikut dipetakan ke prefix tenant
  if (path === '/en/blog' || path.startsWith('/en/blog/')) {
    return { action: 'redirect', location: `${prefix}${path}${search}` }
  }
  const scoped = TENANT_ROOTS.find((root) => path === root || path.startsWith(`${root}/`))
  if (scoped) return { action: 'redirect', location: `${prefix}${path}${search}` }
  if (GLOBAL_ROOTS.some((root) => path === root || path.startsWith(`${root}/`))) return { action: 'next' }
  return { action: 'notFound' }
}

/* ------------------------------ URL tenant ------------------------------ */

/** Origin kanonis tenant: domain kustom (bila sudah aktif) atau `PUBLIC_BASE_URL/<slug>`. */
export function tenantOrigin(tenant: { slug: string; customDomain?: string | null; customDomainVerifiedAt?: Date | null }): string {
  if (tenant.customDomain && tenant.customDomainVerifiedAt) return `https://${tenant.customDomain}`
  return `${config.publicBaseUrl}/${tenant.slug}`
}

/** URL absolut halaman tenant, mis. `tenantUrl(tenant, '/app')`. */
export function tenantUrl(
  tenant: { slug: string; customDomain?: string | null; customDomainVerifiedAt?: Date | null },
  path = '',
): string {
  const suffix = path && !path.startsWith('/') ? `/${path}` : path
  return `${tenantOrigin(tenant)}${suffix}`
}

/* ------------------------------ Cloudflare for SaaS ------------------------------ */

export function cloudflareConfigured(): boolean {
  return Boolean(config.customDomain.cloudflareApiToken && config.customDomain.cloudflareZoneId)
}

async function cfFetch(path: string, init: RequestInit = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.customDomain.cloudflareApiToken}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  })
  const body = (await res.json().catch(() => null)) as any
  if (!res.ok || body?.success === false) {
    const detail = body?.errors?.[0]?.message ?? `HTTP ${res.status}`
    throw new Error(`Cloudflare: ${detail}`)
  }
  return body?.result
}

function cfZonePath(suffix: string) {
  return `/zones/${config.customDomain.cloudflareZoneId}${suffix}`
}

export async function cfCreateCustomHostname(hostname: string): Promise<{ id: string; status: string; sslStatus: string }> {
  const result = await cfFetch(cfZonePath('/custom_hostnames'), {
    method: 'POST',
    body: JSON.stringify({ hostname, ssl: { method: 'http', type: 'dv' } }),
  })
  return { id: result.id, status: result.status ?? 'pending', sslStatus: result.ssl?.status ?? 'pending' }
}

export async function cfGetCustomHostname(id: string): Promise<{ id: string; status: string; sslStatus: string }> {
  const result = await cfFetch(cfZonePath(`/custom_hostnames/${encodeURIComponent(id)}`))
  return { id: result.id, status: result.status ?? 'pending', sslStatus: result.ssl?.status ?? 'pending' }
}

export async function cfDeleteCustomHostname(id: string): Promise<void> {
  try {
    await cfFetch(cfZonePath(`/custom_hostnames/${encodeURIComponent(id)}`), { method: 'DELETE' })
  } catch (error) {
    if (error instanceof Error && error.message.includes('404')) return
    throw error
  }
}

/* ------------------------------ tampilan & verifikasi ------------------------------ */

export interface DomainCheck {
  name: 'cloudflare' | 'txt' | 'cname'
  ok: boolean
  detail: string
}

export function customDomainView(
  tenant: Pick<Tenant, 'customDomain' | 'customDomainToken' | 'customDomainVerifiedAt' | 'customDomainCheckedAt' | 'customDomainCfId'>,
) {
  const status = !tenant.customDomain ? 'none' : tenant.customDomainVerifiedAt ? 'active' : 'pending'
  const cnameTarget = config.customDomain.cnameTarget || null
  return {
    customDomain: tenant.customDomain ?? null,
    status,
    verifiedAt: tenant.customDomainVerifiedAt ?? null,
    checkedAt: tenant.customDomainCheckedAt ?? null,
    token: tenant.customDomainToken ?? null,
    txtName: tenant.customDomain ? `_toeflynk-verify.${tenant.customDomain}` : null,
    txtValue: tenant.customDomainToken ? `toeflynk-verify=${tenant.customDomainToken}` : null,
    cnameTarget,
    cloudflare: cloudflareConfigured(),
    url: status === 'active' && tenant.customDomain ? `https://${tenant.customDomain}` : null,
  }
}

/**
 * Verifikasi domain kustom:
 * 1. Bila terdaftar di Cloudflare for SaaS (token + zone + cf id), cek status hostname & SSL.
 * 2. Bila tidak, cek record TXT `_toeflynk-verify.<domain>` = `toeflynk-verify=<token>`
 *    atau CNAME domain ke `CUSTOM_DOMAIN_CNAME_TARGET`.
 */
export async function verifyCustomDomain(
  tenant: Pick<Tenant, 'customDomain' | 'customDomainToken' | 'customDomainCfId'>,
): Promise<{ verified: boolean; checks: DomainCheck[]; detail: string }> {
  if (!tenant.customDomain) return { verified: false, checks: [], detail: 'Domain kustom belum diatur.' }
  const checks: DomainCheck[] = []

  if (tenant.customDomainCfId && cloudflareConfigured()) {
    try {
      const host = await cfGetCustomHostname(tenant.customDomainCfId)
      const active = host.status === 'active' && host.sslStatus === 'active'
      checks.push({
        name: 'cloudflare',
        ok: active,
        detail: `Hostname Cloudflare: ${host.status}, SSL: ${host.sslStatus}`,
      })
      return {
        verified: active,
        checks,
        detail: active
          ? 'Hostname aktif di Cloudflare for SaaS.'
          : `Hostname Cloudflare belum aktif (hostname: ${host.status}, SSL: ${host.sslStatus}).`,
      }
    } catch (error) {
      checks.push({
        name: 'cloudflare',
        ok: false,
        detail: error instanceof Error ? error.message : 'Gagal memeriksa Cloudflare for SaaS',
      })
    }
  }

  const token = tenant.customDomainToken ?? ''
  if (token) {
    const name = `_toeflynk-verify.${tenant.customDomain}`
    const expected = `toeflynk-verify=${token}`
    try {
      const records = await resolveTxt(name)
      const ok = records.some((parts) => parts.join('').trim() === expected)
      checks.push({ name: 'txt', ok, detail: ok ? `Record TXT ${name} cocok.` : `Record TXT ${name} belum berisi nilai yang diminta.` })
      if (ok) return { verified: true, checks, detail: 'Record TXT verifikasi ditemukan.' }
    } catch {
      checks.push({ name: 'txt', ok: false, detail: `Record TXT ${name} belum ditemukan.` })
    }
  }

  const target = config.customDomain.cnameTarget
  if (target) {
    try {
      const cnames = await resolveCname(tenant.customDomain)
      const ok = cnames.some((value) => value.toLowerCase().replace(/\.$/, '') === target)
      checks.push({
        name: 'cname',
        ok,
        detail: ok ? `CNAME ke ${target} cocok.` : `CNAME belum mengarah ke ${target}.`,
      })
      if (ok) return { verified: true, checks, detail: `CNAME ke ${target} ditemukan.` }
    } catch {
      checks.push({ name: 'cname', ok: false, detail: `CNAME ${tenant.customDomain} belum ditemukan.` })
    }
  }

  return { verified: false, checks, detail: 'Verifikasi belum berhasil. Periksa record DNS lalu coba lagi.' }
}
