import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm'
import { db } from '../db/client'
import { attempts, exams, users } from '../db/schema'

const FINISHED = ['graded', 'submitted'] as const

export function scoreValue(attempt: { totalScore: number | null; band: number | null; examType: string }) {
  return attempt.examType === 'ielts_academic' ? (attempt.band ?? attempt.totalScore) : (attempt.totalScore ?? attempt.band)
}

function bucketOf(value: number, examType: string) {
  const size = examType === 'ielts_academic' ? 10 : 50
  const start = Math.floor(value / size) * size
  return { start, label: `${start}–${start + size - 1}` }
}

function average(values: number[]) {
  if (!values.length) return 0
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
}

function monthKey(date: Date | string | null) {
  if (!date) return ''
  const d = new Date(date)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export async function tenantAnalytics(tenantId: string, examId?: string) {
  const filters = [
    eq(attempts.tenantId, tenantId),
    inArray(attempts.status, [...FINISHED]),
  ]
  if (examId) filters.push(eq(attempts.examId, examId))

  const rows = await db
    .select({ attempt: attempts, exam: exams, user: users })
    .from(attempts)
    .innerJoin(exams, eq(exams.id, attempts.examId))
    .innerJoin(users, eq(users.id, attempts.userId))
    .where(and(...filters))
    .orderBy(desc(attempts.submittedAt))
    .limit(2000)

  const scored = rows
    .map((row) => ({ ...row, value: scoreValue({ ...row.attempt, examType: row.exam.examType }) }))
    .filter((row) => row.value != null && Number.isFinite(row.value)) as Array<
    (typeof rows)[number] & { value: number }
  >

  const values = scored.map((row) => row.value)
  const examRows = await db
    .select({ id: exams.id, title: exams.title, examType: exams.examType })
    .from(exams)
    .where(eq(exams.tenantId, tenantId))
    .orderBy(desc(exams.createdAt))

  const bucketMap = new Map<string, { label: string; count: number; start: number }>()
  for (const row of scored) {
    const bucket = bucketOf(row.value, row.exam.examType)
    const current = bucketMap.get(bucket.label) ?? { ...bucket, count: 0 }
    current.count += 1
    bucketMap.set(bucket.label, current)
  }

  const sectionMap = new Map<string, { skill: string; sum: number; count: number }>()
  for (const row of scored) {
    const sections = (row.attempt.scaledJson as any)?.sections
    if (!Array.isArray(sections)) continue
    for (const section of sections) {
      if (!section?.skill || !Number.isFinite(section.score)) continue
      const key = String(section.skill)
      const current = sectionMap.get(key) ?? { skill: key, sum: 0, count: 0 }
      current.sum += Number(section.score)
      current.count += 1
      sectionMap.set(key, current)
    }
  }

  const monthMap = new Map<string, { month: string; total: number; count: number }>()
  for (const row of scored) {
    const key = monthKey(row.attempt.submittedAt ?? row.attempt.startedAt)
    if (!key) continue
    const current = monthMap.get(key) ?? { month: key, total: 0, count: 0 }
    current.total += row.value
    current.count += 1
    monthMap.set(key, current)
  }

  const top = [...scored]
    .sort((a, b) => b.value - a.value || new Date(a.attempt.submittedAt ?? 0).getTime() - new Date(b.attempt.submittedAt ?? 0).getTime())
    .slice(0, 5)
    .map((row) => ({
      attemptId: row.attempt.id,
      name: row.user.name,
      email: row.user.email,
      examTitle: row.exam.title,
      score: row.value,
      flag: row.attempt.flagged,
      submittedAt: row.attempt.submittedAt,
    }))

  return {
    summary: {
      attempts: rows.length,
      scored: scored.length,
      average: average(values),
      highest: values.length ? Math.max(...values) : 0,
      lowest: values.length ? Math.min(...values) : 0,
      flagged: rows.filter((row) => row.attempt.flagged).length,
      pending: rows.filter((row) => row.attempt.status === 'submitted').length,
    },
    distribution: [...bucketMap.values()].sort((a, b) => a.start - b.start),
    sections: [...sectionMap.values()]
      .map((row) => ({ skill: row.skill, average: Math.round(row.sum / row.count), samples: row.count }))
      .sort((a, b) => a.average - b.average),
    trend: [...monthMap.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6)
      .map((row) => ({ month: row.month, average: Math.round(row.total / row.count), count: row.count })),
    top,
    exams: examRows,
  }
}

export interface LeaderboardEntry {
  rank: number
  attemptId: string
  userId: string
  name: string
  score: number
  examTitle: string
  submittedAt: string | null
  isMe?: boolean
}

export async function tenantLeaderboard(
  tenantId: string,
  currentUserId: string,
  examId?: string,
  limit = 20,
): Promise<{ entries: LeaderboardEntry[]; me: LeaderboardEntry | null; total: number }> {
  const filters = [
    eq(attempts.tenantId, tenantId),
    eq(attempts.status, 'graded'),
    eq(attempts.flagged, false),
    isNotNull(attempts.totalScore),
  ]
  if (examId) filters.push(eq(attempts.examId, examId))

  const rows = await db
    .select({ attempt: attempts, exam: exams, user: users })
    .from(attempts)
    .innerJoin(exams, eq(exams.id, attempts.examId))
    .innerJoin(users, eq(users.id, attempts.userId))
    .where(and(...filters))
    .orderBy(desc(attempts.totalScore), desc(attempts.submittedAt))
    .limit(1000)

  const best = new Map<string, (typeof rows)[number]>()
  for (const row of rows) {
    const existing = best.get(row.attempt.userId)
    if (!existing) {
      best.set(row.attempt.userId, row)
      continue
    }
    const next = scoreValue({ ...row.attempt, examType: row.exam.examType }) ?? 0
    const current = scoreValue({ ...existing.attempt, examType: existing.exam.examType }) ?? 0
    if (next > current) best.set(row.attempt.userId, row)
  }

  const ranked = [...best.values()]
    .map((row) => ({
      ...row,
      value: scoreValue({ ...row.attempt, examType: row.exam.examType }) ?? 0,
    }))
    .sort((a, b) => b.value - a.value)

  const entries: LeaderboardEntry[] = ranked.map((row, index) => ({
    rank: index + 1,
    attemptId: row.attempt.id,
    userId: row.user.id,
    name: row.user.name,
    score: row.value,
    examTitle: row.exam.title,
    submittedAt: row.attempt.submittedAt ? row.attempt.submittedAt.toISOString() : null,
    isMe: row.user.id === currentUserId,
  }))

  const me = entries.find((entry) => entry.isMe) ?? null
  return { entries: entries.slice(0, Math.min(limit, 100)), me, total: entries.length }
}
