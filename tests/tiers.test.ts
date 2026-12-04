import { describe, expect, test } from 'bun:test'
import { affiliateCommission } from '../server/services/affiliate'
import { TIER_LIMITS, TIER_LABEL, tierRank } from '../server/services/tiers'

describe('tier', () => {
  test('urutan tier dan label', () => {
    expect(tierRank('free')).toBe(0)
    expect(tierRank('business')).toBe(3)
    expect(TIER_LABEL.starter).toBe('Starter')
  })

  test('batas paket bertingkat', () => {
    expect(TIER_LIMITS.free.packages).toBe(1)
    expect(TIER_LIMITS.starter.packages).toBe(5)
    expect(Number.isFinite(TIER_LIMITS.pro.packages)).toBe(false)
  })

  test('fitur promo dan afiliasi ternegasi sesuai tier', () => {
    expect(TIER_LIMITS.free.promo).toBe(false)
    expect(TIER_LIMITS.starter.promo).toBe(true)
    expect(TIER_LIMITS.starter.affiliate).toBe(false)
    expect(TIER_LIMITS.pro.affiliate).toBe(true)
  })
})

describe('komisi afiliasi', () => {
  test('dihitung dari net reseller', () => {
    expect(affiliateCommission(60_562, 1000)).toBe(6_056)
  })

  test('nol untuk komisi 0', () => {
    expect(affiliateCommission(60_562, 0)).toBe(0)
  })
})
