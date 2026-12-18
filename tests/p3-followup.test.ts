import { describe, expect, test } from 'bun:test'
import {
  consumeRecoveryCode,
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from '../server/lib/two-factor'
import { normalizePhone, orderReminderWhatsApp } from '../server/services/whatsapp'

describe('kode pemulihan 2FA', () => {
  test('8 kode unik format XXXX-XXXX dari alfabet tanpa karakter mirip', () => {
    const codes = generateRecoveryCodes()
    expect(codes).toHaveLength(8)
    expect(new Set(codes).size).toBe(8)
    for (const code of codes) expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/)
  })

  test('normalisasi dan hash tidak peka huruf besar/spasi/tanda hubung', () => {
    expect(normalizeRecoveryCode(' abcd-efgh ')).toBe('ABCDEFGH')
    expect(hashRecoveryCode('abcd-efgh')).toBe(hashRecoveryCode('ABCD EFGH'))
  })

  test('kode pemulihan hanya bisa dipakai sekali', () => {
    const codes = generateRecoveryCodes(2)
    const hashes = codes.map(hashRecoveryCode)
    const first = consumeRecoveryCode(hashes, codes[0])
    expect(first.ok).toBe(true)
    expect(first.remaining).toHaveLength(1)
    expect(first.remaining).not.toContain(hashRecoveryCode(codes[0]))
    // pemakaian ulang kode yang sama ditolak
    expect(consumeRecoveryCode(first.remaining, codes[0]).ok).toBe(false)
    // kode lain masih berlaku
    expect(consumeRecoveryCode(first.remaining, codes[1]).ok).toBe(true)
    expect(consumeRecoveryCode(null, codes[0]).ok).toBe(false)
  })
})

describe('nomor & pesan WhatsApp', () => {
  test('normalisasi nomor Indonesia ke format 62', () => {
    expect(normalizePhone('0812-3456-7890')).toBe('6281234567890')
    expect(normalizePhone('+62 812 3456 7890')).toBe('6281234567890')
    expect(normalizePhone('81234567890')).toBe('6281234567890')
    expect(normalizePhone('6281234567890')).toBe('6281234567890')
    expect(normalizePhone('')).toBeNull()
    expect(normalizePhone('12345')).toBeNull()
    expect(normalizePhone(null)).toBeNull()
  })

  test('pesan pengingat memuat invoice, total, dan tautan', () => {
    const text = orderReminderWhatsApp({
      name: 'Budi',
      brand: 'LPK Cerdas',
      packageName: 'TOEFL ITP',
      invoiceNo: 'INV-20261218-ABC123',
      amountLabel: 'Rp 75.000',
      expiresAt: '18 Desember 2026 pukul 17.00',
      url: 'https://contoh.id/lpkcerdas/status-pesanan?invoice=INV-20261218-ABC123',
    })
    expect(text).toContain('Budi')
    expect(text).toContain('INV-20261218-ABC123')
    expect(text).toContain('Rp 75.000')
    expect(text).toContain('https://contoh.id/lpkcerdas/status-pesanan')
  })
})
