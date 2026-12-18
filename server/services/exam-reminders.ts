/**
 * Pengingat "ujian akan dibuka": dikirim ke peserta yang punya entitlement
 * aktif (dan lolos batasan kelas) sekitar 1 jam sebelum `scheduleStart`.
 * Selalu menulis notifikasi in-app, plus Web Push bila VAPID dikonfigurasi.
 */
import { and, eq, gt, inArray, lte } from 'drizzle-orm'
import { db } from '../db/client'
import {
  classExams,
  classMembers,
  entitlements,
  examReminders,
  exams,
  notifications,
  tenants,
  users,
} from '../db/schema'
import { newId } from '../lib/ids'
import { formatExamTime } from './exam-access'
import { sendPushToUsers } from './push'

export const EXAM_REMINDER_LEAD_MINUTES = 65
const WINDOW_MS = EXAM_REMINDER_LEAD_MINUTES * 60_000

/** True bila `start` berada di dalam jendela pengingat (now, now + 65 menit]. */
export function shouldRemindExamStart(start: Date | null, now = new Date(), leadMinutes = EXAM_REMINDER_LEAD_MINUTES) {
  if (!start) return false
  const diff = start.getTime() - now.getTime()
  return diff > 0 && diff <= leadMinutes * 60_000
}

export async function sendExamStartReminders(now = new Date()) {
  const until = new Date(now.getTime() + WINDOW_MS)
  const upcoming = await db
    .select({ exam: exams, tenant: tenants })
    .from(exams)
    .innerJoin(tenants, eq(tenants.id, exams.tenantId))
    .where(
      and(
        eq(exams.isActive, true),
        gt(exams.scheduleStart, now),
        lte(exams.scheduleStart, until),
      ),
    )
    .limit(50)

  let reminded = 0
  for (const { exam, tenant } of upcoming) {
    if (!shouldRemindExamStart(exam.scheduleStart, now)) continue

    // Peserta dengan entitlement aktif untuk ujian ini.
    const rows = await db
      .select({ userId: entitlements.userId })
      .from(entitlements)
      .innerJoin(users, eq(users.id, entitlements.userId))
      .where(
        and(
          eq(entitlements.tenantId, tenant.id),
          eq(entitlements.examId, exam.id),
          eq(entitlements.status, 'active'),
          gt(entitlements.expiresAt, now),
          eq(users.status, 'active'),
        ),
      )
    let userIds = [...new Set(rows.map((row) => row.userId))]
    if (!userIds.length) continue

    // Bila ujian dibatasi ke kelas tertentu, hanya anggota kelas itu.
    const restrictions = await db
      .select({ classId: classExams.classId })
      .from(classExams)
      .where(and(eq(classExams.tenantId, tenant.id), eq(classExams.examId, exam.id)))
    if (restrictions.length) {
      const members = await db
        .select({ userId: classMembers.userId })
        .from(classMembers)
        .where(
          and(
            eq(classMembers.tenantId, tenant.id),
            inArray(
              classMembers.classId,
              restrictions.map((row) => row.classId),
            ),
            inArray(classMembers.userId, userIds),
          ),
        )
      const allowed = new Set(members.map((row) => row.userId))
      userIds = userIds.filter((id) => allowed.has(id))
    }
    if (!userIds.length) continue

    // Klaim per (exam, user) supaya worker tidak mengirim dua kali.
    const claimed = await db
      .insert(examReminders)
      .values(
        userIds.map((userId) => ({
          id: newId('exr'),
          tenantId: tenant.id,
          examId: exam.id,
          userId,
        })),
      )
      .onConflictDoNothing({ target: [examReminders.examId, examReminders.userId] })
      .returning({ userId: examReminders.userId })
    if (!claimed.length) continue

    const startLabel = formatExamTime(exam.scheduleStart!)
    const title = 'Ujian segera dibuka'
    const body = `${exam.title} di ${tenant.name} dibuka ${startLabel}. Siapkan diri Anda.`
    for (let i = 0; i < claimed.length; i += 500) {
      const batch = claimed.slice(i, i + 500)
      await db.insert(notifications).values(
        batch.map((row) => ({
          id: newId('ntf'),
          tenantId: tenant.id,
          userId: row.userId,
          type: 'exam_reminder',
          title,
          body,
          href: `/${tenant.slug}/app`,
        })),
      )
    }
    void sendPushToUsers(
      claimed.map((row) => row.userId),
      { title, body, url: `/${tenant.slug}/app`, tag: `exam-${exam.id}` },
    ).catch(() => {})
    reminded += claimed.length
  }

  return { reminded, exams: upcoming.length }
}
