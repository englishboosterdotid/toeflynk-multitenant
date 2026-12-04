import { describe, expect, test } from 'bun:test'
import { computeDiscount, normalizeCode, validatePromo } from '../server/services/promo'

const NOW = new Date('2026-12-04T12:00:00.000Z')

function promo(overrides: Record<string, any> = {}) {
  return {
    id: 'promo_test',
    tenantId: 'tenant_1',
    code: 'HEMAT15',
    type: 'percent',
    value: 1500,
    minPurchaseIdr: 0,
    maxDiscountIdr: null,
    usageLimit: null,
    usageCount: 0,
    startsAt: null,
    expiresAt: null,
    status: 'active',
    note: null,
    createdAt: NOW,
    ...overrides,
  } as any
}

describe('normalizeCode', () => {
  test('kapitalkan dan buang spasi', () => {
    expect(normalizeCode('  hemat15 ')).toBe('HEMAT15')
  })
})

describe('computeDiscount', () => {
  test('persen memakai basis poin', () => {
    expect(computeDiscount('percent', 1500, 100_000)).toBe(15_000)
    expect(computeDiscount('percent', 750, 200_000)).toBe(15_000)
  })

  test('potongan dibatasi maksimal dan harga paket', () => {
    expect(computeDiscount('percent', 5000, 1_000_000, 0, 25_000)).toBe(25_000)
    expect(computeDiscount('fixed', 200_000, 75_000)).toBe(75_000)
  })

  test('null bila belum mencapai minimal belanja', () => {
    expect(computeDiscount('percent', 1500, 50_000, 100_000)).toBeNull()
  })
})

describe('validatePromo', () => {
  test('kode aktif menghasilkan diskon', () => {
    const result = validatePromo(promo(), 100_000, NOW)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.discountIdr).toBe(15_000)
  })

  test('kode nonaktif, belum berlaku, dan kedaluwarsa ditolak', () => {
    expect(validatePromo(promo({ status: 'disabled' }), 100_000, NOW).ok).toBe(false)
    expect(
      validatePromo(promo({ startsAt: new Date('2026-12-05T00:00:00Z') }), 100_000, NOW).ok,
    ).toBe(false)
    expect(
      validatePromo(promo({ expiresAt: new Date('2026-12-03T00:00:00Z') }), 100_000, NOW).ok,
    ).toBe(false)
  })

  test('kuota habis ditolak', () => {
    const result = validatePromo(promo({ usageLimit: 10, usageCount: 10 }), 100_000, NOW)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('habis')
  })

  test('minimal belanja ditolak dengan pesan yang jelas', () => {
    const result = validatePromo(promo({ minPurchaseIdr: 200_000 }), 100_000, NOW)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('Minimal pembelian')
  })

  test('diskon 100% ditolak karena charge Rp 0 tidak valid', () => {
    const result = validatePromo(promo({ value: 10000 }), 100_000, NOW)
    expect(result.ok).toBe(false)
  })

  test('batas kuota tepat masih boleh dipakai sekali', () => {
    expect(validatePromo(promo({ usageLimit: 3, usageCount: 2 }), 100_000, NOW).ok).toBe(true)
  })
})
