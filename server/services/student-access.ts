/**
 * Akses peserta tanpa payment gateway: pembuatan akun oleh staf, pemberian
 * entitlement manual, dan pembuatan voucher akses. Dipakai oleh route reseller,
 * penukaran voucher siswa, dan impor CSV peserta.
 */
import { and, eq } from 'drizzle-orm'
import { db } from '../db/client'
import { auditLog, entitlements, notifications, tenantMembers, users } from '../db/schema'
import { newId, newToken } from '../lib/ids'
import { hashPassword } from '../lib/password'

/** Bisa berupa `db` biasa atau transaksi Drizzle yang sedang berjalan. */
type Executor = any

export type AccessSource = 'manual' | 'voucher' | 'import'

export interface GrantablePackage {
  id: string
  name: string
  examId: string
  examType: string
  durationDays: number
  attemptLimit: number
}

export function normalizeStudentEmail(email: string) {
  return email.trim().toLowerCase()
}

export function addDays(base: Date, days: number) {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000)
}

/**
 * Cari user berdasarkan email atau buat baru sebagai siswa tenant.
 * Akun baru memakai kata sandi acak yang tidak pernah dikirim — akses pertama
 * lewat tautan "buat kata sandi" di email undangan, sama seperti guest checkout.
 */
export async function findOrCreateStudent(
  params: {
    tenantId: string
    name: string
    email: string
    phone?: string | null
    locale?: string
    /** Hash placeholder bersama untuk impor massal (hemat bcrypt per baris). */
    passwordHash?: string
  },
  executor: Executor = db,
): Promise<{ userId: string; created: boolean; status: string }> {
  const email = normalizeStudentEmail(params.email)
  const [existing] = await executor.select().from(users).where(eq(users.email, email)).limit(1)

  if (existing) {
    const [member] = await executor
      .select({ id: tenantMembers.id })
      .from(tenantMembers)
      .where(and(eq(tenantMembers.tenantId, params.tenantId), eq(tenantMembers.userId, existing.id)))
      .limit(1)
    if (!member) {
      await executor.insert(tenantMembers).values({
        id: newId('tmb'),
        tenantId: params.tenantId,
        userId: existing.id,
        role: 'student',
      })
    }
    return { userId: existing.id, created: false, status: existing.status }
  }

  const userId = newId('usr')
  const placeholder = params.passwordHash ?? (await hashPassword(newToken()))
  await executor.insert(users).values({
    id: userId,
    email,
    passwordHash: placeholder,
    name: params.name.trim(),
    phone: params.phone?.trim() || null,
    locale: params.locale ?? 'id',
  })
  await executor.insert(tenantMembers).values({
    id: newId('tmb'),
    tenantId: params.tenantId,
    userId,
    role: 'student',
  })
  return { userId, created: true, status: 'active' }
}

/**
 * Beri entitlement aktif tanpa order. `durationDays` / `attemptLimit` null
 * berarti mengikuti nilai paket. Menulis notifikasi in-app dan audit log.
 */
export async function grantEntitlement(
  params: {
    tenantId: string
    userId: string
    pkg: GrantablePackage
    durationDays?: number | null
    attemptLimit?: number | null
    source: AccessSource
    actorId?: string | null
    note?: string | null
    now?: Date
  },
  executor: Executor = db,
) {
  const now = params.now ?? new Date()
  const days = params.durationDays && params.durationDays > 0 ? params.durationDays : params.pkg.durationDays
  const attempts = params.attemptLimit && params.attemptLimit > 0 ? params.attemptLimit : params.pkg.attemptLimit

  const [entitlement] = await executor
    .insert(entitlements)
    .values({
      id: newId('ent'),
      tenantId: params.tenantId,
      userId: params.userId,
      packageId: params.pkg.id,
      examId: params.pkg.examId,
      orderId: null,
      examType: params.pkg.examType,
      attemptsTotal: attempts,
      attemptsUsed: 0,
      startsAt: now,
      expiresAt: addDays(now, days),
      status: 'active',
    })
    .returning()

  await executor.insert(notifications).values({
    id: newId('ntf'),
    tenantId: params.tenantId,
    userId: params.userId,
    type: 'access_granted',
    title: 'Akses paket aktif',
    body: `${params.pkg.name} sudah aktif — ${attempts} percobaan, berlaku sampai ${entitlement.expiresAt.toLocaleDateString('id-ID')}.`,
    href: null,
  })

  await executor.insert(auditLog).values({
    id: newId('aud'),
    tenantId: params.tenantId,
    actorId: params.actorId ?? null,
    action: `entitlement.${params.source}`,
    entity: 'entitlement',
    entityId: entitlement.id,
    afterJson: {
      userId: params.userId,
      packageId: params.pkg.id,
      durationDays: days,
      attemptLimit: attempts,
      source: params.source,
      note: params.note ?? null,
    },
  })

  return entitlement
}
