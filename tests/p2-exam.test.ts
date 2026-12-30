import { describe, expect, test } from 'bun:test'
import { DEFAULT_EXAM_POLICY, resolveExamPolicy } from '../shared/types'
import { checkExamAccess, examScheduleState, normalizeAccessToken } from '../server/services/exam-access'
import {
  RESULT_EXPORT_HEADERS,
  bandLabel,
  resultsCsv,
  sectionScoreLabel,
  summarizeResults,
} from '../server/services/results-export'

describe('exam access: jadwal & token', () => {
  const now = new Date('2026-12-17T03:00:00Z') // 10.00 WIB

  test('tanpa jadwal & token selalu boleh', () => {
    expect(checkExamAccess({ scheduleStart: null, scheduleEnd: null, accessToken: null }, { now })).toEqual({ ok: true })
    expect(examScheduleState({ scheduleStart: null, scheduleEnd: null }, now)).toBe('anytime')
  })

  test('sebelum jadwal mulai ditolak, di dalam jendela boleh, setelah selesai ditolak', () => {
    const exam = {
      scheduleStart: new Date('2026-12-17T02:00:00Z'),
      scheduleEnd: new Date('2026-12-17T05:00:00Z'),
      accessToken: null,
    }
    const before = checkExamAccess(exam, { now: new Date('2026-12-17T01:00:00Z') })
    expect(before.ok).toBe(false)
    if (!before.ok) expect(before.code).toBe('not_open')
    expect(checkExamAccess(exam, { now })).toEqual({ ok: true })
    const after = checkExamAccess(exam, { now: new Date('2026-12-17T06:00:00Z') })
    expect(after.ok).toBe(false)
    if (!after.ok) expect(after.code).toBe('closed')
    expect(examScheduleState(exam, now)).toBe('open')
  })

  test('token wajib diisi dan tidak peka huruf besar/spasi', () => {
    const exam = { scheduleStart: null, scheduleEnd: null, accessToken: 'ITP-2026A' }
    const missing = checkExamAccess(exam, { now })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.code).toBe('token_missing')
    const wrong = checkExamAccess(exam, { now, accessToken: 'SALAH' })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.code).toBe('token_invalid')
    expect(checkExamAccess(exam, { now, accessToken: ' itp-2026a ' })).toEqual({ ok: true })
    expect(normalizeAccessToken(' itp 2026a ')).toBe('ITP2026A')
  })
})

describe('kebijakan anti-cheat per ujian', () => {
  test('default memakai template lalu fallback 5', () => {
    expect(resolveExamPolicy(null, null)).toEqual(DEFAULT_EXAM_POLICY)
    expect(resolveExamPolicy(null, { maxViolations: 8 }).maxViolations).toBe(8)
  })

  test('nilai ujian menimpa template dan dibatasi 1–20', () => {
    const policy = resolveExamPolicy(
      { maxViolations: 3, blockCopy: false, blockContextMenu: false },
      { maxViolations: 9 },
    )
    expect(policy).toEqual({
      maxViolations: 3,
      blockCopy: false,
      blockPaste: true,
      blockContextMenu: false,
      maxConcurrent: 0,
      passingScore: 0,
      autoRetake: false,
      lockDevice: false,
    })
    expect(resolveExamPolicy({ maxViolations: 0 }, null).maxViolations).toBe(1)
    expect(resolveExamPolicy({ maxViolations: 99 }, null).maxViolations).toBe(20)
  })
})

describe('ekspor hasil ujian', () => {
  test('format skor section mengikuti jenis ujian', () => {
    expect(sectionScoreLabel('toefl_itp', 33)).toBe('33')
    expect(sectionScoreLabel('ielts_academic', 65)).toBe('6.5')
    expect(sectionScoreLabel('toefl_itp', null)).toBe('')
    expect(bandLabel(75)).toBe('7.5')
    expect(bandLabel(null)).toBe('')
  })

  test('ringkasan menghitung rata-rata, tertinggi, flagged', () => {
    const base = {
      id: 'a',
      email: 'x@example.com',
      examId: 'e',
      examTitle: 'ITP',
      examType: 'toefl_itp',
      startedAt: new Date(),
      submittedAt: new Date(),
      level: null,
      sections: {},
      integrityScore: 100,
      flagReasons: [],
    }
    const rows = [
      { ...base, id: '1', name: 'A', status: 'graded', totalScore: 500, band: null, flagged: false },
      { ...base, id: '2', name: 'B', status: 'graded', totalScore: 400, band: null, flagged: true },
      { ...base, id: '3', name: 'C', status: 'submitted', totalScore: null, band: null, flagged: false },
    ] as any
    const summary = summarizeResults(rows)
    expect(summary).toMatchObject({ total: 3, graded: 2, pending: 1, flagged: 1, average: 450, highest: 500, lowest: 400 })
  })

  test('CSV memuat header lengkap dan meng-escape koma/kutip', () => {
    const csv = resultsCsv([
      {
        id: 'att_1',
        name: 'Budi, "Si Cepat"',
        email: 'budi@example.com',
        examId: 'exm_1',
        examTitle: 'TOEFL ITP',
        examType: 'toefl_itp',
        status: 'graded',
        startedAt: new Date('2026-12-17T02:00:00Z'),
        submittedAt: new Date('2026-12-17T03:00:00Z'),
        totalScore: 520,
        band: null,
        level: 'Intermediate',
        sections: { listening: 55, structure: 50, reading: 52, writing: null, speaking: null },
        integrityScore: 92,
        flagged: false,
        flagReasons: [],
      },
    ] as any)
    const lines = csv.split('\r\n')
    expect(lines[0].replace(/^\uFEFF/, '')).toBe(RESULT_EXPORT_HEADERS.join(','))
    expect(lines[1]).toContain('"Budi, ""Si Cepat"""')
    expect(lines[1]).toContain('520')
    expect(lines[1]).toContain('55,50,52')
    expect(lines[1]).toContain('tidak')
  })
})
