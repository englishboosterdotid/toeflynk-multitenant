/**
 * Kontrol pengawas untuk ujian yang sedang berjalan (diadopsi dari pola Nalar CBT):
 * menambah waktu peserta dan mengirim pesan langsung ke layar ujian.
 * Semua aksi dicatat di `attempt_events` supaya jejaknya terlihat di monitoring.
 */
import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '../db/client'
import { attemptEvents, attempts } from '../db/schema'
import { newId } from '../lib/ids'
import { recordAudit } from './audit'

export const MAX_EXTEND_MINUTES = 120
export const PROCTOR_MESSAGE_MAX = 500

export type ExtendResult =
  | { ok: true; deadlineAt: string; minutes: number }
  | { ok: false; status: 400 | 404 | 409; error: string }

export type MessageResult =
  | { ok: true; message: { id: string; text: string; at: string } }
  | { ok: false; status: 400 | 404 | 409; error: string }

export type PauseResult =
  | { ok: true; paused: boolean; pausedAt: string | null; deadlineAt: string }
  | { ok: false; status: 400 | 404 | 409; error: string }

/** Batasi tambahan waktu ke rentang wajar agar tidak salah ketik. */
export function normalizeExtendMinutes(value: unknown) {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return null
  if (n < 1 || n > MAX_EXTEND_MINUTES) return null
  return n
}

/** Deadline baru = max(sekarang, deadline lama) + tambahan menit. */
export function extendedDeadline(current: Date, now: Date, minutes: number) {
  const base = Math.max(current.getTime(), now.getTime())
  return new Date(base + minutes * 60_000)
}

/** Saat dilanjutkan, sisa waktu sama seperti saat dijeda: deadline bergeser sebesar durasi jeda. */
export function resumedDeadline(deadline: Date, pausedAt: Date, now: Date) {
  const pausedMs = Math.max(0, now.getTime() - pausedAt.getTime())
  return new Date(deadline.getTime() + pausedMs)
}

export function normalizeProctorMessage(value: unknown) {
  if (typeof value !== 'string') return null
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length < 1 || text.length > PROCTOR_MESSAGE_MAX) return null
  return text
}

export async function extendAttemptDeadline(
  attemptId: string,
  minutesInput: unknown,
  actorId: string | null,
): Promise<ExtendResult> {
  const minutes = normalizeExtendMinutes(minutesInput)
  if (minutes == null) return { ok: false, status: 400, error: `Tambahan waktu harus 1–${MAX_EXTEND_MINUTES} menit` }

  const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1)
  if (!attempt) return { ok: false, status: 404, error: 'Attempt tidak ditemukan' }
  if (attempt.status !== 'in_progress') return { ok: false, status: 409, error: 'Ujian sudah tidak berjalan' }

  const now = new Date()
  // Saat ujian dijeda, jam berhenti di pausedAt — tambahan waktu dihitung dari titik itu.
  const deadlineAt = extendedDeadline(attempt.deadlineAt, attempt.pausedAt ?? now, minutes)
  await db.update(attempts).set({ deadlineAt }).where(eq(attempts.id, attempt.id))
  await db.insert(attemptEvents).values({
    id: newId('aev'),
    attemptId: attempt.id,
    type: 'deadline_extended',
    payloadJson: { minutes, deadlineAt: deadlineAt.toISOString(), by: actorId },
  })
  await recordAudit({
    tenantId: attempt.tenantId,
    actorId,
    action: 'attempt.extend_deadline',
    entity: 'attempt',
    entityId: attempt.id,
    before: { deadlineAt: attempt.deadlineAt.toISOString() },
    after: { deadlineAt: deadlineAt.toISOString(), minutes },
  })
  return { ok: true, deadlineAt: deadlineAt.toISOString(), minutes }
}

export async function sendProctorMessage(
  attemptId: string,
  textInput: unknown,
  actorId: string | null,
): Promise<MessageResult> {
  const text = normalizeProctorMessage(textInput)
  if (!text) return { ok: false, status: 400, error: `Pesan harus 1–${PROCTOR_MESSAGE_MAX} karakter` }

  const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1)
  if (!attempt) return { ok: false, status: 404, error: 'Attempt tidak ditemukan' }
  if (attempt.status !== 'in_progress') return { ok: false, status: 409, error: 'Ujian sudah tidak berjalan' }

  const [row] = await db
    .insert(attemptEvents)
    .values({
      id: newId('aev'),
      attemptId: attempt.id,
      type: 'proctor_message',
      payloadJson: { text, by: actorId },
    })
    .returning()
  await recordAudit({
    tenantId: attempt.tenantId,
    actorId,
    action: 'attempt.proctor_message',
    entity: 'attempt',
    entityId: attempt.id,
    after: { text },
  })
  return { ok: true, message: { id: row.id, text, at: row.at.toISOString() } }
}

