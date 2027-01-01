import { and, asc, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { config } from '../config'
import { db } from '../db/client'
import {
  answers as answersTable,
  attemptGroups,
  attemptItems,
  attempts,
  attemptViolations,
  attemptEvents,
  certificates,
  classExams,
  classMembers,
  notifications,
  partFamilies,
  supportMessages,
  supportTickets,
  entitlements,
  examTemplates,
  exams,
  orders,
  packages,
  questionBank,
  refundRequests,
  scoreBands,
  scoringProfiles,
  templateSections,
  tenants,
  uploads,
} from '../db/schema'
import { hmac, sha256 } from '../lib/crypto'
import { newId } from '../lib/ids'
import { buildKey, putObject, validateUpload } from '../lib/storage'
import type { AppEnv } from '../middleware/auth'
import { requireTenantMember } from '../middleware/auth'
import { rateLimit } from '../middleware/rate-limit'
import { clientIp } from '../lib/session'
import { resolveAffiliate } from '../services/affiliate'
import { tenantLeaderboard } from '../services/analytics'
import { getCertificateTemplate } from '../services/certificate-template'
import { issueCertificate } from '../services/certificate'
import { CORE_METHODS, createCharge, getProvider, fulfillOrder, type CoreMethod } from '../services/payment'
import { reconcileOrder } from '../services/reconcile'
import { PromoClaimError, claimPromo, normalizeCode, previewPromo } from '../services/promo'
import { qrDataUrl, verifyUrl } from '../services/qr'
import { buildAttempt } from '../services/randomizer'
import { formatScore, scoreAttempt, type ScoringBand } from '../services/scoring'
import { levelFor } from '../services/conversion'
import { notifyTenantStaff } from '../services/notifications'
import { listProctorUpdates } from '../services/proctoring'
import { autoGradeAttempt } from '../services/ai-autograde'
import { redeemVoucher } from '../services/vouchers'
import { checkExamAccess } from '../services/exam-access'
import { triggerWebhooks } from '../services/webhooks-out'
import { VIOLATION_LABEL, isBelowPassing, isMajorViolation, resolveExamPolicy } from '../../shared/types'
import { gradeObjective } from '../../shared/questions'

export const studentRoutes = new Hono<AppEnv>()

studentRoutes.use('*', requireTenantMember)

// Checkout is the money surface — a tight per-IP budget stops card-testing and
// invoice spam. Starting an attempt and submitting are also guarded so a script
// can't burn through a tenant's question bank or hammer the grader. Reads are
// excluded: a student refreshing their order list must not spend the write budget.
studentRoutes.use('/orders', rateLimit({ kind: 'PAYMENT', scope: 'student:orders', methods: ['POST'] }))
// Rekonsiliasi memanggil Midtrans, jadi ia memakai anggaran pembayaran yang sama
// agar tidak bisa dipakai sebagai alat membombardir API mereka.
studentRoutes.use('/orders/:id/reconcile', rateLimit({ kind: 'PAYMENT', scope: 'student:reconcile', methods: ['POST'] }))
studentRoutes.use('/attempts', rateLimit({ kind: 'STRICT', scope: 'student:attempts', methods: ['POST'] }))
studentRoutes.use('/attempts/:id/submit', rateLimit({ kind: 'STRICT', scope: 'student:submit', methods: ['POST'] }))
// Review is a read the student owns — the budget is there to bound load, not to
// hide anything, so it gets the general allowance rather than the strict one.
studentRoutes.use('/results/:id/review', rateLimit({ kind: 'DEFAULT', scope: 'student:review' }))
studentRoutes.use('/vouchers/redeem', rateLimit({ kind: 'STRICT', scope: 'student:voucher' }))
studentRoutes.use('/practice/answer', rateLimit({ kind: 'DEFAULT', scope: 'student:practice' }))
studentRoutes.use('/uploads', rateLimit({ kind: 'STRICT', scope: 'student:uploads', methods: ['POST'] }))

const GRACE_MS = 30_000

/* ----------------------- unggah audio speaking ----------------------- */

studentRoutes.post('/uploads', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const body = await c.req.parseBody()
  const file = body.file
  if (!(file instanceof File)) return c.json({ error: 'File tidak ditemukan' }, 400)
  if (!file.type.startsWith('audio/')) {
    return c.json({ error: 'Hanya berkas audio yang diizinkan untuk jawaban speaking.' }, 422)
  }
  const invalid = validateUpload(file.type, file.size)
  if (invalid) return c.json({ error: invalid }, 422)

  const key = buildKey(tenant.id, file.type, file.name)
  const stored = await putObject({
    key,
    body: await file.arrayBuffer(),
    mime: file.type,
    size: file.size,
  })
  await db.insert(uploads).values({
    id: newId('upl'),
    tenantId: tenant.id,
    provider: stored.provider,
    bucket: stored.bucket,
    key: stored.key,
    url: stored.url,
    mime: stored.mime,
    size: stored.size,
    uploadedBy: user.id,
  })
  return c.json({ url: stored.url, key: stored.key, provider: stored.provider }, 201)
})

/* --------------------------- mode latihan --------------------------- */

async function hasActiveEntitlement(tenantId: string, userId: string) {
  const [row] = await db
    .select({ id: entitlements.id })
    .from(entitlements)
    .where(
      and(
        eq(entitlements.tenantId, tenantId),
        eq(entitlements.userId, userId),
        eq(entitlements.status, 'active'),
        gt(entitlements.expiresAt, new Date()),
      ),
    )
    .limit(1)
  return Boolean(row)
}

studentRoutes.get('/practice/sets', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  if (!(await hasActiveEntitlement(tenant.id, user.id))) {
    return c.json({ error: 'Mode latihan tersedia setelah Anda memiliki paket aktif.' }, 403)
  }
  const rows = await db
    .select({
      id: partFamilies.id,
      code: partFamilies.code,
      name: partFamilies.name,
      skill: partFamilies.skill,
      examType: partFamilies.examType,
      questionCount: sql<number>`count(${questionBank.id}) filter (where ${questionBank.status} = 'active')::int`,
    })
    .from(partFamilies)
    .leftJoin(questionBank, eq(questionBank.familyId, partFamilies.id))
    .groupBy(partFamilies.id, partFamilies.code, partFamilies.name, partFamilies.skill, partFamilies.examType)
    .orderBy(asc(partFamilies.examType), asc(partFamilies.skill), asc(partFamilies.code))
  return c.json({ sets: rows.filter((row) => row.questionCount > 0) })
})

studentRoutes.get('/practice/questions', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  if (!(await hasActiveEntitlement(tenant.id, user.id))) {
    return c.json({ error: 'Mode latihan tersedia setelah Anda memiliki paket aktif.' }, 403)
  }
  const familyId = c.req.query('familyId') ?? ''
  if (!familyId) return c.json({ error: 'familyId wajib diisi' }, 400)
  const limit = Math.min(20, Math.max(5, Number(c.req.query('limit')) || 10))
  const [family] = await db.select().from(partFamilies).where(eq(partFamilies.id, familyId)).limit(1)
  if (!family) return c.json({ error: 'Set latihan tidak ditemukan' }, 404)

  const rows = await db
    .select()
    .from(questionBank)
    .where(and(eq(questionBank.familyId, familyId), eq(questionBank.status, 'active')))
    .orderBy(sql`random()`)
    .limit(limit)
  return c.json({
    family: { id: family.id, code: family.code, name: family.name, skill: family.skill, examType: family.examType },
    questions: rows.map((q) => ({
      id: q.id,
      type: q.type,
      stem: q.stem,
      options: q.optionsJson,
      extra: q.extraJson ?? null,
      audioUrl: q.audioUrl,
      imageUrl: q.imageUrl,
      difficulty: q.difficulty,
    })),
  })
})

