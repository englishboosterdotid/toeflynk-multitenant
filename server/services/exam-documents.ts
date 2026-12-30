/**
 * Data untuk dokumen administrasi ujian yang dapat dicetak:
 * kartu ujian peserta, daftar hadir, dan berita acara.
 */
import { and, asc, eq } from 'drizzle-orm'
import { db } from '../db/client'
import { attempts, exams, tenants, users } from '../db/schema'

export async function loadExamDocuments(tenantId: string, examId: string) {
  const [row] = await db
    .select({
      examId: exams.id,
      examTitle: exams.title,
      examType: exams.examType,
      scheduleStart: exams.scheduleStart,
      scheduleEnd: exams.scheduleEnd,
      tenantName: tenants.name,
      tenantSlug: tenants.slug,
      tenantLogoUrl: tenants.logoUrl,
    })
    .from(exams)
    .innerJoin(tenants, eq(tenants.id, exams.tenantId))
    .where(and(eq(exams.id, examId), eq(exams.tenantId, tenantId)))
    .limit(1)
  if (!row) return null

  const participants = await db
    .select({
      attemptId: attempts.id,
      name: users.name,
      email: users.email,
      startedAt: attempts.startedAt,
      submittedAt: attempts.submittedAt,
      deadlineAt: attempts.deadlineAt,
      status: attempts.status,
      flagged: attempts.flagged,
    })
    .from(attempts)
    .innerJoin(users, eq(users.id, attempts.userId))
    .where(and(eq(attempts.tenantId, tenantId), eq(attempts.examId, examId)))
    .orderBy(asc(users.name))

  const stats = {
    total: participants.length,
    inProgress: participants.filter((row) => row.status === 'in_progress').length,
    submitted: participants.filter((row) => row.status === 'submitted' || row.status === 'graded').length,
    graded: participants.filter((row) => row.status === 'graded').length,
    flagged: participants.filter((row) => row.flagged).length,
  }

  return {
    exam: {
      id: row.examId,
      title: row.examTitle,
      examType: row.examType,
      scheduleStart: row.scheduleStart ? row.scheduleStart.toISOString() : null,
      scheduleEnd: row.scheduleEnd ? row.scheduleEnd.toISOString() : null,
    },
    tenant: {
      name: row.tenantName,
      slug: row.tenantSlug,
      logoUrl: row.tenantLogoUrl,
    },
    generatedAt: new Date().toISOString(),
    participants: participants.map((row) => ({
      attemptId: row.attemptId,
      name: row.name,
      email: row.email,
      startedAt: row.startedAt.toISOString(),
      submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
      deadlineAt: row.deadlineAt.toISOString(),
      status: row.status,
      flagged: row.flagged,
    })),
    stats,
  }
}
