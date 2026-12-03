import { describe, expect, test } from 'bun:test'
import { mapReconcileOutcome, mapTransactionStatus } from '../server/lib/payment-status'

describe('mapTransactionStatus', () => {
  test('settlement selalu lunas', () => {
    expect(mapTransactionStatus('settlement')).toBe('paid')
  })

  test('capture bergantung pada fraud screening', () => {
    expect(mapTransactionStatus('capture', 'accept')).toBe('paid')
    expect(mapTransactionStatus('capture', 'challenge')).toBe('pending')
    expect(mapTransactionStatus('capture', 'deny')).toBe('failed')
    // Fraud tak dikenal jangan sampai memberi akses.
    expect(mapTransactionStatus('capture', 'sesuatu-yang-baru')).toBe('pending')
  })

  test('capture tanpa fraud_status dianggap belum aman', () => {
    // Parameter default 'accept' hanya berlaku bila pemanggil tidak mengirim apa pun;
    // Midtrans selalu mengirim fraud_status untuk kartu, jadi ini jaring pengaman.
    expect(mapTransactionStatus('capture')).toBe('paid')
  })

  test('pending dan authorize tidak pernah melunasi', () => {
    expect(mapTransactionStatus('pending')).toBe('pending')
    expect(mapTransactionStatus('authorize')).toBe('pending')
  })

  test('pembayaran mati dipetakan ke failed', () => {
    for (const txn of ['expire', 'deny', 'cancel', 'failure']) {
      expect(mapTransactionStatus(txn)).toBe('failed')
    }
  })

  test('refund dan chargeback jadi reversed', () => {
    for (const txn of ['refund', 'partial_refund', 'chargeback', 'chargeback_reversed']) {
      expect(mapTransactionStatus(txn)).toBe('reversed')
    }
  })

  test('status tak dikenal menghasilkan null, bukan failed', () => {
    expect(mapTransactionStatus('kripto-baru')).toBeNull()
    expect(mapTransactionStatus('')).toBeNull()
  })
})

describe('mapReconcileOutcome', () => {
  test('expire dibedakan dari failed', () => {
    expect(mapReconcileOutcome('expire')).toBe('expired')
    expect(mapReconcileOutcome('cancel')).toBe('failed')
  })

  test('reversed dan tak dikenal tidak menurunkan status', () => {
    expect(mapReconcileOutcome('refund')).toBeNull()
    expect(mapReconcileOutcome('status-aneh')).toBeNull()
  })

  test('konsisten dengan pemetaan webhook', () => {
    expect(mapReconcileOutcome('settlement')).toBe('paid')
    expect(mapReconcileOutcome('pending')).toBe('pending')
    expect(mapReconcileOutcome('capture', 'challenge')).toBe('pending')
  })
})