studentRoutes.post('/practice/answer', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  if (!(await hasActiveEntitlement(tenant.id, user.id))) {
    return c.json({ error: 'Mode latihan tersedia setelah Anda memiliki paket aktif.' }, 403)
  }
  const body = z
    .object({
      questionId: z.string().min(3),
      selected: z.array(z.string().max(24)).max(20).default([]),
      blanks: z.array(z.string().max(200)).max(20).optional(),
    })
    .parse(await c.req.json())
  const [q] = await db
    .select()
    .from(questionBank)
    .where(and(eq(questionBank.id, body.questionId), eq(questionBank.status, 'active')))
    .limit(1)
  if (!q) return c.json({ error: 'Soal tidak ditemukan' }, 404)

  const correctKeys = q.correctJson ?? []
  const isCorrect = gradeObjective(q.type, q, { selected: body.selected, blanks: body.blanks })
  return c.json({
    correct: isCorrect,
    correctKeys,
    explanation: q.explanation ?? null,
  })
})

/** Tukar kode voucher akses menjadi entitlement paket. */
studentRoutes.post('/vouchers/redeem', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const body = z.object({ code: z.string().min(3).max(40) }).parse(await c.req.json())
  const result = await redeemVoucher({ tenantId: tenant.id, userId: user.id, code: body.code })
  if (!result.ok) return c.json({ error: result.error }, 400)
  return c.json({
    ok: true,
    packageName: result.packageName,
    entitlement: {
      id: result.entitlement.id,
      examId: result.entitlement.examId,
      attemptsTotal: result.entitlement.attemptsTotal,
      expiresAt: result.entitlement.expiresAt,
    },
  })
})

studentRoutes.get('/catalog', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!

  const rows = await db
    .select({ pkg: packages, exam: exams })
    .from(packages)
    .innerJoin(exams, eq(exams.id, packages.examId))
    .where(and(eq(packages.tenantId, tenant.id), eq(packages.isActive, true)))
    .orderBy(asc(packages.sort), asc(packages.priceIdr))

  const ents = await db
    .select()
    .from(entitlements)
    .where(and(eq(entitlements.userId, user.id), eq(entitlements.tenantId, tenant.id)))
    .orderBy(desc(entitlements.createdAt))

  const examRows = await db
    .select({
      id: exams.id,
      title: exams.title,
      accessToken: exams.accessToken,
      scheduleStart: exams.scheduleStart,
      scheduleEnd: exams.scheduleEnd,
      isActive: exams.isActive,
    })
    .from(exams)
    .where(eq(exams.tenantId, tenant.id))
  const examMap = new Map(examRows.map((exam) => [exam.id, exam]))

  return c.json({
    packages: rows.map(({ pkg, exam }) => ({
      id: pkg.id,
      name: pkg.name,
      examId: pkg.examId,
      examType: pkg.examType,
      examTitle: exam.title,
      description: pkg.description,
      priceIdr: pkg.priceIdr,
      durationDays: pkg.durationDays,
      attemptLimit: pkg.attemptLimit,
      features: pkg.featuresJson,
    })),
    entitlements: ents.map((e) => {
      const exam = examMap.get(e.examId)
      return {
        id: e.id,
        examId: e.examId,
        examType: e.examType,
        attemptsTotal: e.attemptsTotal,
        attemptsUsed: e.attemptsUsed,
        expiresAt: e.expiresAt,
        status: e.status,
        examTitle: exam?.title ?? null,
        requiresToken: Boolean(exam?.accessToken),
        scheduleStart: exam?.scheduleStart ?? null,
        scheduleEnd: exam?.scheduleEnd ?? null,
        examActive: exam?.isActive ?? false,
      }
    }),
  })
})

studentRoutes.get('/leaderboard', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const examId = c.req.query('examId') || undefined
  const limit = Math.min(100, Math.max(1, Number(c.req.query('limit')) || 20))
  return c.json(await tenantLeaderboard(tenant.id, user.id, examId, limit))
})

studentRoutes.get('/attempts', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const rows = await db
    .select({ attempt: attempts, exam: exams })
    .from(attempts)
    .innerJoin(exams, eq(exams.id, attempts.examId))
    .where(and(eq(attempts.userId, user.id), eq(attempts.tenantId, tenant.id)))
    .orderBy(desc(attempts.startedAt))
    .limit(50)

  return c.json({
    attempts: rows.map(({ attempt, exam }) => ({
      id: attempt.id,
      examTitle: exam.title,
      examType: exam.examType,
      status: attempt.status,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
      totalScore: attempt.totalScore,
      band: attempt.band,
      flagged: attempt.flagged,
      integrityScore: attempt.integrityScore,
    })),
  })
})

