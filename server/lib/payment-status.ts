/**
 * Satu-satunya tempat status transaksi Midtrans diterjemahkan.
 *
 * Sebelumnya aturan ini hidup di dua tempat — `parseWebhook` dan rekonsiliasi —
 * dan keduanya bisa menyimpang tanpa ketahuan. Karena status inilah yang
 * menentukan apakah seseorang mendapat akses, ia harus punya satu definisi.
 */
export type NormalizedPaymentStatus = 'paid' | 'pending' | 'failed' | 'reversed'

/**
 * `null` berarti status tidak dikenali. Pemanggil yang memutuskan cara
 * menanganinya: webhook memperlakukan sebagai gagal, rekonsiliasi justru
 * membiarkan pesanan apa adanya supaya status aneh tidak membatalkan order.
 */
export function mapTransactionStatus(txn: string, fraud = 'accept'): NormalizedPaymentStatus | null {
  if (!txn) return null
  if (txn === 'settlement') return 'paid'
  if (txn === 'capture') {
    if (fraud === 'accept') return 'paid'
    if (fraud === 'deny') return 'failed'
    // `challenge` (dan nilai tak dikenal) tetap pending — masih bisa berubah.
    return 'pending'
  }
  if (txn === 'pending' || txn === 'authorize') return 'pending'
  if (txn === 'expire' || txn === 'deny' || txn === 'cancel' || txn === 'failure') return 'failed'
  if (['refund', 'partial_refund', 'chargeback', 'chargeback_reversed'].includes(txn)) return 'reversed'
  return null
}

export type ReconcileOutcome = 'paid' | 'pending' | 'expired' | 'failed' | 'unknown'

/**
 * Versi rekonsiliasi dari pemetaan di atas: `expire` dibedakan dari `failed`,
 * dan status tak dikenal menghasilkan `null` supaya pesanan tidak ikut
 * dibatalkan hanya karena Midtrans mengirim istilah baru.
 */
export function mapReconcileOutcome(txn: string, fraud = 'accept'): Exclude<ReconcileOutcome, 'unknown'> | null {
  if (txn === 'expire') return 'expired'
  const base = mapTransactionStatus(txn, fraud)
  if (!base || base === 'reversed') return null
  return base
}
