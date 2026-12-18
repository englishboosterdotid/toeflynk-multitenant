/**
 * Voucher akses: kode yang ditukar siswa menjadi entitlement tanpa payment
 * gateway. Satu kode bisa dipakai beberapa kali (`maxUses`) dan satu siswa
 * hanya boleh menukar kode yang sama satu kali.
 */
import { and, desc, eq, like, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { accessVouchers, packages, voucherRedemptions } from '../db/schema'
import { newCode, newId } from '../lib/ids'
import { grantEntitlement, type GrantablePackage } from './student-access'

export const VOUCHER_PREFIX_MAX = 10
export const VOUCHER_BATCH_MAX = 100

/** Kode selalu dibandingkan dalam bentuk kapital tanpa spasi. */
export function normalizeVoucherCode(code: string) {
  return code.trim().toUpperCase().replace(/\s+/g, '')
}

/** Prefix huruf/angka saja; default AKSES bila kosong. */
export function sanitizeVoucherPrefix(prefix?: string | null) {
  const clean = (prefix ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, VOUCHER_PREFIX_MAX)
  return clean || 'AKSES'
}

/** Kode 6 karakter dari alfabet tanpa karakter mirip (0/O, 1/I). */
export function voucherSuffix() {
  return newCode().slice(0, 6)
}

export function voucherCode(prefix?: string | null, suffix: string = voucherSuffix()) {
  return `${sanitizeVoucherPrefix(prefix)}-${suffix.toUpperCase()}`
}

export interface VoucherInput {
  tenantId: string
  pkg: GrantablePackage
  count: number
  prefix?: string | null
  maxUses?: number | null
  durationDays?: number | null
  attemptLimit?: number | null
  expiresAt?: Date | null
  note?: string | null
  actorId?: string | null
}

export async function createVoucherBatch(params: VoucherInput) {
  const count = Math.min(VOUCHER_BATCH_MAX, Math.max(1, Math.floor(params.count)))
  const prefix = sanitizeVoucherPrefix(params.prefix)
  const batchId = newId('vbt')

  const existing = await db
    .select({ code: accessVouchers.code })
    .from(accessVouchers)
    .where(and(eq(accessVouchers.tenantId, params.tenantId), like(accessVouchers.code, `${prefix}-%`)))
  const taken = new Set(existing.map((row) => row.code))

  const vouchers = []
  let guard = 0
  while (vouchers.length < count && guard < count * 30) {
    guard++
    const code = voucherCode(prefix)
    if (taken.has(code)) continue
    const [row] = await db
      .insert(accessVouchers)
      .values({
        id: newId('vch'),
        tenantId: params.tenantId,
        packageId: params.pkg.id,
        code,
        batchId,
        durationDays: params.durationDays && params.durationDays > 0 ? params.durationDays : null,
        attemptLimit: params.attemptLimit && params.attemptLimit > 0 ? params.attemptLimit : null,
        maxUses: params.maxUses && params.maxUses > 0 ? params.maxUses : 1,
        expiresAt: params.expiresAt ?? null,
        note: params.note?.trim() || null,
        createdBy: params.actorId ?? null,
      })
      .onConflictDoNothing({ target: [accessVouchers.tenantId, accessVouchers.code] })
      .returning()
    if (row) {
      taken.add(code)
      vouchers.push(row)
    }
  }

  return { batchId, vouchers }
}

export async function listVouchers(
  tenantId: string,
  opts: { page?: number; limit?: number; q?: string } = {},
) {
  const page = Math.max(1, opts?.page ?? 1)
  const limit = Math.min(5000, Math.max(1, opts?.limit ?? 50))
  const q = opts?.q?.trim().toLowerCase() || undefined
  const filters = [eq(accessVouchers.tenantId, tenantId)]
  if (q) filters.push(sql`(lower(${accessVouchers.code}) like ${`%${q}%`} or lower(${packages.name}) like ${`%${q}%`})`)
  const where = and(...filters)

  const [countRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(accessVouchers)
    .innerJoin(packages, eq(packages.id, accessVouchers.packageId))
    .where(where)

  const rows = await db
    .select({ voucher: accessVouchers, packageName: packages.name })
    .from(accessVouchers)
    .innerJoin(packages, eq(packages.id, accessVouchers.packageId))
    .where(where)
    .orderBy(desc(accessVouchers.createdAt))
    .limit(limit)
    .offset((page - 1) * limit)

  const redemptionRows = await db
    .select({ voucherId: voucherRedemptions.voucherId, n: sql<number>`count(*)::int` })
    .from(voucherRedemptions)
    .where(eq(voucherRedemptions.tenantId, tenantId))
    .groupBy(voucherRedemptions.voucherId)
  const redemptionMap = new Map(redemptionRows.map((row) => [row.voucherId, row.n]))

  return {
    vouchers: rows.map(({ voucher, packageName }) => ({
      ...voucher,
      packageName,
      redemptionCount: redemptionMap.get(voucher.id) ?? 0,
    })),
    total: countRow?.n ?? 0,
    page,
    limit,
  }
}

export type RedeemResult =
  | { ok: true; entitlement: any; packageName: string }
  | { ok: false; error: string }

export async function redeemVoucher(params: {
  tenantId: string
  userId: string
  code: string
  now?: Date
}): Promise<RedeemResult> {
  const now = params.now ?? new Date()
  const code = normalizeVoucherCode(params.code)

  return db.transaction(async (tx) => {
    const [voucher] = await tx
      .select()
      .from(accessVouchers)
      .where(and(eq(accessVouchers.tenantId, params.tenantId), eq(accessVouchers.code, code)))
      .limit(1)
    if (!voucher) return { ok: false, error: 'Kode voucher tidak ditemukan' }
    if (voucher.status !== 'active') return { ok: false, error: 'Kode voucher sudah tidak aktif' }
    if (voucher.expiresAt && voucher.expiresAt <= now) return { ok: false, error: 'Kode voucher sudah kedaluwarsa' }

    const [pkg] = await tx
      .select()
      .from(packages)
      .where(and(eq(packages.id, voucher.packageId), eq(packages.tenantId, params.tenantId)))
      .limit(1)
    if (!pkg) return { ok: false, error: 'Paket untuk voucher ini sudah tidak tersedia' }

    // Cek riwayat penukaran sebelum kuota: siswa yang sudah pernah memakai kode
    // ini sebaiknya mendapat pesan yang spesifik, bukan "kuota habis".
    const [already] = await tx
      .select({ id: voucherRedemptions.id })
      .from(voucherRedemptions)
      .where(and(eq(voucherRedemptions.voucherId, voucher.id), eq(voucherRedemptions.userId, params.userId)))
      .limit(1)
    if (already) return { ok: false, error: 'Anda sudah pernah menggunakan kode ini' }

    if (voucher.usedCount >= voucher.maxUses) return { ok: false, error: 'Kuota kode voucher sudah habis' }

    // Klaim kuota secara atomik supaya dua penukaran bersamaan tidak melewati maxUses.
    const claimed = await tx
      .update(accessVouchers)
      .set({ usedCount: sql`${accessVouchers.usedCount} + 1` })
      .where(
        and(
          eq(accessVouchers.id, voucher.id),
          eq(accessVouchers.status, 'active'),
          sql`${accessVouchers.usedCount} < ${accessVouchers.maxUses}`,
        ),
      )
      .returning({ id: accessVouchers.id })
    if (!claimed.length) return { ok: false, error: 'Kuota kode voucher sudah habis' }

    const entitlement = await grantEntitlement(
      {
        tenantId: params.tenantId,
        userId: params.userId,
        pkg: {
          id: pkg.id,
          name: pkg.name,
          examId: pkg.examId,
          examType: pkg.examType,
          durationDays: pkg.durationDays,
          attemptLimit: pkg.attemptLimit,
        },
        durationDays: voucher.durationDays,
        attemptLimit: voucher.attemptLimit,
        source: 'voucher',
        actorId: null,
        note: voucher.code,
        now,
      },
      tx,
    )

    await tx.insert(voucherRedemptions).values({
      id: newId('vrd'),
      tenantId: params.tenantId,
      voucherId: voucher.id,
      userId: params.userId,
      entitlementId: entitlement.id,
    })

    return { ok: true, entitlement, packageName: pkg.name }
  })
}
