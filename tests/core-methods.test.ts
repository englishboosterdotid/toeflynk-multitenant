import { describe, expect, test } from 'bun:test'
import { config } from '../server/config'
import { CORE_METHODS, coreChargeBody, isCoreMethod, midtransRequestHeaders } from '../server/services/payment'

const input = {
  orderId: 'ord_1',
  invoiceNo: 'INV-1',
  amountIdr: 75_000,
  customerName: 'Siswa',
  customerEmail: 'siswa@example.com',
  description: 'Paket TOEFL',
}

describe('isCoreMethod', () => {
  test('menerima semua metode yang terdaftar', () => {
    for (const method of Object.keys(CORE_METHODS)) expect(isCoreMethod(method)).toBe(true)
  })

  test('menolak snap dan nilai acak', () => {
    expect(isCoreMethod('snap')).toBe(false)
    expect(isCoreMethod('')).toBe(false)
    expect(isCoreMethod(42)).toBe(false)
  })
})

describe('coreChargeBody', () => {
  test('VA memakai payment_type bank_transfer dengan bank yang benar', () => {
    for (const [method, bank] of [
      ['bca_va', 'bca'],
      ['mandiri_va', 'mandiri'],
      ['bni_va', 'bni'],
      ['bri_va', 'bri'],
    ] as const) {
      const body = coreChargeBody(method, input) as any
      expect(body.payment_type).toBe('bank_transfer')
      expect(body.bank_transfer.bank).toBe(bank)
    }
  })

  test('permata VA memakai payment_type permata', () => {
    expect((coreChargeBody('permata_va', input) as any).payment_type).toBe('permata')
  })

  test('qris, gopay, shopeepay memakai payment_type masing-masing', () => {
    expect((coreChargeBody('qris', input) as any).payment_type).toBe('qris')
    expect((coreChargeBody('gopay', input) as any).payment_type).toBe('gopay')
    expect((coreChargeBody('shopeepay', input) as any).payment_type).toBe('shopeepay')
  })

  test('order_id yang dikirim ke Midtrans adalah invoice, bukan id internal', () => {
    const body = coreChargeBody('qris', input) as any
    expect(body.transaction_details.order_id).toBe('INV-1')
    expect(body.transaction_details.gross_amount).toBe(75_000)
  })

  test('semua metode punya label dan langkah instruksi', () => {
    for (const cfg of Object.values(CORE_METHODS)) {
      expect(cfg.label.length).toBeGreaterThan(0)
      expect(cfg.steps.length).toBeGreaterThan(0)
    }
  })
})

describe('midtransRequestHeaders', () => {
  test('memakai webhook Toeflynk per transaksi agar tidak tabrakan dengan app lain', () => {
    const original = config.publicBaseUrl
    try {
      config.publicBaseUrl = 'https://toeflynk.englishbooster.id'
      const headers = midtransRequestHeaders()
      expect(headers['X-Override-Notification']).toBe(
        'https://toeflynk.englishbooster.id/api/webhooks/midtrans',
      )
      expect(headers.Authorization?.startsWith('Basic ')).toBe(true)
    } finally {
      config.publicBaseUrl = original
    }
  })

  test('tidak mengirim localhost ke Midtrans', () => {
    const original = config.publicBaseUrl
    try {
      config.publicBaseUrl = 'http://localhost:3000'
      expect(midtransRequestHeaders()['X-Override-Notification']).toBeUndefined()
    } finally {
      config.publicBaseUrl = original
    }
  })
})