studentRoutes.post('/attempts', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const body = z
    .object({
      examId: z.string().min(3),
      deviceFingerprint: z.string().max(120).optional(),
      accessToken: z.string().max(40).optional(),
    })
    .parse(await c.req.json())

  const [exam] = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, body.examId), eq(exams.tenantId, tenant.id), eq(exams.isActive, true)))
    .limit(1)
  if (!exam) return c.json({ error: 'Ujian tidak tersedia' }, 404)

  const running = await db
    .select()
    .from(attempts)
    .where(
      and(
        eq(attempts.userId, user.id),
        eq(attempts.examId, exam.id),
        eq(attempts.status, 'in_progress'),
      ),
    )
    .limit(1)
  if (running[0]) return c.json(await attemptPayload(running[0], true))

  const now = new Date()
  const access = checkExamAccess(exam, { now, accessToken: body.accessToken })
  if (!access.ok) {
    const extra = access.code === 'not_open' && exam.scheduleStart ? { opensAt: exam.scheduleStart.toISOString() } : {}
    return c.json({ error: access.error, code: access.code, ...extra }, 403)
  }
  const policy = resolveExamPolicy(exam.settingsJson)

  // Ruang tunggu: batasi jumlah peserta yang mengerjakan ujian ini bersamaan.
  if (policy.maxConcurrent > 0) {
    const [activeRow] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(attempts)
      .where(
        and(
          eq(attempts.tenantId, tenant.id),
          eq(attempts.examId, exam.id),
          eq(attempts.status, 'in_progress'),
        ),
      )
    const activeCount = activeRow?.n ?? 0
    if (activeCount >= policy.maxConcurrent) {
      return c.json(
        {
          error: 'Ruang ujian sedang penuh. Anda berada di ruang tunggu dan akan dicoba lagi otomatis.',
          code: 'waiting_room',
          active: activeCount,
          capacity: policy.maxConcurrent,
          retryAfterSec: 10,
        },
        429,
      )
    }
  }

  // Ujian yang ditugaskan ke kelas tertentu hanya boleh dikerjakan anggota kelas itu.
  const restrictions = await db
    .select({ classId: classExams.classId })
    .from(classExams)
    .where(and(eq(classExams.tenantId, tenant.id), eq(classExams.examId, exam.id)))
  if (restrictions.length) {
    const [member] = await db
      .select({ id: classMembers.id })
      .from(classMembers)
      .where(
        and(
          eq(classMembers.tenantId, tenant.id),
          eq(classMembers.userId, user.id),
          inArray(
            classMembers.classId,
            restrictions.map((row) => row.classId),
          ),
        ),
      )
      .limit(1)
    if (!member) {
      return c.json({ error: 'Ujian ini hanya dapat dikerjakan peserta kelas yang ditentukan.' }, 403)
    }
  }

  const activeEntitlements = await db
    .select()
    .from(entitlements)
    .where(
      and(
        eq(entitlements.userId, user.id),
        eq(entitlements.examId, exam.id),
        eq(entitlements.status, 'active'),
      ),
    )
    .orderBy(asc(entitlements.expiresAt))

  if (!activeEntitlements.length) return c.json({ error: 'Anda belum memiliki paket aktif untuk ujian ini' }, 403)

  const usable = activeEntitlements.find(
    (row) => row.expiresAt.getTime() >= now.getTime() && row.attemptsUsed < row.attemptsTotal,
  )

  if (!usable) {
    const expired = activeEntitlements.every((row) => row.expiresAt.getTime() < now.getTime())
    if (expired) {
      await db
        .update(entitlements)
        .set({ status: 'expired' })
        .where(inArray(entitlements.id, activeEntitlements.map((row) => row.id)))
      return c.json({ error: 'Masa berlaku paket sudah habis' }, 403)
    }
    return c.json({ error: 'Kuota percobaan paket sudah habis' }, 403)
  }

  const ent = usable

  const attemptId = newId('att')
  const seed = sha256(`${attemptId}:${config.sessionSecret}`)
  const served = await buildAttempt({
    templateId: exam.templateVersionId,
    seed,
    userId: user.id,
    examType: exam.examType,
  })

  const deadline = new Date(now.getTime() + served.durationMin * 60_000)

  await db.transaction(async (tx) => {
    await tx.insert(attempts).values({
      id: attemptId,
      tenantId: tenant.id,
      userId: user.id,
      examId: exam.id,
      templateVersionId: exam.templateVersionId,
      entitlementId: ent.id,
      status: 'in_progress',
      attemptToken: hmac(config.sessionSecret, `${attemptId}:${user.id}`).slice(0, 40),
      randomSeed: seed,
      blueprintJson: served.blueprint,
      startedAt: now,
      deadlineAt: deadline,
      lastSeenAt: now,
      ip: clientIp(c),
      userAgent: c.req.header('user-agent') ?? null,
      deviceFingerprint: body.deviceFingerprint ?? null,
    })
    await tx.insert(attemptEvents).values({
      id: newId('aev'),
      attemptId,
      type: 'started',
      payloadJson: { ip: clientIp(c) },
    })

    if (served.groups.length) {
      await tx.insert(attemptGroups).values(
        served.groups.map((g) => ({
          id: g.id,
          attemptId,
          templatePartId: g.templatePartId,
          groupId: g.groupId,
          position: g.position,
          title: g.title,
          body: g.body,
          audioUrl: g.audioUrl,
          imageUrl: g.imageUrl,
        })),
      )
    }

    await tx.insert(attemptItems).values(
      served.items.map((i) => ({
        id: i.id,
        attemptId,
        templatePartId: i.templatePartId,
        groupId: i.groupId,
        questionId: i.questionId,
        position: i.position,
        groupPosition: i.groupPosition,
        optionOrderJson: i.optionOrder,
        pointsSnapshot: i.points,
      })),
    )

    await tx
      .update(entitlements)
      .set({ attemptsUsed: sql`${entitlements.attemptsUsed} + 1` })
      .where(eq(entitlements.id, ent.id))
  })

  const [created] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1)
  return c.json(await attemptPayload(created, true), 201)
})

studentRoutes.get('/attempts/:id', async (c) => {
  const attempt = await ownedAttempt(c.req.param('id'), c)
  if (!attempt) return c.json({ error: 'Attempt tidak ditemukan' }, 404)
  return c.json(await attemptPayload(attempt, true))
})

/**
 * Polling ringan untuk layar ujian: deadline terbaru (bisa diperpanjang pengawas)
 * dan pesan dari pengawas. Dipakai ExamRunner tiap 15 detik.
 */
studentRoutes.get('/attempts/:id/live', async (c) => {
  const attempt = await ownedAttempt(c.req.param('id'), c)
  if (!attempt) return c.json({ error: 'Attempt tidak ditemukan' }, 404)
  const updates = await listProctorUpdates(attempt.id)
  if (!updates) return c.json({ error: 'Attempt tidak ditemukan' }, 404)
  return c.json(updates)
})

studentRoutes.patch('/attempts/:id/answers', async (c) => {
  const attempt = await ownedAttempt(c.req.param('id'), c)
  if (!attempt) return c.json({ error: 'Attempt tidak ditemukan' }, 404)
  if (attempt.status !== 'in_progress') return c.json({ error: 'Ujian sudah dikumpulkan' }, 409)

  const body = z
    .object({
      token: z.string().min(6),
      rev: z.number().int().nonnegative().default(1),
      deviceFingerprint: z.string().max(120).optional(),
      answers: z
        .array(
          z.object({
            itemId: z.string(),
            selected: z.array(z.string().max(24)).max(20).optional(),
            blanks: z.array(z.string().max(200)).max(20).optional(),
            text: z.string().max(8000).optional(),
            audioUrl: z.string().max(600).optional(),
          }),
        )
        .max(300),
    })
    .parse(await c.req.json())

  if (body.token !== attempt.attemptToken) return c.json({ error: 'Sesi ujian tidak valid' }, 409)
  if (attempt.pausedAt) return c.json({ error: 'Ujian sedang dijeda oleh pengawas', paused: true }, 423)

  // Kunci perangkat: bila kebijakan ujian mengaktifkan lockDevice, attempt hanya
  // menerima jawaban dari perangkat yang sama (atau yang terakhir direset pengawas).
  const [examRow] = await db
    .select({ settingsJson: exams.settingsJson })
    .from(exams)
    .where(eq(exams.id, attempt.examId))
    .limit(1)
  const devicePolicy = resolveExamPolicy(examRow?.settingsJson)
  if (devicePolicy.lockDevice) {
    const fingerprint = body.deviceFingerprint?.trim() || null
    if (attempt.deviceFingerprint && fingerprint !== attempt.deviceFingerprint) {
      return c.json(
        {
          error: 'Ujian ini terikat pada perangkat lain. Minta pengawas mereset perangkat untuk melanjutkan.',
          code: 'device_mismatch',
        },
        409,
      )
    }
    if (!attempt.deviceFingerprint && fingerprint) {
      await db.update(attempts).set({ deviceFingerprint: fingerprint }).where(eq(attempts.id, attempt.id))
    }
  }

  if (Date.now() > attempt.deadlineAt.getTime() + GRACE_MS) {
    await finalizeAttempt(attempt.id)
    return c.json({ error: 'Waktu ujian habis', autoSubmitted: true }, 409)
  }

  const items = await db
    .select({ id: attemptItems.id, questionId: attemptItems.questionId })
    .from(attemptItems)
    .where(eq(attemptItems.attemptId, attempt.id))
  const itemMap = new Map(items.map((i) => [i.id, i.questionId]))

  await db.transaction(async (tx) => {
    for (const row of body.answers) {
      const questionId = itemMap.get(row.itemId)
      if (!questionId) continue
      const response = row.audioUrl
        ? { text: row.text ?? '', audioUrl: row.audioUrl }
        : row.blanks != null
          ? { blanks: row.blanks }
          : row.text != null
            ? { text: row.text }
            : { selected: row.selected ?? [] }
      await tx
        .insert(answersTable)
        .values({
          id: newId('ans'),
          attemptId: attempt.id,
          attemptItemId: row.itemId,
          questionId,
          responseJson: response,
          rev: body.rev,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: answersTable.attemptItemId,
          set: {
            responseJson: response,
            rev: body.rev,
            updatedAt: new Date(),
          },
        })
    }
    await tx.update(attempts).set({ lastSeenAt: new Date() }).where(eq(attempts.id, attempt.id))
  })

  return c.json({ ok: true, saved: body.answers.length, serverTime: new Date().toISOString() })
})

