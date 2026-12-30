import { desc, eq, gte, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { attemptEvents, attempts, attemptViolations, exams, tenants, users } from '../db/schema'

/**
 * Satu snapshot lengkap untuk panel monitoring. Dipanggil sekali saat halaman
 * dibuka, lalu tiap beberapa detik oleh endpoint SSE. Query-nya sengaja dibatasi
 * (50 sesi aktif + 60 kejadian terbaru) supaya tidak membebani database.
 */
export async function monitoringSnapshot() {
  const active = await db
    .select({
      id: attempts.id,
      status: attempts.status,
      startedAt: attempts.startedAt,
      deadlineAt: attempts.deadlineAt,
      pausedAt: attempts.pausedAt,
      lastSeenAt: attempts.lastSeenAt,
      flagged: attempts.flagged,
      flagReasons: attempts.flagReasons,
      integrityScore: attempts.integrityScore,
      deviceFingerprint: attempts.deviceFingerprint,
      tenantName: tenants.name,
      tenantSlug: tenants.slug,
      userName: users.name,
      userEmail: users.email,
      examTitle: exams.title,
    })
    .from(attempts)
    .leftJoin(tenants, eq(attempts.tenantId, tenants.id))
    .leftJoin(users, eq(attempts.userId, users.id))
    .leftJoin(exams, eq(attempts.examId, exams.id))
    .where(eq(attempts.status, 'in_progress'))
    .orderBy(desc(attempts.lastSeenAt))
    .limit(50)

  const recentEvents = await db
    .select({
      id: attemptEvents.id,
      attemptId: attemptEvents.attemptId,
      kind: sql<string>`'event'`,
      type: attemptEvents.type,
      severity: sql<string | null>`null`,
      payloadJson: attemptEvents.payloadJson,
      at: attemptEvents.at,
      tenantName: tenants.name,
      userName: users.name,
      examTitle: exams.title,
    })
    .from(attemptEvents)
    .leftJoin(attempts, eq(attemptEvents.attemptId, attempts.id))
    .leftJoin(tenants, eq(attempts.tenantId, tenants.id))
    .leftJoin(users, eq(attempts.userId, users.id))
    .leftJoin(exams, eq(attempts.examId, exams.id))
    .orderBy(desc(attemptEvents.at))
    .limit(40)

  const recentViolations = await db
    .select({
      id: attemptViolations.id,
      attemptId: attemptViolations.attemptId,
      kind: sql<string>`'violation'`,
      type: attemptViolations.type,
      severity: attemptViolations.severity,
      payloadJson: attemptViolations.metaJson,
      at: attemptViolations.at,
      tenantName: tenants.name,
      userName: users.name,
      examTitle: exams.title,
    })
    .from(attemptViolations)
    .leftJoin(attempts, eq(attemptViolations.attemptId, attempts.id))
    .leftJoin(tenants, eq(attempts.tenantId, tenants.id))
    .leftJoin(users, eq(attempts.userId, users.id))
    .leftJoin(exams, eq(attempts.examId, exams.id))
    .orderBy(desc(attemptViolations.at))
    .limit(40)

  const feed = [...recentEvents, ...recentViolations]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, 60)

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const [base] = await db
    .select({
      active: sql<number>`count(*) filter (where ${attempts.status} = 'in_progress')::int`,
      flagged: sql<number>`count(*) filter (where ${attempts.status} = 'in_progress' and ${attempts.flagged})::int`,
      stale: sql<number>`count(*) filter (where ${attempts.status} = 'in_progress' and ${attempts.lastSeenAt} < now() - interval '2 minutes')::int`,
    })
    .from(attempts)
  const [violations] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(attemptViolations)
    .where(gte(attemptViolations.at, since))

  return {
    at: new Date().toISOString(),
    active,
    feed,
    stats: {
      active: base?.active ?? 0,
      flagged: base?.flagged ?? 0,
      stale: base?.stale ?? 0,
      violations24h: violations?.n ?? 0,
    },
  }
}
