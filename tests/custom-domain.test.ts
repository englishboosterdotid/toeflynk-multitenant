import { describe, expect, test } from 'bun:test'
import {
  customDomainRoute,
  isPlatformHost,
  isReservedDomain,
  isValidDomain,
  normalizeDomainInput,
  normalizeHost,
  tenantOrigin,
  tenantUrl,
} from '../server/services/custom-domain'
import { config } from '../server/config'

describe('domain kustom: normalisasi & validasi', () => {
  test('normalizeHost membuang port, huruf besar, dan titik akhir', () => {
    expect(normalizeHost('Ujian.LPKCerdas.id:443')).toBe('ujian.lpkcerdas.id')
    expect(normalizeHost('ujian.lpkcerdas.id.')).toBe('ujian.lpkcerdas.id')
    expect(normalizeHost('[::1]:3000')).toBe('[::1]')
    expect(normalizeHost(undefined)).toBe('')
  })

  test('normalizeDomainInput menerima URL lengkap maupun hostname', () => {
    expect(normalizeDomainInput('https://Ujian.LPKCerdas.id/app?x=1')).toBe('ujian.lpkcerdas.id')
    expect(normalizeDomainInput('ujian.lpkcerdas.id:8443')).toBe('ujian.lpkcerdas.id')
    expect(normalizeDomainInput('  ujian.lpkcerdas.id. ')).toBe('ujian.lpkcerdas.id')
  })

  test('isValidDomain menolak format yang tidak wajar', () => {
    expect(isValidDomain('ujian.lpkcerdas.id')).toBe(true)
    expect(isValidDomain('latihan-1.contoh.co.id')).toBe(true)
    expect(isValidDomain('localhost')).toBe(false)
    expect(isValidDomain('https://ujian.lpkcerdas.id')).toBe(false)
    expect(isValidDomain('ujian lpkcerdas.id')).toBe(false)
    expect(isValidDomain('-ujian.lpkcerdas.id')).toBe(false)
    expect(isValidDomain('ujian.lpkcerdas.id/path')).toBe(false)
  })

  test('domain platform, localhost, dan TLD khusus tidak boleh dipakai tenant', () => {
    expect(isPlatformHost('localhost')).toBe(true)
    expect(isPlatformHost('127.0.0.1')).toBe(true)
    expect(isPlatformHost('ujian.lpkcerdas.id')).toBe(false)
    expect(isReservedDomain('localhost')).toBe(true)
    expect(isReservedDomain('foo.localhost')).toBe(true)
    expect(isReservedDomain('ujian.local')).toBe(true)
    expect(isReservedDomain('ujian.test')).toBe(true)
    expect(isReservedDomain('ujian.lpkcerdas.id')).toBe(false)
    const base = normalizeHost(new URL(config.publicBaseUrl).host)
    if (!base.startsWith('localhost') && !/^\d+\./.test(base)) {
      expect(isReservedDomain(base)).toBe(true)
      expect(isReservedDomain(`sub.${base}`)).toBe(true)
    }
  })
})

describe('domain kustom: aturan routing', () => {
  test('root & path tenant diarahkan ke prefix slug dengan query string utuh', () => {
    expect(customDomainRoute('/', '', 'lpkcerdas')).toEqual({ action: 'redirect', location: '/lpkcerdas' })
    expect(customDomainRoute('/', '?utm=ig', 'lpkcerdas')).toEqual({ action: 'redirect', location: '/lpkcerdas?utm=ig' })
    expect(customDomainRoute('/app/riwayat', '?page=2', 'lpkcerdas')).toEqual({
      action: 'redirect',
      location: '/lpkcerdas/app/riwayat?page=2',
    })
    expect(customDomainRoute('/admin', '', 'lpkcerdas')).toEqual({ action: 'redirect', location: '/lpkcerdas/admin' })
    expect(customDomainRoute('/masuk', '', 'lpkcerdas')).toEqual({ action: 'redirect', location: '/lpkcerdas/masuk' })
  })

  test('prefix slug sendiri, API, aset, dan halaman global dilayani apa adanya', () => {
    expect(customDomainRoute('/lpkcerdas', '', 'lpkcerdas')).toEqual({ action: 'next' })
    expect(customDomainRoute('/lpkcerdas/app', '', 'lpkcerdas')).toEqual({ action: 'next' })
    expect(customDomainRoute('/lpkcerdas/sitemap.xml', '', 'lpkcerdas')).toEqual({ action: 'next' })
    expect(customDomainRoute('/api/t/lpkcerdas/student/me', '', 'lpkcerdas')).toEqual({ action: 'next' })
    expect(customDomainRoute('/assets/index-abc.js', '', 'lpkcerdas')).toEqual({ action: 'next' })
    expect(customDomainRoute('/sw.js', '', 'lpkcerdas')).toEqual({ action: 'next' })
    expect(customDomainRoute('/uploads/a.png', '', 'lpkcerdas')).toEqual({ action: 'next' })
    expect(customDomainRoute('/login', '', 'lpkcerdas')).toEqual({ action: 'next' })
    expect(customDomainRoute('/legal/terms', '', 'lpkcerdas')).toEqual({ action: 'next' })
    expect(customDomainRoute('/reset', '?token=x', 'lpkcerdas')).toEqual({ action: 'next' })
  })

  test('path milik tenant lain atau tidak dikenal ditolak 404', () => {
    expect(customDomainRoute('/tenantlain', '', 'lpkcerdas')).toEqual({ action: 'notFound' })
    expect(customDomainRoute('/tenantlain/app', '', 'lpkcerdas')).toEqual({ action: 'notFound' })
    expect(customDomainRoute('/tenantlain/sitemap.xml', '', 'lpkcerdas')).toEqual({ action: 'notFound' })
    expect(customDomainRoute('/halaman-acak', '', 'lpkcerdas')).toEqual({ action: 'notFound' })
  })
})

describe('domain kustom: URL tenant', () => {
  test('memakai domain kustom hanya bila sudah terverifikasi', () => {
    const plain = { slug: 'lpkcerdas', customDomain: null, customDomainVerifiedAt: null }
    expect(tenantOrigin(plain)).toBe(`${config.publicBaseUrl}/lpkcerdas`)
    expect(tenantUrl(plain, '/app')).toBe(`${config.publicBaseUrl}/lpkcerdas/app`)
    expect(tenantUrl(plain, 'status-pesanan')).toBe(`${config.publicBaseUrl}/lpkcerdas/status-pesanan`)

    const pending = { slug: 'lpkcerdas', customDomain: 'ujian.lpkcerdas.id', customDomainVerifiedAt: null }
    expect(tenantOrigin(pending)).toBe(`${config.publicBaseUrl}/lpkcerdas`)

    const active = { slug: 'lpkcerdas', customDomain: 'ujian.lpkcerdas.id', customDomainVerifiedAt: new Date() }
    expect(tenantOrigin(active)).toBe('https://ujian.lpkcerdas.id')
    expect(tenantUrl(active, '/app')).toBe('https://ujian.lpkcerdas.id/app')
    expect(tenantUrl(active)).toBe('https://ujian.lpkcerdas.id')
  })
})
