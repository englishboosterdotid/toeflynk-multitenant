import { and, eq, isNull, lt, or, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { promoCodes, promoRedemptions } from '../db/schema'
import { newId } from '../lib/ids'

type Promo = typeof promoCodes.$inferSelect
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Dipakai supaya route bisa membedakan gagal klaim dari error database. */
export class PromoClaimError extends Error {}

export type PromoCheck =
  | { ok: true; discountIdr: number; promo: Promo }
  | { ok: false; error: string; discountIdr: 0 }

export const normalizeCode = (code: string) => code.trim().toUpperCase()

/**
 * Potongan untuk satu harga paket. Persen memakai basis poin supaya tidak
 * kehilangan presisi: 1500 = 15%. Fixed dibatasi oleh harga paket.
 *
 * `null` berarti syarat minimal belanja belum terpenuhi.
 */
export function computeDiscount(
  type: Promo['type'],
  value: number,
  amountIdr: number,
  minPurchaseIdr = 0,
  maxDiscountIdr: number | null = null,
): number | null {
  if (amountIdr < minPurchaseIdr) return null
  const raw = type === 'percent' ? Math.round((amountIdr * value) / 10000) : value
  const capped = maxDiscountIdr == null ? raw : Math.min(raw, maxDiscountIdr)
  return Math.max(0, Math.min(amountIdr, capped))
}

/** Validasi murni — dipakai preview dan dipanggil lagi di dalam transaksi. */
export function validatePromo(promo: Promo, amountIdr: number, now = new Date()): PromoCheck {
  if (promo.status !== 'active') return { ok: false, error: 'Kode promo tidak aktif', discountIdr: 0 }
  if (promo.startsAt && promo.startsAt > now) return { ok: false, error: 'Kode promo belum berlaku', discountIdr: 0 }
  if (promo.expiresAt && promo.expiresAt <= now) return { ok: false, error: 'Kode promo sudah kedaluwarsa', discountIdr: 0 }
  if (promo.usageLimit != null && promo.usageCount >= promo.usageLimit) {
    return { ok: false, error: 'Kuota kode promo sudah habis', discountIdr: 0 }
  }

  const discountIdr = computeDiscount(
    promo.type,
    promo.value,
    amountIdr,
    promo.minPurchaseIdr,
    promo.maxDiscountIdr,
  )
  if (discountIdr == null) {
    return {
      ok: false,
      error: `Minimal pembelian ${promo.minPurchaseIdr.toLocaleString('id-ID')}`,
      discountIdr: 0,
    }
  }
  // Midtrans menolak charge Rp 0, dan order gratis butuh alur fulfill berbeda.
  if (discountIdr <= 0 || discountIdr >= amountIdr) {
    return { ok: false, error: 'Diskon tidak valid untuk paket ini', discountIdr: 0 }
  }
  return { ok: true, discountIdr, promo }
}

/** Preview untuk form checkout — belum memesan kuota. */
export async function previewPromo(
  tenantId: string,
  code: string,
  amountIdr: number,
): Promise<PromoCheck> {
  const normalized = normalizeCode(code)
  if (!/^[A-Z0-9-]{3,24}$/.test(normalized)) {
    return { ok: false, error: 'Format kode promo tidak valid', discountIdr: 0 }
  }
  const [promo] = await db
    .select()
    .from(promoCodes)
    .where(and(eq(promoCodes.tenantId, tenantId), eq(promoCodes.code, normalized)))
    .limit(1)
  if (!promo) return { ok: false, error: 'Kode promo tidak ditemukan', discountIdr: 0 }
  return validatePromo(promo, amountIdr)
}

/**
 * Ambil kuota dan catat pemakaian di dalam transaksi yang sama dengan insert
 * order. UPDATE bersyarat mencegah dua pembeli memakai kode terakhir bersamaan.
 */
export async function claimPromo(
  tx: Tx,
  input: {
    tenantId: string
    code: string
    amountIdr: number
    userId: string
    orderId: string
  },
): Promise<{ ok: true; discountIdr: number; code: string } | { ok: false; error: string }> {
  const code = normalizeCode(input.code)
  const [promo] = await tx
    .select()
    .from(promoCodes)
    .where(and(eq(promoCodes.tenantId, input.tenantId), eq(promoCodes.code, code)))
    .limit(1)
  if (!promo) return { ok: false, error: 'Kode promo tidak ditemukan' }

  const check = validatePromo(promo, input.amountIdr)
  if (!check.ok) return { ok: false, error: check.error }

  const [claimed] = await tx
    .update(promoCodes)
    .set({ usageCount: sql`${promoCodes.usageCount} + 1` })
    .where(
      and(
        eq(promoCodes.id, promo.id),
        eq(promoCodes.status, 'active'),
        or(isNull(promoCodes.usageLimit), lt(promoCodes.usageCount, promoCodes.usageLimit)),
      ),
    )
    .returning({ id: promoCodes.id })
  if (!claimed) return { ok: false, error: 'Kuota kode promo sudah habis' }

  await tx.insert(promoRedemptions).values({
    id: newId('prm'),
    tenantId: input.tenantId,
    promoId: promo.id,
    orderId: input.orderId,
    userId: input.userId,
    discountIdr: check.discountIdr,
  })
  return { ok: true, discountIdr: check.discountIdr, code }
}
