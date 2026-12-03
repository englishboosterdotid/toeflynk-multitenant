import { beforeEach, describe, expect, test } from 'bun:test'
import { config } from '../server/config'
import { LIMITS, clientIp, hit, reset } from '../server/services/rate-limit'

// Tiap tes memakai scope sendiri supaya store global tidak bocor antar tes.
let scope = ''
let counter = 0
beforeEach(() => {
  scope = `test:${++counter}`
})

describe('hit', () => {
  test('mengizinkan sampai batas, lalu menolak', () => {
    const limit = LIMITS.AUTH
    for (let i = 0; i < limit; i++) {
      expect(hit(scope, 'user-1', 'AUTH').ok).toBe(true)
    }
    const blocked = hit(scope, 'user-1', 'AUTH')
    expect(blocked.ok).toBe(false)
    expect(blocked.remaining).toBe(0)
    expect(blocked.retryAfter).toBeGreaterThan(0)
  })

  test('remaining menurun tiap panggilan', () => {
    const first = hit(scope, 'user-2', 'STRICT')
    const second = hit(scope, 'user-2', 'STRICT')
    expect(second.remaining).toBe(first.remaining - 1)
  })

  test('identitas berbeda punya anggaran terpisah', () => {
    for (let i = 0; i < LIMITS.AUTH; i++) hit(scope, 'a', 'AUTH')
    expect(hit(scope, 'a', 'AUTH').ok).toBe(false)
    expect(hit(scope, 'b', 'AUTH').ok).toBe(true)
  })

  test('scope berbeda tidak berbagi anggaran', () => {
    for (let i = 0; i < LIMITS.AUTH; i++) hit('scope-satu', 'x', 'AUTH')
    expect(hit('scope-dua', 'x', 'AUTH').ok).toBe(true)
  })

  test('reset mengembalikan anggaran penuh', () => {
    for (let i = 0; i < LIMITS.AUTH; i++) hit(scope, 'user-3', 'AUTH')
    expect(hit(scope, 'user-3', 'AUTH').ok).toBe(false)
    reset(scope, 'user-3')
    expect(hit(scope, 'user-3', 'AUTH').ok).toBe(true)
  })

  test('limit mengikuti jenis anggaran', () => {
    expect(hit(scope, 'k', 'AUTH').limit).toBe(LIMITS.AUTH)
    expect(hit(scope, 'k2', 'PAYMENT').limit).toBe(LIMITS.PAYMENT)
    // Anggaran pembayaran harus lebih longgar dari login, kalau tidak pembeli
    // sah akan tertahan saat mencoba beberapa metode.
    expect(LIMITS.PAYMENT).toBeGreaterThan(LIMITS.AUTH)
  })
})

describe('clientIp', () => {
  test('memakai remote address bila tidak ada header proxy', () => {
    expect(clientIp(new Headers(), '10.0.0.1')).toBe('10.0.0.1')
  })

  test('jatuh ke "local" tanpa alamat apa pun', () => {
    expect(clientIp(new Headers())).toBe('local')
  })

  test('prefix IPv6-mapped dibuang', () => {
    expect(clientIp(new Headers(), '::ffff:127.0.0.1')).toBe('127.0.0.1')
  })

  test('header proxy hanya dipercaya saat TRUST_PROXY aktif', () => {
    // Perilaku ini bergantung konfigurasi, jadi tes mengikuti nilai yang berlaku:
    // dengan proxy dipercaya, X-Forwarded-For menang; tanpa itu, alamat soket
    // yang dipakai sehingga XFF palsu tidak bisa memutar anggaran.
    const headers = new Headers({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' })
    if (config.trustProxy) {
      expect(clientIp(headers, '10.0.0.1')).toBe('1.2.3.4')
    } else {
      expect(clientIp(headers, '10.0.0.1')).toBe('10.0.0.1')
    }
  })
})