studentRoutes.post('/attempts/:id/violations', async (c) => {
  const tenant = c.get('tenant')!
  const attempt = await ownedAttempt(c.req.param('id'), c)
  if (!attempt) return c.json({ error: 'Attempt tidak ditemukan' }, 404)

  const body = z
    .object({
      token: z.string().min(6),
      type: z.string().min(3),
      meta: z.record(z.any()).optional(),
    })
    .parse(await c.req.json())

  if (body.token !== attempt.attemptToken) return c.json({ error: 'Sesi ujian tidak valid' }, 409)
  if (attempt.status !== 'in_progress') return c.json({ ok: true, closed: true })

  const severity = isMajorViolation(body.type) ? 'major' : 'minor'
  await db.insert(attemptViolations).values({
    id: newId('vio'),
    attemptId: attempt.id,
    type: body.type,
    severity,
    metaJson: body.meta ?? null,
    ip: clientIp(c),
    userAgent: c.req.header('user-agent') ?? null,
  })
  // Feed monitoring memakai attemptEvents. Tanpa ini SSE hanya punya jumlah
  // pelanggaran, bukan urutan kejadian yang bisa ditelusuri admin.
  await db.insert(attemptEvents).values({
    id: newId('aev'),
    attemptId: attempt.id,
    type: `violation:${body.type}`,
    payloadJson: { severity, meta: body.meta ?? null, ip: clientIp(c) },
  })

  const rows = await db
    .select({ type: attemptViolations.type, severity: attemptViolations.severity })
    .from(attemptViolations)
    .where(eq(attemptViolations.attemptId, attempt.id))

  const majors = rows.filter((r) => r.severity === 'major').length
  const minors = rows.length - majors
  const integrity = Math.max(0, 100 - majors * 8 - minors * 2)

  const [exam] = await db.select().from(exams).where(eq(exams.id, attempt.examId)).limit(1)
  const [template] = exam
    ? await db
        .select()
        .from(examTemplates)
        .where(eq(examTemplates.id, exam.templateVersionId))
        .limit(1)
    : [null]
  const maxViolations = resolveExamPolicy(exam?.settingsJson, template?.settingsJson).maxViolations

  const flagged = majors >= maxViolations
  await db
    .update(attempts)
    .set({
      integrityScore: integrity,
      flagged: flagged || attempt.flagged,
      flagReasons: Array.from(new Set([...(attempt.flagReasons ?? []), ...(flagged ? ['violation_threshold'] : [])])),
    })
    .where(eq(attempts.id, attempt.id))

  if (flagged) {
    void triggerWebhooks(tenant.id, 'attempt.flagged', {
      attemptId: attempt.id,
      examId: attempt.examId,
      userId: attempt.userId,
      majors,
      minors,
      integrityScore: integrity,
    }).catch(() => {})
    await finalizeAttempt(attempt.id)
    return c.json({ integrityScore: integrity, flagged: true, autoSubmitted: true, majors, minors, maxViolations })
  }

  return c.json({ integrityScore: integrity, flagged: attempt.flagged, autoSubmitted: false, majors, minors, maxViolations })
})

studentRoutes.post('/attempts/:id/submit', async (c) => {
  const attempt = await ownedAttempt(c.req.param('id'), c)
  if (!attempt) return c.json({ error: 'Attempt tidak ditemukan' }, 404)
  if (attempt.status !== 'in_progress') {
    return c.json({ ok: true, alreadySubmitted: true, result: await resultPayload(attempt.id) })
  }
  const body = z.object({ token: z.string().min(6) }).parse(await c.req.json().catch(() => ({})))
  if (body.token !== attempt.attemptToken) return c.json({ error: 'Sesi ujian tidak valid' }, 409)

  await db.insert(attemptEvents).values({
    id: newId('aev'),
    attemptId: attempt.id,
    type: 'submitted',
    payloadJson: { source: 'student' },
  })
  const result = await finalizeAttempt(attempt.id)
  return c.json({ ok: true, result })
})

studentRoutes.get('/results/:id', async (c) => {
  const attempt = await ownedAttempt(c.req.param('id'), c)
  if (!attempt) return c.json({ error: 'Attempt tidak ditemukan' }, 404)
  return c.json(await resultPayload(attempt.id))
})

/** Review jawaban setelah ujian selesai — benar/salah + pembahasan. */
studentRoutes.get('/results/:id/review', async (c) => {
  const attempt = await ownedAttempt(c.req.param('id'), c)
  if (!attempt) return c.json({ error: 'Attempt tidak ditemukan' }, 404)
  if (attempt.status === 'in_progress') {
    return c.json({ error: 'Ujian belum dikumpulkan' }, 409)
  }

  const rows = await db
    .select({ item: attemptItems, answer: answersTable, question: questionBank })
    .from(attemptItems)
    .leftJoin(answersTable, eq(answersTable.attemptItemId, attemptItems.id))
    .innerJoin(questionBank, eq(questionBank.id, attemptItems.questionId))
    .where(eq(attemptItems.attemptId, attempt.id))
    .orderBy(asc(attemptItems.position))

  const blueprint = attempt.blueprintJson as any
  const partMeta = new Map<string, { code: string; name: string; skill: string }>()
  for (const section of blueprint?.sections ?? []) {
    for (const part of section.parts ?? []) {
      partMeta.set(part.id, { code: part.code, name: part.name, skill: section.skill })
    }
  }

  return c.json({
    attempt: {
      id: attempt.id,
      status: attempt.status,
      totalScore: attempt.totalScore,
      band: attempt.band,
      examType: blueprint?.examType ?? null,
    },
    items: rows.map(({ item, answer, question }) => {
      const optionOrder = (item.optionOrderJson as string[] | null) ?? (question.optionsJson ?? []).map((o) => o.key)
      const optionText = new Map((question.optionsJson ?? []).map((o) => [o.key, o.text]))
      const response = (answer?.responseJson as any) ?? null
      const selected: string[] = response?.selected ?? []
      const correct = (question.correctJson as string[] | null) ?? []

      return {
        id: item.id,
        position: item.position,
        partId: item.templatePartId,
        partCode: partMeta.get(item.templatePartId)?.code ?? '',
        partName: partMeta.get(item.templatePartId)?.name ?? '',
        skill: partMeta.get(item.templatePartId)?.skill ?? '',
        type: question.type,
        stem: question.stem,
        audioUrl: question.audioUrl,
        imageUrl: question.imageUrl,
        groupTitle: null,
        options: optionOrder.map((key) => ({ key, text: optionText.get(key) ?? '' })),
        extra: question.extraJson ?? null,
        selected,
        blanks: response?.blanks ?? null,
        correct,
        isCorrect: answer?.isCorrect ?? null,
        scoreRaw: answer?.scoreRaw ?? null,
        text: response?.text ?? null,
        explanation: question.explanation,
      }
    }),
  })
})

