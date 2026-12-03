import { describe, expect, test } from 'bun:test'
import { mailBackoffMs } from '../server/lib/mail-backoff'

describe('mailBackoffMs', () => {
  test('eksponensial: 2, 4, 8, 16 menit', () => {
    expect(mailBackoffMs(1)).toBe(2 * 60_000)
    expect(mailBackoffMs(2)).toBe(4 * 60_000)
    expect(mailBackoffMs(3)).toBe(8 * 60_000)
    expect(mailBackoffMs(4)).toBe(16 * 60_000)
  })

  test('dibatasi 32 menit supaya tidak menunggu berjam-jam', () => {
    expect(mailBackoffMs(5)).toBe(32 * 60_000)
    expect(mailBackoffMs(20)).toBe(32 * 60_000)
  })

  test('nilai nol/negatif tetap memakai jeda minimum', () => {
    expect(mailBackoffMs(0)).toBe(2 * 60_000)
    expect(mailBackoffMs(-3)).toBe(2 * 60_000)
  })
})
