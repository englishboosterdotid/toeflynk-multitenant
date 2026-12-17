/**
 * Aturan akses ujian: jendela jadwal dan token ujian opsional.
 * Semua fungsi murni supaya bisa dites tanpa database.
 */

export interface ExamAccessConfig {
  scheduleStart: Date | null
  scheduleEnd: Date | null
  accessToken: string | null
}

export type ExamAccessCode = 'not_open' | 'closed' | 'token_missing' | 'token_invalid'

export type ExamAccessCheck =
  | { ok: true }
  | { ok: false; code: ExamAccessCode; error: string }

export function normalizeAccessToken(value?: string | null) {
  return (value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
}

export function formatExamTime(date: Date) {
  return date.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  })
}

export function checkExamAccess(
  exam: ExamAccessConfig,
  input: { now?: Date; accessToken?: string | null } = {},
): ExamAccessCheck {
  const now = input.now ?? new Date()

  if (exam.scheduleStart && now.getTime() < exam.scheduleStart.getTime()) {
    return {
      ok: false,
      code: 'not_open',
      error: `Ujian belum dibuka. Jadwal mulai ${formatExamTime(exam.scheduleStart)}.`,
    }
  }
  if (exam.scheduleEnd && now.getTime() > exam.scheduleEnd.getTime()) {
    return {
      ok: false,
      code: 'closed',
      error: `Jadwal ujian sudah berakhir (${formatExamTime(exam.scheduleEnd)}).`,
    }
  }

  const expected = normalizeAccessToken(exam.accessToken)
  if (expected) {
    const given = normalizeAccessToken(input.accessToken)
    if (!given) return { ok: false, code: 'token_missing', error: 'Token ujian wajib diisi.' }
    if (given !== expected) return { ok: false, code: 'token_invalid', error: 'Token ujian tidak sesuai.' }
  }

  return { ok: true }
}

export type ExamScheduleState = 'anytime' | 'scheduled' | 'open' | 'closed'

export function examScheduleState(exam: Pick<ExamAccessConfig, 'scheduleStart' | 'scheduleEnd'>, now = new Date()): ExamScheduleState {
  if (exam.scheduleStart && now.getTime() < exam.scheduleStart.getTime()) return 'scheduled'
  if (exam.scheduleEnd && now.getTime() > exam.scheduleEnd.getTime()) return 'closed'
  return exam.scheduleStart || exam.scheduleEnd ? 'open' : 'anytime'
}
