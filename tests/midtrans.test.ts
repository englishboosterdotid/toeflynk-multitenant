import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { midtransEventId, midtransSignature } from '../server/lib/midtrans'

describe('midtransSignature', () => {
  test('cocok dengan SHA512 manual', () => {
    const input = { orderId: 'INV-1', statusCode: '200', grossAmount: '75000.00', serverKey: 'SB-Mid-server-rahasia' }
    const expected = createHash('sha512')
      .update('INV-120075000.00SB-Mid-server-rahasia')
      .digest('hex')
    expect(midtransSignature(input)).toBe(expected)
  })

  test('urutan field tidak boleh tertukar', () => {
    const a = midtransSignature({ orderId: 'A', statusCode: '200', grossAmount: '1000', serverKey: 'k' })
    const b = midtransSignature({ orderId: '200', statusCode: 'A', grossAmount: '1000', serverKey: 'k' })
    expect(a).not.toBe(b)
  })

  test('server key berbeda menghasilkan tanda tangan berbeda', () => {
    const base = { orderId: 'INV-1', statusCode: '200', grossAmount: '75000' }
    expect(midtransSignature({ ...base, serverKey: 'k1' })).not.toBe(midtransSignature({ ...base, serverKey: 'k2' }))
  })

  test('gross_amount dipakai apa adanya, termasuk desimal', () => {
    // Kalau kita membulatkan nominal sebelum hashing, tanda tangan tidak akan cocok
    // dan notifikasi sah akan ditolak.
    const desimal = midtransSignature({ orderId: 'X', statusCode: '200', grossAmount: '75000.00', serverKey: 'k' })
    const bulat = midtransSignature({ orderId: 'X', statusCode: '200', grossAmount: '75000', serverKey: 'k' })
    expect(desimal).not.toBe(bulat)
  })

  test('panjang digest 128 karakter hex', () => {
    const sig = midtransSignature({ orderId: 'X', statusCode: '200', grossAmount: '1', serverKey: 'k' })
    expect(sig).toMatch(/^[0-9a-f]{128}$/)
  })
})

describe('midtransEventId', () => {
  const base = {
    order_id: 'INV-20261203-ABC123',
    transaction_status: 'settlement',
    status_code: '200',
    gross_amount: '75000.00',
  }

  test('notifikasi identik menghasilkan kunci sama (dedupe bekerja)', () => {
    expect(midtransEventId({ ...base })).toBe(midtransEventId({ ...base }))
  })

  test('nominal berbeda menghasilkan kunci berbeda', () => {
    // Ini inti perbaikan bug: notifikasi bernominal salah tidak boleh menduduki
    // kunci yang sama dengan notifikasi sah, kalau tidak notifikasi sah akan
    // dibuang sebagai duplikat dan pesanan tak pernah lunas.
    expect(midtransEventId({ ...base, gross_amount: '1.00' })).not.toBe(midtransEventId(base))
  })

  test('status dan status_code ikut membedakan', () => {
    expect(midtransEventId({ ...base, transaction_status: 'pending' })).not.toBe(midtransEventId(base))
    expect(midtransEventId({ ...base, status_code: '201' })).not.toBe(midtransEventId(base))
  })

  test('field yang hilang menjadi string "undefined", bukan error', () => {
    expect(midtransEventId({})).toBe('undefined:undefined:undefined:undefined')
  })
})
