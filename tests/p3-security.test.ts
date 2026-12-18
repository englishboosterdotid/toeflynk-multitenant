import { describe, expect, test } from 'bun:test'
import { randomBytes } from 'node:crypto'
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  hotp,
  signTwoFactorChallenge,
  totpCode,
  totpUri,
  verifyTotp,
  verifyTwoFactorChallenge,
} from '../server/lib/two-factor'
import { announcementMail } from '../server/services/mail'

const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' // base32("12345678901234567890")

describe('TOTP (RFC 6238)', () => {
  test('base32 encode/decode roundtrip', () => {
    const raw = Buffer.from('12345678901234567890')
    expect(base32Encode(raw)).toBe(RFC_SECRET)
    expect(base32Decode(RFC_SECRET).toString()).toBe('12345678901234567890')
    const random = randomBytes(20)
    expect(base32Decode(base32Encode(random)).equals(random)).toBe(true)
  })

  test('vektor uji RFC 6238 (SHA1, 8 digit)', () => {
    expect(hotp(RFC_SECRET, 1, 8)).toBe('94287082')
    expect(totpCode(RFC_SECRET, 59_000, 30, 8)).toBe('94287082')
    expect(totpCode(RFC_SECRET, 1_111_111_109_000, 30, 8)).toBe('07081804')
    expect(totpCode(RFC_SECRET, 1_234_567_890_000, 30, 8)).toBe('89005924')
  })

  test('verifyTotp menerima kode sekarang & tetangga, menolak yang salah', () => {
    const now = 1_700_000_000_000
    const code = totpCode(RFC_SECRET, now)
    expect(code).toMatch(/^\d{6}$/)
    expect(verifyTotp(RFC_SECRET, code, { time: now })).toBe(true)
    expect(verifyTotp(RFC_SECRET, ` ${code.slice(0, 3)} ${code.slice(3)} `, { time: now })).toBe(true)
    // kode dari step sebelumnya masih diterima (window 1)
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 30_000), { time: now })).toBe(true)
    // kode 2 step lalu ditolak
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 90_000), { time: now })).toBe(false)
    expect(verifyTotp(RFC_SECRET, '000000', { time: now })).toBe(false)
    expect(verifyTotp(RFC_SECRET, 'abcdef', { time: now })).toBe(false)
  })

  test('secret acak 20 byte & URI otpauth', () => {
    const secret = generateTotpSecret()
    expect(secret).toHaveLength(32)
    expect(base32Decode(secret)).toHaveLength(20)
    const uri = totpUri({ secret, email: 'owner@lpkcerdas.id' })
    expect(uri.startsWith('otpauth://totp/Toeflynk:owner%40lpkcerdas.id?')).toBe(true)
    expect(uri).toContain(`secret=${secret}`)
    expect(uri).toContain('issuer=Toeflynk')
  })
})

describe('token tantangan login 2FA', () => {
  const secret = 'test-session-secret'

  test('token valid mengembalikan userId', () => {
    const token = signTwoFactorChallenge('usr_1', secret)
    const result = verifyTwoFactorChallenge(token, secret)
    expect(result).toEqual({ ok: true, userId: 'usr_1' })
  })

  test('token kedaluwarsa, diubah, atau secret salah ditolak', () => {
    const token = signTwoFactorChallenge('usr_1', secret, 1_000_000, 60_000)
    expect(verifyTwoFactorChallenge(token, secret, 1_030_000)).toEqual({ ok: true, userId: 'usr_1' })
    expect(verifyTwoFactorChallenge(token, secret, 1_100_000).ok).toBe(false)
    expect(verifyTwoFactorChallenge(`${token}x`, secret).ok).toBe(false)
    expect(verifyTwoFactorChallenge(token, 'secret-lain').ok).toBe(false)
    expect(verifyTwoFactorChallenge('bukan-token', secret).ok).toBe(false)
  })
})

describe('email pengumuman', () => {
  test('judul & isi di-escape, memuat tautan dasbor', () => {
    const mail = announcementMail({
      to: 'siswa@example.com',
      name: 'Ayu <b>',
      brand: 'LPK Cerdas',
      title: 'Jadwal <Tryout>',
      body: 'Baris 1\nBaris 2 & <script>',
      url: 'https://contoh.id/lpkcerdas/app',
    })
    expect(mail.subject).toBe('Jadwal <Tryout> — LPK Cerdas')
    expect(mail.html).toContain('Ayu &lt;b&gt;')
    expect(mail.html).toContain('&lt;script&gt;')
    expect(mail.html).toContain('Baris 1<br />Baris 2')
    expect(mail.text).toContain('https://contoh.id/lpkcerdas/app')
  })
})