/** Jeda / lanjutkan ujian yang sedang berjalan. */
export async function setAttemptPaused(
  attemptId: string,
  paused: boolean,
  actorId: string | null,
): Promise<PauseResult> {
  const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1)
  if (!attempt) return { ok: false, status: 404, error: 'Attempt tidak ditemukan' }
  if (attempt.status !== 'in_progress') return { ok: false, status: 409, error: 'Ujian sudah tidak berjalan' }

  const now = new Date()
  if (paused) {
    if (attempt.pausedAt) {
      return {
        ok: true,
        paused: true,
        pausedAt: attempt.pausedAt.toISOString(),
        deadlineAt: attempt.deadlineAt.toISOString(),
      }
    }
    await db.update(attempts).set({ pausedAt: now }).where(eq(attempts.id, attempt.id))
    await db.insert(attemptEvents).values({
      id: newId('aev'),
      attemptId: attempt.id,
      type: 'paused',
      payloadJson: { by: actorId },
    })
    await recordAudit({
      tenantId: attempt.tenantId,
      actorId,
      action: 'attempt.pause',
      entity: 'attempt',
      entityId: attempt.id,
    })
    return { ok: true, paused: true, pausedAt: now.toISOString(), deadlineAt: attempt.deadlineAt.toISOString() }
  }

  if (!attempt.pausedAt) {
    return { ok: true, paused: false, pausedAt: null, deadlineAt: attempt.deadlineAt.toISOString() }
  }
  const deadlineAt = resumedDeadline(attempt.deadlineAt, attempt.pausedAt, now)
  const pausedMs = Math.max(0, now.getTime() - attempt.pausedAt.getTime())
  await db.update(attempts).set({ pausedAt: null, deadlineAt }).where(eq(attempts.id, attempt.id))
  await db.insert(attemptEvents).values({
    id: newId('aev'),
    attemptId: attempt.id,
    type: 'resumed',
    payloadJson: { by: actorId, pausedMs, deadlineAt: deadlineAt.toISOString() },
  })
  await recordAudit({
    tenantId: attempt.tenantId,
    actorId,
    action: 'attempt.resume',
    entity: 'attempt',
    entityId: attempt.id,
    before: { deadlineAt: attempt.deadlineAt.toISOString() },
    after: { deadlineAt: deadlineAt.toISOString(), pausedMs },
  })
  return { ok: true, paused: false, pausedAt: null, deadlineAt: deadlineAt.toISOString() }
}

/** Lepas ikatan perangkat attempt (mis. peserta ganti perangkat dengan izin pengawas). */
export async function resetAttemptDevice(
  attemptId: string,
  actorId: string | null,
): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }> {
  const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1)
  if (!attempt) return { ok: false, status: 404, error: 'Attempt tidak ditemukan' }
  if (attempt.status !== 'in_progress') return { ok: false, status: 409, error: 'Ujian sudah tidak berjalan' }

  await db.update(attempts).set({ deviceFingerprint: null }).where(eq(attempts.id, attempt.id))
  await db.insert(attemptEvents).values({
    id: newId('aev'),
    attemptId: attempt.id,
    type: 'device_reset',
    payloadJson: { by: actorId, previous: attempt.deviceFingerprint },
  })
  await recordAudit({
    tenantId: attempt.tenantId,
    actorId,
    action: 'attempt.reset_device',
    entity: 'attempt',
    entityId: attempt.id,
    before: { deviceFingerprint: attempt.deviceFingerprint },
  })
  return { ok: true }
}

/** Dipoll layar ujian siswa: deadline terbaru + pesan pengawas. */
export async function listProctorUpdates(attemptId: string) {
  const [attempt] = await db
    .select({ deadlineAt: attempts.deadlineAt, status: attempts.status, pausedAt: attempts.pausedAt })
    .from(attempts)
    .where(eq(attempts.id, attemptId))
    .limit(1)
  if (!attempt) return null

  const events = await db
    .select({ id: attemptEvents.id, type: attemptEvents.type, payloadJson: attemptEvents.payloadJson, at: attemptEvents.at })
    .from(attemptEvents)
    .where(
      and(
        eq(attemptEvents.attemptId, attemptId),
        inArray(attemptEvents.type, ['proctor_message', 'deadline_extended', 'paused', 'resumed', 'device_reset']),
      ),
    )
    .orderBy(asc(attemptEvents.at))
    .limit(50)

  return {
    status: attempt.status,
    deadlineAt: attempt.deadlineAt.toISOString(),
    paused: Boolean(attempt.pausedAt),
    pausedAt: attempt.pausedAt ? attempt.pausedAt.toISOString() : null,
    messages: events
      .filter((event) => event.type === 'proctor_message')
      .map((event) => ({
        id: event.id,
        text: String((event.payloadJson as any)?.text ?? ''),
        at: event.at.toISOString(),
      })),
    extensions: events
      .filter((event) => event.type === 'deadline_extended')
      .map((event) => ({
        id: event.id,
        minutes: Number((event.payloadJson as any)?.minutes ?? 0),
        deadlineAt: String((event.payloadJson as any)?.deadlineAt ?? ''),
        at: event.at.toISOString(),
      })),
    pauses: events
      .filter((event) => event.type === 'paused' || event.type === 'resumed')
      .map((event) => ({
        id: event.id,
        type: event.type as 'paused' | 'resumed',
        at: event.at.toISOString(),
      })),
    resets: events
      .filter((event) => event.type === 'device_reset')
      .map((event) => ({
        id: event.id,
        at: event.at.toISOString(),
      })),
  }
}