studentRoutes.get('/certificate/:serial', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const [row] = await db
    .select()
    .from(certificates)
    .where(and(eq(certificates.serial, c.req.param('serial')), eq(certificates.tenantId, tenant.id)))
    .limit(1)
  if (!row) return c.json({ error: 'Sertifikat tidak ditemukan' }, 404)

  const [attempt] = await db.select().from(attempts).where(eq(attempts.id, row.attemptId)).limit(1)
  if (!attempt || (attempt.userId !== user.id && !user.isSuperadmin)) {
    return c.json({ error: 'Sertifikat bukan milik Anda' }, 403)
  }

  return c.json({
    certificate: row,
    qr: await qrDataUrl(verifyUrl(row.verifyCode)),
    verifyUrl: verifyUrl(row.verifyCode),
    tenant: { name: tenant.name, logoUrl: tenant.logoUrl, brand: tenant.brandJson },
    certificateTemplate: (await getCertificateTemplate(tenant.id)).template,
  })
})

/* ----------------------------- pesanan ----------------------------- */

studentRoutes.post('/orders', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const body = z
    .object({
      packageId: z.string().min(3),
      newOrder: z.boolean().optional(),
      method: z.string().optional(),
      promoCode: z.string().max(24).optional(),
      affiliateCode: z.string().max(24).optional(),
    })
    .parse(await c.req.json())

  const [pkg] = await db
    .select()
    .from(packages)
    .where(and(eq(packages.id, body.packageId), eq(packages.tenantId, tenant.id), eq(packages.isActive, true)))
    .limit(1)
  if (!pkg) return c.json({ error: 'Paket tidak ditemukan' }, 404)

  const provider = getProvider()
  const requestedPromo = body.promoCode ? normalizeCode(body.promoCode) : null

  // Pakai ulang pesanan yang masih pending. Tanpa ini, menutup popup lalu
  // menekan "Beli paket" lagi akan membuat transaksi kedua untuk paket yang
  // sama — dan komisi tercatat dua kali untuk satu pembayaran.
  if (!body.newOrder) {
    const [existing] = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.userId, user.id),
          eq(orders.tenantId, tenant.id),
          eq(orders.packageId, pkg.id),
          eq(orders.status, 'pending'),
          gt(orders.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(orders.createdAt))
      .limit(1)

    if (existing?.providerRef) {
      // Jangan pakai ulang pesanan Snap kalau pembeli sekarang memilih VA/QRIS,
      // atau sebaliknya — instruksinya berbeda dan akan menyesatkan.
      const requestedMethod = body.method ?? 'snap'
      const existingMethod = (existing.instructions as any)?.method ?? 'snap'
      if (requestedMethod !== existingMethod || (existing.promoCode ?? null) !== requestedPromo) {
        // Tandai yang lama selesai supaya tidak menumpuk sebagai pending.
        await db
          .update(orders)
          .set({ status: 'expired' })
          .where(and(eq(orders.id, existing.id), eq(orders.status, 'pending')))
      } else {
        // Rapikan sisa duplikat: hanya satu pesanan pending yang boleh hidup per
        // paket. Tanpa ini, klik "Beli paket" berkali-kali meninggalkan tumpukan
        // tagihan yang sama di dashboard siswa dan di laporan reseller.
        await db
          .update(orders)
          .set({ status: 'expired' })
          .where(
            and(
              eq(orders.userId, user.id),
              eq(orders.tenantId, tenant.id),
              eq(orders.packageId, pkg.id),
              eq(orders.status, 'pending'),
              ne(orders.id, existing.id),
            ),
          )

        const existingMethod = (existing.instructions as any)?.method
        return c.json({
          order: {
            id: existing.id,
            invoiceNo: existing.invoiceNo,
            amountIdr: existing.amountIdr,
            discountIdr: existing.discountIdr,
            promoCode: existing.promoCode,
            status: existing.status,
            provider: existing.provider,
          },
          mode: existingMethod
            ? (CORE_METHODS[existingMethod as CoreMethod]?.mode ?? 'embed')
            : existing.provider === 'midtrans'
              ? 'embed'
              : 'redirect',
          method: existingMethod ?? 'snap',
          redirectUrl: existing.redirectUrl,
          embedToken: existingMethod ? null : existing.providerRef,
          instructions: existing.instructions ?? null,
          reused: true,
        })
      }
    }
  }

  let discountIdr = 0
  if (requestedPromo) {
    const check = await previewPromo(tenant.id, requestedPromo, pkg.priceIdr)
    if (!check.ok) return c.json({ error: check.error }, 400)
    discountIdr = check.discountIdr
  }
  const amountIdr = pkg.priceIdr - discountIdr
  const affiliate = body.affiliateCode
    ? await resolveAffiliate(tenant.id, body.affiliateCode)
    : null

  const commissionBps = tenant.commissionBps
  const commissionIdr = Math.round((amountIdr * commissionBps) / 10000)
  const resellerNetIdr = amountIdr - commissionIdr
  const orderId = newId('ord')
  const invoiceNo = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${orderId.slice(-6).toUpperCase()}`

  try {
    await db.transaction(async (tx) => {
      await tx.insert(orders).values({
        id: orderId,
        invoiceNo,
        tenantId: tenant.id,
        userId: user.id,
        packageId: pkg.id,
        amountIdr,
        discountIdr,
        promoCode: requestedPromo,
        affiliateId: affiliate?.id ?? null,
        commissionBps,
        commissionIdr,
        resellerNetIdr,
        status: 'pending',
        provider: provider.name,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
      if (requestedPromo) {
        const claim = await claimPromo(tx, {
          tenantId: tenant.id,
          code: requestedPromo,
          amountIdr: pkg.priceIdr,
          userId: user.id,
          orderId,
        })
        if (!claim.ok) throw new PromoClaimError(claim.error)
      }
    })
  } catch (error) {
    if (error instanceof PromoClaimError) return c.json({ error: error.message }, 409)
    throw error
  }

  const charge = await createCharge(
    {
      orderId,
      invoiceNo,
      amountIdr,
      customerName: user.name,
      customerEmail: user.email,
      description: `${pkg.name} — ${tenant.name}`,
    },
    body.method,
  )

  await db
    .update(orders)
    .set({
      providerRef: charge.providerRef,
      redirectUrl: charge.redirectUrl,
      instructions: charge.instructions as Record<string, any> | null,
    })
    .where(eq(orders.id, orderId))

  if (charge.status === 'paid') await fulfillOrder(orderId)

  return c.json({
    order: { id: orderId, invoiceNo, amountIdr, discountIdr, promoCode: requestedPromo, status: charge.status, provider: provider.name },
    mode: charge.mode,
    method: body.method ?? 'snap',
    redirectUrl: charge.redirectUrl,
    embedToken: charge.embedToken ?? null,
    instructions: charge.instructions ?? null,
    reused: false,
  }, 201)
})

/**
 * Cek status satu pesanan. Dipakai polling di dashboard: cukup ringan, tidak
 * menyentuh katalog atau daftar attempt.
 */
studentRoutes.get('/orders/:id', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const [order] = await db
    .select()
    .from(orders)
    .where(
      and(eq(orders.id, c.req.param('id')), eq(orders.userId, user.id), eq(orders.tenantId, tenant.id)),
    )
    .limit(1)
  if (!order) return c.json({ error: 'Pesanan tidak ditemukan' }, 404)
  return c.json({
    id: order.id,
    invoiceNo: order.invoiceNo,
    status: order.status,
    amountIdr: order.amountIdr,
    discountIdr: order.discountIdr,
    promoCode: order.promoCode,
    expiresAt: order.expiresAt,
    method: (order.instructions as any)?.method ?? 'snap',
    redirectUrl: order.redirectUrl,
    embedToken:
      order.status === 'pending' && order.provider === 'midtrans' && !(order.instructions as any)?.method
        ? order.providerRef
        : null,
    instructions: order.instructions ?? null,
  })
})

/**
 * "Saya sudah bayar" — tanya Midtrans langsung, jangan menunggu webhook.
 * Aman dipanggil berkali-kali: `fulfillOrder` idempoten dan rekonsiliasi tidak
 * pernah menurunkan status yang sudah lunas.
 */
studentRoutes.post('/orders/:id/reconcile', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const [order] = await db
    .select({ id: orders.id, status: orders.status })
    .from(orders)
    .where(
      and(eq(orders.id, c.req.param('id')), eq(orders.userId, user.id), eq(orders.tenantId, tenant.id)),
    )
    .limit(1)
  if (!order) return c.json({ error: 'Pesanan tidak ditemukan' }, 404)

  const result = await reconcileOrder(order.id)
  return c.json({ ...result, status: result.outcome })
})

studentRoutes.post('/orders/:id/mock-pay', async (c) => {
  if (config.paymentProvider !== 'mock') return c.json({ error: 'Tidak tersedia' }, 404)
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, c.req.param('id')), eq(orders.userId, user.id), eq(orders.tenantId, tenant.id)))
    .limit(1)
  if (!order) return c.json({ error: 'Pesanan tidak ditemukan' }, 404)
  await fulfillOrder(order.id)
  return c.json({ ok: true })
})

studentRoutes.get('/orders', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const rows = await db
    .select({ order: orders, pkg: packages })
    .from(orders)
    .innerJoin(packages, eq(packages.id, orders.packageId))
    .where(and(eq(orders.userId, user.id), eq(orders.tenantId, tenant.id)))
    .orderBy(desc(orders.createdAt))
  return c.json({
    orders: rows.map(({ order, pkg }) => ({
      id: order.id,
      invoiceNo: order.invoiceNo,
      packageId: order.packageId,
      packageName: pkg.name,
      amountIdr: order.amountIdr,
      discountIdr: order.discountIdr,
      promoCode: order.promoCode,
      status: order.status,
      redirectUrl: order.redirectUrl,
      // Token Snap hanya berguna selama pesanan masih bisa dibayar, dan hanya
      // untuk pemilik pesanan itu sendiri (query di atas sudah memfilter userId).
      embedToken:
        order.status === 'pending' && order.provider === 'midtrans' && !(order.instructions as any)?.method
          ? order.providerRef
          : null,
      method: (order.instructions as any)?.method ?? 'snap',
      instructions: order.instructions ?? null,
      expiresAt: order.expiresAt,
      createdAt: order.createdAt,
    })),
  })
})

/* --------------------------- permintaan refund --------------------------- */

studentRoutes.get('/refunds', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const rows = await db
    .select({ request: refundRequests, invoiceNo: orders.invoiceNo, amountIdr: orders.amountIdr })
    .from(refundRequests)
    .innerJoin(orders, eq(orders.id, refundRequests.orderId))
    .where(and(eq(refundRequests.tenantId, tenant.id), eq(refundRequests.userId, user.id)))
    .orderBy(desc(refundRequests.createdAt))
    .limit(50)
  return c.json({
    refunds: rows.map(({ request, invoiceNo, amountIdr }) => ({
      id: request.id,
      orderId: request.orderId,
      invoiceNo,
      amountIdr,
      reason: request.reason,
      status: request.status,
      reviewNote: request.reviewNote,
      createdAt: request.createdAt,
      reviewedAt: request.reviewedAt,
    })),
  })
})

studentRoutes.post('/refunds', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const body = z
    .object({
      orderId: z.string().min(3).max(60),
      reason: z.string().min(10).max(500),
    })
    .parse(await c.req.json())

  const [order] = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.id, body.orderId),
        eq(orders.tenantId, tenant.id),
        eq(orders.userId, user.id),
      ),
    )
    .limit(1)
  if (!order) return c.json({ error: 'Pesanan tidak ditemukan' }, 404)
  if (order.status !== 'paid' && order.status !== 'fulfilled') {
    return c.json({ error: 'Hanya pesanan yang sudah dibayar yang dapat diajukan refund' }, 400)
  }

  const [existing] = await db
    .select({ id: refundRequests.id, status: refundRequests.status })
    .from(refundRequests)
    .where(and(eq(refundRequests.tenantId, tenant.id), eq(refundRequests.orderId, order.id)))
    .limit(1)
  if (existing) {
    return c.json({ error: `Pengajuan refund untuk pesanan ini sudah ada (${existing.status})` }, 409)
  }

  const [request] = await db
    .insert(refundRequests)
    .values({
      id: newId('ref'),
      tenantId: tenant.id,
      orderId: order.id,
      userId: user.id,
      reason: body.reason.trim(),
    })
    .returning()
  await db.insert(notifications).values({
    id: newId('ntf'),
    tenantId: tenant.id,
    userId: user.id,
    type: 'refund_requested',
    title: 'Pengajuan refund diterima',
    body: `Pengajuan refund untuk ${order.invoiceNo} sedang ditinjau Penyelenggara.`,
    href: `/${tenant.slug}/app/pesanan`,
  })
  return c.json({ request }, 201)
})

/* ----------------------------- helper ----------------------------- */

async function ownedAttempt(id: string, c: any) {
  const tenant = c.get('tenant')
  const user = c.get('user')
  if (!tenant || !user) return null
  const [row] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.id, id), eq(attempts.tenantId, tenant.id)))
    .limit(1)
  if (!row) return null
  if (row.userId !== user.id && !user.isSuperadmin) return null
  return row
}

async function attemptPayload(attempt: typeof attempts.$inferSelect, includeToken = false) {
  const [exam] = await db.select().from(exams).where(eq(exams.id, attempt.examId)).limit(1)
  const [template] = exam
    ? await db
        .select({ settingsJson: examTemplates.settingsJson })
        .from(examTemplates)
        .where(eq(examTemplates.id, exam.templateVersionId))
        .limit(1)
    : [null]
  const policy = resolveExamPolicy(exam?.settingsJson, template?.settingsJson)
  const items = await db
    .select()
    .from(attemptItems)
    .where(eq(attemptItems.attemptId, attempt.id))
    .orderBy(asc(attemptItems.position))
  const groups = await db
    .select()
    .from(attemptGroups)
    .where(eq(attemptGroups.attemptId, attempt.id))
    .orderBy(asc(attemptGroups.position))

  const questionIds = items.map((i) => i.questionId)
  const bank = questionIds.length
    ? await db.select().from(questionBank).where(inArray(questionBank.id, questionIds))
    : []
  const bankMap = new Map(bank.map((q) => [q.id, q]))

  const saved = await db
    .select()
    .from(answersTable)
    .where(eq(answersTable.attemptId, attempt.id))
  const answerMap = new Map(saved.map((a) => [a.attemptItemId, a.responseJson]))

  const sections = (attempt.blueprintJson?.sections ?? []) as any[]

  return {
    attempt: {
      id: attempt.id,
      examTitle: exam?.title ?? 'Ujian',
      examType: exam?.examType ?? 'toefl_itp',
      status: attempt.status,
      startedAt: attempt.startedAt,
      deadlineAt: attempt.deadlineAt,
      integrityScore: attempt.integrityScore,
      flagged: attempt.flagged,
      token: includeToken ? attempt.attemptToken : undefined,
    },
    policy,
    sections,
    groups,
    items: items
      .map((item) => {
        const q = bankMap.get(item.questionId)
        if (!q) return null
        const optionMap = new Map((q.optionsJson ?? []).map((o) => [o.key, o.text]))
        const ordered = (item.optionOrderJson?.length ? item.optionOrderJson : (q.optionsJson ?? []).map((o) => o.key))
          .map((key) => ({ key, text: optionMap.get(key) ?? '' }))
        return {
          id: item.id,
          partId: item.templatePartId,
          groupId: item.groupId,
          position: item.position,
          groupPosition: item.groupPosition,
          type: q.type,
          stem: q.stem,
          options: ordered,
          extra: q.extraJson ?? null,
          audioUrl: q.audioUrl,
          imageUrl: q.imageUrl,
          points: item.pointsSnapshot,
          response: answerMap.get(item.id) ?? null,
        }
      })
      .filter(Boolean),
  }
}

export async function finalizeAttempt(attemptId: string, opts: { force?: boolean; skipAutoGrade?: boolean } = {}) {
  const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1)
  if (!attempt) throw new Error('Attempt tidak ditemukan')
  if (attempt.status !== 'in_progress' && !opts.force) return resultPayload(attemptId)

  const items = await db.select().from(attemptItems).where(eq(attemptItems.attemptId, attemptId))
  const questionIds = items.map((i) => i.questionId)
  const bank = questionIds.length
    ? await db.select().from(questionBank).where(inArray(questionBank.id, questionIds))
    : []
  const bankMap = new Map(bank.map((q) => [q.id, q]))
  const saved = await db.select().from(answersTable).where(eq(answersTable.attemptId, attemptId))
  const answerMap = new Map(saved.map((a) => [a.attemptItemId, a]))

  const scored = new Map<string, { correct: boolean; manualScore?: number | null }>()
  for (const item of items) {
    const q = bankMap.get(item.questionId)
    const answer = answerMap.get(item.id)
    if (!q) continue
    if (q.type === 'essay' || q.type === 'speaking') {
      scored.set(item.questionId, {
        correct: false,
        manualScore: answer?.scoreRaw != null ? answer.scoreRaw / 10 : null,
      })
      continue
    }
    const isCorrect = gradeObjective(q.type, q, answer?.responseJson ?? null)
    scored.set(item.questionId, { correct: isCorrect })

    if (answer) {
      await db
        .update(answersTable)
        .set({ isCorrect, scoreRaw: isCorrect ? 10 : 0, maxPoints: 10, gradedAt: new Date() })
        .where(eq(answersTable.id, answer.id))
    } else {
      await db.insert(answersTable).values({
        id: newId('ans'),
        attemptId,
        attemptItemId: item.id,
        questionId: item.questionId,
        responseJson: { selected: [] },
        isCorrect,
        scoreRaw: 0,
        maxPoints: 10,
        gradedAt: new Date(),
      })
    }
  }

  const [exam] = await db.select().from(exams).where(eq(exams.id, attempt.examId)).limit(1)
  const [template] = exam
    ? await db
        .select()
        .from(examTemplates)
        .where(eq(examTemplates.id, exam.templateVersionId))
        .limit(1)
    : [null]

  let bands: ScoringBand[] = []
  let profileConfig: unknown = null
  if (template?.scoringProfileId) {
    const [profile] = await db
      .select()
      .from(scoringProfiles)
      .where(eq(scoringProfiles.id, template.scoringProfileId))
      .limit(1)
    profileConfig = profile?.configJson ?? null
    const rows = await db
      .select()
      .from(scoreBands)
      .where(eq(scoreBands.profileId, template.scoringProfileId))
    bands = rows.map((r) => ({
      partKey: r.partKey,
      level: r.level,
      rawMin: r.rawMin,
      rawMax: r.rawMax,
      outMin: r.outMin,
      outMax: r.outMax,
      mode: r.mode,
      mapJson: r.mapJson,
    }))
  }

  const outcome = scoreAttempt({
    examType: (exam?.examType ?? 'toefl_itp') as any,
    blueprint: attempt.blueprintJson ?? { sections: [] },
    items,
    answers: scored,
    bands,
    manualPending: false,
    profileConfig,
  })

  const rawByPart: Record<string, number> = {}
  for (const part of outcome.parts) rawByPart[part.code] = part.correct

  await db
    .update(attempts)
    .set({
      status: outcome.needsManualGrading ? 'submitted' : 'graded',
      submittedAt: attempt.submittedAt ?? new Date(),
      rawJson: rawByPart,
      scaledJson: { sections: outcome.sections, parts: outcome.parts, level: outcome.level },
      totalScore: outcome.total,
      band: outcome.band,
    })
    .where(eq(attempts.id, attemptId))

  if (!outcome.needsManualGrading && (outcome.total != null || outcome.band != null)) {
    await issueCertificate(attemptId).catch((err) => console.error('[certificate]', err))
  }

  // Auto-grade esai opsional (BYOK/env tenant). Dijalankan di latar belakang agar
  // pengumpulan tidak tertahan; hanya pada transisi pertama dari in_progress.
  if (outcome.needsManualGrading && !opts.skipAutoGrade && attempt.status === 'in_progress') {
    void autoGradeAttempt(attemptId, (id) => finalizeAttempt(id, { force: true, skipAutoGrade: true })).catch((err) =>
      console.error('[ai-autograde]', err),
    )
  }

  return resultPayload(attemptId)
}

async function resultPayload(attemptId: string) {
  const [row] = await db
    .select({ attempt: attempts, exam: exams, tenant: tenants })
    .from(attempts)
    .innerJoin(exams, eq(exams.id, attempts.examId))
    .innerJoin(tenants, eq(tenants.id, attempts.tenantId))
    .where(eq(attempts.id, attemptId))
    .limit(1)
  if (!row) throw new Error('Attempt tidak ditemukan')

  const [cert] = await db
    .select()
    .from(certificates)
    .where(eq(certificates.attemptId, attemptId))
    .limit(1)

  const violations = await db
    .select({ type: attemptViolations.type, severity: attemptViolations.severity, at: attemptViolations.at })
    .from(attemptViolations)
    .where(eq(attemptViolations.attemptId, attemptId))
    .orderBy(asc(attemptViolations.at))

  const policy = resolveExamPolicy(row.exam.settingsJson)
  const [retakeQuota] = await db
    .select({ id: entitlements.id })
    .from(entitlements)
    .where(
      and(
        eq(entitlements.userId, row.attempt.userId),
        eq(entitlements.examId, row.attempt.examId),
        eq(entitlements.status, 'active'),
        gt(entitlements.expiresAt, new Date()),
        sql`${entitlements.attemptsUsed} < ${entitlements.attemptsTotal}`,
      ),
    )
    .limit(1)

  return {
    examId: row.exam.id,
    kkm: {
      passingScore: policy.passingScore > 0 ? policy.passingScore : null,
      belowKkm: isBelowPassing(row.attempt, row.exam.examType, policy.passingScore),
      autoRetake: policy.autoRetake,
      canRetake: Boolean(retakeQuota),
    },
    attempt: {
      id: row.attempt.id,
      status: row.attempt.status,
      startedAt: row.attempt.startedAt,
      submittedAt: row.attempt.submittedAt,
      totalScore: row.attempt.totalScore,
      band: row.attempt.band,
      integrityScore: row.attempt.integrityScore,
      flagged: row.attempt.flagged,
      examTitle: row.exam.title,
      examType: row.exam.examType,
    },
    scoreLabel: formatScore(row.exam.examType, {
      sections: [],
      total: row.attempt.totalScore,
      band: row.attempt.band,
      level: null,
      needsManualGrading: row.attempt.status === 'submitted',
      parts: [],
    }),
    sections: row.attempt.scaledJson?.sections ?? [],
    parts: row.attempt.scaledJson?.parts ?? [],
    level: row.attempt.scaledJson?.level ?? levelFor(row.exam.examType, row.attempt.totalScore, row.attempt.band),
    violations: violations.map((v) => ({
      ...v,
      label: VIOLATION_LABEL[v.type as keyof typeof VIOLATION_LABEL]?.id ?? v.type,
    })),
    certificate: cert
      ? {
          serial: cert.serial,
          verifyCode: cert.verifyCode,
          status: cert.status,
          verifyUrl: verifyUrl(cert.verifyCode),
          qr: await qrDataUrl(verifyUrl(cert.verifyCode)),
        }
      : null,
  }
}

/* ------------------------------ dukungan ------------------------------ */

studentRoutes.get('/support', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const rows = await db
    .select()
    .from(supportTickets)
    .where(and(eq(supportTickets.tenantId, tenant.id), eq(supportTickets.userId, user.id)))
    .orderBy(desc(supportTickets.updatedAt))
    .limit(50)
  return c.json({ tickets: rows })
})

studentRoutes.post('/support', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const body = z
    .object({
      subject: z.string().min(3).max(160),
      category: z.enum(['umum', 'pembayaran', 'ujian', 'sertifikat']).default('umum'),
      message: z.string().min(3).max(4000),
    })
    .parse(await c.req.json())

  const [ticket] = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(supportTickets)
      .values({
        id: newId('tkt'),
        tenantId: tenant.id,
        userId: user.id,
        subject: body.subject.trim(),
        category: body.category,
      })
      .returning()
    await tx.insert(supportMessages).values({
      id: newId('msg'),
      ticketId: row.id,
      authorId: user.id,
      authorRole: 'student',
      body: body.message.trim(),
    })
    await notifyTenantStaff(
      tenant.id,
      {
        type: 'support_ticket',
        title: 'Tiket dukungan baru',
        body: `${body.subject.trim()} — ${body.message.trim()}`.slice(0, 200),
        href: `/${tenant.slug}/admin/dukungan`,
      },
      tx,
    )
    return [row]
  })
  return c.json({ ticket }, 201)
})

studentRoutes.get('/support/:id', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const [ticket] = await db
    .select()
    .from(supportTickets)
    .where(
      and(
        eq(supportTickets.id, c.req.param('id')),
        eq(supportTickets.tenantId, tenant.id),
        eq(supportTickets.userId, user.id),
      ),
    )
    .limit(1)
  if (!ticket) return c.json({ error: 'Tiket tidak ditemukan' }, 404)
  const messages = await db
    .select()
    .from(supportMessages)
    .where(eq(supportMessages.ticketId, ticket.id))
    .orderBy(asc(supportMessages.createdAt))
  return c.json({ ticket, messages })
})

studentRoutes.post('/support/:id/reply', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const body = z.object({ body: z.string().min(1).max(4000) }).parse(await c.req.json())
  const [ticket] = await db
    .select()
    .from(supportTickets)
    .where(
      and(
        eq(supportTickets.id, c.req.param('id')),
        eq(supportTickets.tenantId, tenant.id),
        eq(supportTickets.userId, user.id),
      ),
    )
    .limit(1)
  if (!ticket) return c.json({ error: 'Tiket tidak ditemukan' }, 404)
  await db.insert(supportMessages).values({
    id: newId('msg'),
    ticketId: ticket.id,
    authorId: user.id,
    authorRole: 'student',
    body: body.body.trim(),
  })
  await notifyTenantStaff(tenant.id, {
    type: 'support_ticket',
    title: 'Siswa membalas tiket',
    body: `${ticket.subject} — ${body.body.trim()}`.slice(0, 200),
    href: `/${tenant.slug}/admin/dukungan`,
  })
  return c.json({ ok: true })
})

studentRoutes.get('/notifications', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  const rows = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.tenantId, tenant.id), eq(notifications.userId, user.id)))
    .orderBy(desc(notifications.createdAt))
    .limit(50)
  return c.json({
    notifications: rows,
    unread: rows.filter((row) => !row.readAt).length,
  })
})

studentRoutes.post('/notifications/read-all', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.tenantId, tenant.id), eq(notifications.userId, user.id), sql`${notifications.readAt} is null`))
  return c.json({ ok: true })
})

studentRoutes.post('/notifications/:id/read', async (c) => {
  const tenant = c.get('tenant')!
  const user = c.get('user')!
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, c.req.param('id')), eq(notifications.tenantId, tenant.id), eq(notifications.userId, user.id)))
  return c.json({ ok: true })
})
