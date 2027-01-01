/**
 * Rekap hasil ujian untuk ekspor CSV dan halaman laporan cetak (PDF via print).
 */
import { and, desc, eq, inArray } from 'drizzle-orm'
import type { AttemptStatus } from '../../shared/types'
import { db } from '../db/client'
import { attempts, classMembers, exams, users } from '../db/schema'
import { serializeCsv } from './bank-backup'

export const RESULT_SKILLS = [
  'listening',
  'structure',
  'reading',
  'writing',
  'speaking',
  'grammar',
  'vocabulary',
  'pronunciation',
  'numbers',
] as const
export const RESULT_EXPORT_HEADERS = [
  'nama',
  'email',
  'ujian',
  'jenis',
  'status',
  'mulai',
  'dikumpulkan',
  'skor_total',
  'band',
  'listening',
  'structure',
  'reading',
  'writing',
  'speaking',
  'grammar',
  'vocabulary',
  'pronunciation',
  'numbers',
  'integritas',
  'flagged',
  'alasan',
]

/** Skor section IELTS disimpan ×10 (60 = band 6.0); Marlins persentase; TOEFL/TOEIC skala akhir. */
export function sectionScoreLabel(examType: string, score: number | null | undefined) {
  if (score == null || !Number.isFinite(score)) return ''
  if (examType === 'ielts_academic') return (score / 10).toFixed(1)
  if (examType === 'marlins') return `${score}%`
  return String(score)
}

export function bandLabel(band: number | null | undefined) {
  return band == null ? '' : (band / 10).toFixed(1)
}

const isoOrEmpty = (value: Date | string | null | undefined) => {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

export interface ResultFilters {
  examId?: string
  status?: AttemptStatus
  classId?: string
}

export async function loadTenantResults(tenantId: string, filters: ResultFilters = {}) {
  const conditions = [eq(attempts.tenantId, tenantId)]
  if (filters.examId) conditions.push(eq(attempts.examId, filters.examId))
  if (filters.status) conditions.push(eq(attempts.status, filters.status))
  if (filters.classId) {
    const memberIds = (
      await db
        .select({ userId: classMembers.userId })
        .from(classMembers)
        .where(and(eq(classMembers.tenantId, tenantId), eq(classMembers.classId, filters.classId)))
    ).map((row) => row.userId)
    if (!memberIds.length) return []
    conditions.push(inArray(attempts.userId, memberIds))
  }

  const rows = await db
    .select({ attempt: attempts, exam: exams, user: users })
    .from(attempts)
    .innerJoin(exams, eq(exams.id, attempts.examId))
    .innerJoin(users, eq(users.id, attempts.userId))
    .where(and(...conditions))
    .orderBy(desc(attempts.startedAt))
    .limit(2000)

  return rows.map(({ attempt, exam, user }) => {
    const scaled = (attempt.scaledJson ?? {}) as any
    const sections = Array.isArray(scaled.sections) ? scaled.sections : []
    const bySkill = new Map<string, number | null>()
    for (const section of sections) {
      if (!section?.skill) continue
      bySkill.set(String(section.skill), Number.isFinite(section.score) ? Number(section.score) : null)
    }
    const sectionScores: Record<string, number | null> = {}
    for (const skill of RESULT_SKILLS) sectionScores[skill] = bySkill.get(skill) ?? null

    return {
      id: attempt.id,
      name: user.name,
      email: user.email,
      examId: exam.id,
      examTitle: exam.title,
      examType: exam.examType,
      status: attempt.status,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
      totalScore: attempt.totalScore,
      band: attempt.band,
      level: scaled.level ?? null,
      sections: sectionScores,
      integrityScore: attempt.integrityScore,
      flagged: attempt.flagged,
      flagReasons: attempt.flagReasons ?? [],
    }
  })
}

export function resultsCsv(rows: Awaited<ReturnType<typeof loadTenantResults>>) {
  const body = rows.map((row) => [
    row.name,
    row.email,
    row.examTitle,
    row.examType,
    row.status,
    isoOrEmpty(row.startedAt),
    isoOrEmpty(row.submittedAt),
    row.totalScore ?? '',
    bandLabel(row.band),
    ...RESULT_SKILLS.map((skill) => sectionScoreLabel(row.examType, row.sections[skill])),
    row.integrityScore,
    row.flagged ? 'ya' : 'tidak',
    row.flagReasons.join('; '),
  ])
  return '\uFEFF' + serializeCsv(RESULT_EXPORT_HEADERS, body)
}

/** Ringkasan angka untuk halaman laporan. */
export function summarizeResults(rows: Awaited<ReturnType<typeof loadTenantResults>>) {
  const graded = rows.filter((row) => row.status === 'graded')
  const values = graded
    .map((row) => (row.examType === 'ielts_academic' ? (row.band ?? row.totalScore) : (row.totalScore ?? row.band)))
    .filter((value): value is number => value != null && Number.isFinite(value))
  const average = values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0
  return {
    total: rows.length,
    graded: graded.length,
    pending: rows.filter((row) => row.status === 'submitted').length,
    flagged: rows.filter((row) => row.flagged).length,
    average,
    highest: values.length ? Math.max(...values) : 0,
    lowest: values.length ? Math.min(...values) : 0,
  }
}
