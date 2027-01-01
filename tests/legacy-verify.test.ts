import { describe, expect, test } from 'bun:test'
import { legacyVerifyHref, renderLegacyVerifyHtml } from '../server/services/legacy-verify'
import { customDomainRoute } from '../server/services/custom-domain'

describe('tautan verifikasi lama /verify/:id', () => {
  test('diarahkan ke halaman sertifikat baru bila punya verifyCode', () => {
    expect(legacyVerifyHref({ verifyCode: 'abc123' })).toBe('/v/abc123')
    expect(legacyVerifyHref({ verifyCode: '  abc123 ' })).toBe('/v/abc123')
    expect(legacyVerifyHref({ verifyCode: null })).toBeNull()
    expect(legacyVerifyHref({ verifyCode: '   ' })).toBeNull()
    expect(legacyVerifyHref(null)).toBeNull()
    expect(legacyVerifyHref(undefined)).toBeNull()
  })

  test('verifyCode di-encode agar aman dipakai di URL', () => {
    expect(legacyVerifyHref({ verifyCode: 'a/b?c' })).toBe('/v/a%2Fb%3Fc')
  })

  test('halaman arsip menampilkan data hasil dan meng-escape masukan', () => {
    const html = renderLegacyVerifyHtml({
      found: true,
      link: {
        oldResultId: 'res_1',
        verifyCode: null,
        holderName: '<script>alert(1)</script>',
        examTitle: 'TOEFL ITP "Simulasi" & Latihan',
        totalScore: 517,
        takenAt: new Date('2026-11-20T08:00:00Z'),
      },
      tenantName: 'English Booster',
      primary: '#123456',
    })
    expect(html).toContain('HASIL UJIAN TERVERIFIKASI')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('TOEFL ITP &quot;Simulasi&quot; &amp; Latihan')
    expect(html).toContain('>517<')
    expect(html).toContain('English Booster')
    expect(html).toContain('noindex')
  })

  test('hasil tanpa skor tidak menampilkan baris skor', () => {
    const html = renderLegacyVerifyHtml({
      found: true,
      link: {
        oldResultId: 'res_2',
        verifyCode: null,
        holderName: 'Budi',
        examTitle: 'Simulasi',
        totalScore: null,
        takenAt: null,
      },
      tenantName: 'Toeflynk',
    })
    expect(html).toContain('Budi')
    expect(html).not.toContain('<dt>Skor</dt>')
    expect(html).toContain('<dt>Tanggal ujian</dt><dd>-</dd>')
  })

  test('kode tidak dikenal menampilkan halaman tidak ditemukan', () => {
    const html = renderLegacyVerifyHtml({ found: false, code: '<b>x</b>' })
    expect(html).toContain('HASIL TIDAK DITEMUKAN')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).not.toContain('<b>x</b>')
  })

  test('domain kustom melayani /verify/:id tanpa mengalihkan ke slug', () => {
    expect(customDomainRoute('/verify/abc', '', 'englishbooster')).toEqual({ action: 'next' })
    expect(customDomainRoute('/v/abc', '', 'englishbooster')).toEqual({ action: 'next' })
  })
})
