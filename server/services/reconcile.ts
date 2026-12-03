import { and, eq } from 'drizzle-orm'
import { config } from '../config'
import { db } from '../db/client'
import { orders } from '../db/schema'
import { midtransSignature } from '../lib/midtrans'
import { mapReconcileOutcome, type ReconcileOutcome } from '../lib/payment-status'
import { fulfillOrder } from './payment'

export type { ReconcileOutcome }

export interface ReconcileResult {
  outcome: ReconcileOutcome
  detail?: string
}

const appBase = () =>
  config.midtrans.isProduction ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com'
const apiBase = () =>
  config.midtrans.isProduction ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com'

const authHeader = () => ({
  Accept: 'application/json',
  Authorization: `Basic ${Buffer.from(`${config.midtrans.serverKey}:`).toString('base64')}`,
})

/** Terapkan hasil pengecekan. Hanya naikkan status, jangan pernah cabut akses. */
async function applyOutcome(orderId: string, outcome: ReconcileOutcome): Promise<ReconcileResult> {
  if (outcome === 'paid') {
    const result = await fulfillOrder(orderId)
    return result.ok ? { outcome: 'paid' } : { outcome: 'unknown', detail: result.reason }
  }
  if (outcome === 'pending') return { outcome: 'pending' }
  if (outcome === 'expired' || outcome === 'failed') {
    // Hanya turunkan kalau masih pending. Order yang sudah lunas tidak disentuh.
    await db
      .update(orders)
      .set({ status: outcome })
      .where(and(eq(orders.id, orderId), eq(orders.status, 'pending')))
    return { outcome }
  }
  return { outcome: 'unknown' }
}

/**
 * Cek status ke Midtrans sebagai jaring pengaman bila webhook tidak sampai.
 *
 * Dua pintu yang dipakai, sesuai cara transaksi dibuat:
 *  - Core API (VA/QRIS/e-wallet): `GET api.<host>/v2/{order_id}/status` — lengkap,
 *    bertanda tangan, dan jadi jalur utama rekonsiliasi untuk metode ini.
 *  - Snap: transaksi Snap tidak terlihat oleh Core API (404 "Transaction doesn't
 *    exist", sudah diuji di kedua host), jadi memakai endpoint Snap sendiri.
 *    Untuk yang belum dibayar ia menjawab HTTP 201 + `error_messages:
 *    ["Payment has not been made"]` — itu pending, bukan kegagalan.
 */
export async function reconcileOrder(orderId: string): Promise<ReconcileResult> {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1)
  if (!order) return { outcome: 'unknown', detail: 'order_not_found' }

  if (order.status === 'paid' || order.status === 'fulfilled') return { outcome: 'paid', detail: 'already' }
  if (order.provider !== 'midtrans' || !order.providerRef) {
    return { outcome: 'unknown', detail: 'not_reconcilable' }
  }

  /* --- 1. Core API --- */
  try {
    const res = await fetch(`${apiBase()}/v2/${encodeURIComponent(order.invoiceNo)}/status`, {
      headers: authHeader(),
      signal: AbortSignal.timeout(8000),
    })
    if (res.ok) {
      const data: any = await res.json().catch(() => ({}))
      const signature = midtransSignature({
        orderId: String(data.order_id ?? ''),
        statusCode: String(data.status_code ?? ''),
        grossAmount: String(data.gross_amount ?? ''),
        serverKey: config.midtrans.serverKey,
      })
      if (signature !== data.signature_key) {
        return { outcome: 'unknown', detail: 'signature_mismatch' }
      }
      if (Number(data.gross_amount) !== order.amountIdr) {
        return { outcome: 'unknown', detail: 'amount_mismatch' }
      }
      const outcome = mapReconcileOutcome(String(data.transaction_status ?? ''), String(data.fraud_status ?? 'accept'))
      if (outcome) return applyOutcome(order.id, outcome)
    }
  } catch {
    // Jaringan / timeout — lanjut ke Snap, jangan langsung menyerah.
  }

  /* --- 2. Snap --- */
  try {
    const res = await fetch(`${appBase()}/snap/v1/transactions/${order.providerRef}/status`, {
      headers: authHeader(),
      signal: AbortSignal.timeout(8000),
    })
    const data: any = await res.json().catch(() => ({}))
    const outcome = mapReconcileOutcome(
      String(data?.transaction_status ?? ''),
      String(data?.fraud_status ?? 'accept'),
    )
    if (outcome) return applyOutcome(order.id, outcome)

    const messages = Array.isArray(data?.error_messages) ? data.error_messages.join('; ') : ''
    if (/not been made|no payment/i.test(messages)) return { outcome: 'pending', detail: 'unpaid' }
    return { outcome: 'unknown', detail: messages || 'unrecognised_response' }
  } catch (error) {
    return { outcome: 'unknown', detail: error instanceof Error ? error.message : 'network_error' }
  }
}
