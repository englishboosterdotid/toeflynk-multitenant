import { and, eq, lt } from 'drizzle-orm'
import { db } from '../db/client'
import { orders } from '../db/schema'
import { deactivateExpiredSubscriptions } from './tiers'

/**
 * Tutup pesanan yang lewat masa berlaku.
 *
 * `expiresAt` sudah lama diisi (24 jam) tapi tidak pernah ditegakkan, jadi
 * pesanan yang tak pernah dibayar menumpuk sebagai `pending` selamanya dan ikut
 * terhitung di laporan reseller. Midtrans sendiri sudah menolak pembayaran
 * setelah kedaluwarsa, jadi menandainya di sini tidak menghilangkan uang siapa pun.
 *
 * Hanya menyentuh baris yang masih `pending`: pesanan lunas tidak pernah
 * diturunkan statusnya oleh sapuan ini.
 */
export async function sweepExpiredOrders(now = new Date()): Promise<number> {
  const rows = await db
    .update(orders)
    .set({ status: 'expired' })
    .where(and(eq(orders.status, 'pending'), lt(orders.expiresAt, now)))
    .returning({ id: orders.id })

  return rows.length
}

/** Langganan yang lewat masa berlakunya otomatis turun ke Free saat dibaca. */
export async function sweepExpiredSubscriptions() {
  return deactivateExpiredSubscriptions()
}
