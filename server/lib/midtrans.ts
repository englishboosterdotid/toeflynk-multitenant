import { createHash } from 'node:crypto'

/**
 * Aturan tanda tangan dan kunci idempotensi notifikasi Midtrans.
 *
 * Dipisah dari provider supaya bisa dites tanpa menyentuh database atau jaringan —
 * dua bug produksi sebelumnya (kunci dedupe yang salah dan notifikasi `pending`
 * yang membatalkan order) lahir justru di bagian ini.
 */

/**
 * SHA512(order_id + status_code + gross_amount + server_key).
 *
 * `gross_amount` harus dipakai persis seperti yang dikirim Midtrans (string,
 * termasuk desimal) — bukan hasil pembulatan kita.
 */
export function midtransSignature(input: {
  orderId: string
  statusCode: string
  grossAmount: string
  serverKey: string
}): string {
  return createHash('sha512')
    .update(`${input.orderId}${input.statusCode}${input.grossAmount}${input.serverKey}`)
    .digest('hex')
}

/**
 * Kunci idempotensi untuk satu notifikasi.
 *
 * `gross_amount` sengaja ikut: dulu kuncinya hanya `order_id:txn:status_code`,
 * sehingga notifikasi dengan nominal salah (yang kita tolak) menduduki kunci itu
 * dan notifikasi sah berikutnya — order dan status sama, nominal benar — dibuang
 * sebagai duplikat. Akibatnya pesanan yang benar-benar dibayar tidak pernah lunas.
 */
export function midtransEventId(body: {
  order_id?: unknown
  transaction_status?: unknown
  status_code?: unknown
  gross_amount?: unknown
}): string {
  return `${body.order_id}:${body.transaction_status}:${body.status_code}:${body.gross_amount}`
}
