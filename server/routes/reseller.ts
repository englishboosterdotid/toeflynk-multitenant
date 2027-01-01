import { and, asc, desc, eq, gte, ilike, inArray, ne, or, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { defaultSiteDocument } from '../../shared/blocks'
import { VIOLATION_LABEL, resolveExamPolicy } from '../../shared/types'
import { config } from '../config'
import { db } from '../db/client'
import {
  accessVouchers,
  affiliateClicks,
  affiliateConversions,
  affiliates,
  apiKeys,
  answers as answersTable,
  attemptEvents,
  attemptGroups,
  attemptItems,
  attempts,
  attemptViolations,
  auditLog,
  certificates,
  classExams,
  classMembers,
  classes,
  entitlements,
  examTemplates,
  exams,
  ledger,
  mailLog,
  orders,
  packages,
  payouts,
  promoCodes,
  promoRedemptions,
  refundRequests,
  questionBank,
  subscriptionOrders,
  subscriptionPlans,
  siteDocuments,
  siteRevisions,
  notifications,
  passwordResets,
  studentProfiles,
  supportMessages,
  supportTickets,
  tenantMembers,
  tenants,
  users,
  webhookDeliveries,
  webhookEndpoints,
} from '../db/schema'
import { sha256 } from '../lib/crypto'
import { newId, newToken } from '../lib/ids'
import { normalizeAffiliateCode } from '../services/affiliate'
import { tenantAnalytics } from '../services/analytics'
import { examItemAnalysis, itemAnalysisCsv } from '../services/item-analysis'
import { examAiComparison } from '../services/ai-compare'
import { loadExamDocuments } from '../services/exam-documents'
import {
  CertificateTemplateError,
  getCertificateTemplate,
  saveCertificateTemplate,
} from '../services/certificate-template'
import {
  affiliatePayoutBalances,
  listTenantAffiliatePayouts,
  requestAffiliatePayout,
  AffiliatePayoutError,
} from '../services/affiliate-payouts'
import { triggerWebhooks } from '../services/webhooks-out'
import { TIER_LABEL, TIER_LIMITS, activeTier, assertFeature, canCreatePackage, tenantWithTier } from '../services/tiers'
import { putObject, buildKey, validateUpload } from '../lib/storage'
import { requireTenantAdmin } from '../middleware/auth'
import type { AppEnv } from '../middleware/auth'
import { recordPayout } from '../services/ledger'
import { accessGrantedMail, queueMail, resetPasswordMail, setPasswordMail, supportReplyMail } from '../services/mail'
import { createCharge, getProvider, isCoreMethod } from '../services/payment'
import { findOrCreateStudent, grantEntitlement, normalizeStudentEmail } from '../services/student-access'
import { importStudentsCsv, studentImportTemplateCsv } from '../services/student-import'
import { createVoucherBatch, listVouchers } from '../services/vouchers'
import { normalizeAccessToken } from '../services/exam-access'
import { createAnnouncement, listAnnouncements } from '../services/announcements'
import { recordAudit } from '../services/audit'
import { AiGraderError, aiErrorMessage, gradeWithProvider } from '../services/ai-grader'
import {
  AiSettingsError,
  aiSettingsView,
  resolveTenantAiConfig,
  saveTenantAiSettings,
  tenantAiQuota,
  testTenantAiConnection,
} from '../services/ai-settings'
import { revokeOrderAccess } from '../services/refund-access'
import { sendPushToUsers } from '../services/push'
import { loadTenantResults, resultsCsv, summarizeResults } from '../services/results-export'
import { expireSubscriptionOrders, reconcileSubscriptionOrder } from '../services/subscriptions'
import { setTenantTier } from '../services/tiers'
import {
  cfCreateCustomHostname,
  cfDeleteCustomHostname,
  cloudflareConfigured,
  customDomainView,
  isReservedDomain,
  isValidDomain,
  normalizeDomainInput,
  tenantUrl,
  verifyCustomDomain,
} from '../services/custom-domain'
import { rateLimit } from '../middleware/rate-limit'
import { finalizeAttempt } from './student'

export const resellerRoutes = new Hono<AppEnv>()
resellerRoutes.use('*', requireTenantAdmin)
resellerRoutes.use('/subscription/checkout', rateLimit({ kind: 'PAYMENT', scope: 'tenant:subscription' }))

const tenantOf = (c: any) => c.get('tenant')!

resellerRoutes.get('/overview', async (c) => {
  const tenant = tenantOf(c)
  const monthStart = new Date()
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)

  const [studentCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenant.id), eq(tenantMembers.role, 'student')))

  const [attemptCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(attempts)
    .where(eq(attempts.tenantId, tenant.id))

  const [flaggedCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(attempts)
    .where(and(eq(attempts.tenantId, tenant.id), eq(attempts.flagged, true)))

  const [revenue] = await db
    .select({ total: sql<number>`coalesce(sum(${orders.amountIdr}),0)::int` })
    .from(orders)
    .where(and(eq(orders.tenantId, tenant.id), inArray(orders.status, ['paid', 'fulfilled'])))

  const [monthRevenue] = await db
    .select({ total: sql<number>`coalesce(sum(${orders.amountIdr}),0)::int` })
    .from(orders)
    .where(
      and(
        eq(orders.tenantId, tenant.id),
        inArray(orders.status, ['paid', 'fulfilled']),
        gte(orders.createdAt, monthStart),
      ),
    )

  const recentOrders = await db
    .select({ order: orders, pkg: packages, user: users })
    .from(orders)
    .innerJoin(packages, eq(packages.id, orders.packageId))
    .innerJoin(users, eq(users.id, orders.userId))
    .where(eq(orders.tenantId, tenant.id))
    .orderBy(desc(orders.createdAt))
    .limit(6)

  const recentAttempts = await db
    .select({ attempt: attempts, exam: exams, user: users })
    .from(attempts)
    .innerJoin(exams, eq(exams.id, attempts.examId))
    .innerJoin(users, eq(users.id, attempts.userId))
    .where(eq(attempts.tenantId, tenant.id))
    .orderBy(desc(attempts.startedAt))
    .limit(6)

  const trend = await db
    .select({
      day: sql<string>`to_char(${orders.createdAt}, 'YYYY-MM-DD')`,
      total: sql<number>`coalesce(sum(${orders.amountIdr}),0)::int`,
    })
    .from(orders)
    .where(and(eq(orders.tenantId, tenant.id), inArray(orders.status, ['paid', 'fulfilled'])))
    .groupBy(sql`1`)
    .orderBy(sql`1`)

  return c.json({
    stats: {
      students: studentCount?.n ?? 0,
      attempts: attemptCount?.n ?? 0,
      flagged: flaggedCount?.n ?? 0,
      revenueIdr: revenue?.total ?? 0,
      monthRevenueIdr: monthRevenue?.total ?? 0,
      balanceIdr: tenant.balanceIdr,
    },
    recentOrders: recentOrders.map(({ order, pkg, user }) => ({
      id: order.id,
      invoiceNo: order.invoiceNo,
      student: user.name,
      packageName: pkg.name,
      amountIdr: order.amountIdr,
      status: order.status,
      createdAt: order.createdAt,
    })),
    recentAttempts: recentAttempts.map(({ attempt, exam, user }) => ({
      id: attempt.id,
      student: user.name,
      examTitle: exam.title,
      status: attempt.status,
      totalScore: attempt.totalScore,
      band: attempt.band,
      flagged: attempt.flagged,
      startedAt: attempt.startedAt,
    })),
    trend: trend.slice(-14),
  })
})

/* ----------------------------- analitik ---------------------------- */

resellerRoutes.get('/analytics', async (c) => {
  const tenant = tenantOf(c)
  const examId = c.req.query('examId') || undefined
  return c.json(await tenantAnalytics(tenant.id, examId))
})

/** Analisis butir soal & reliabilitas untuk satu ujian (wajib examId). */
resellerRoutes.get('/analytics/items', async (c) => {
  const tenant = tenantOf(c)
  const examId = c.req.query('examId')
  if (!examId) return c.json({ error: 'examId wajib diisi' }, 400)
  const ignoreFlagged = ['1', 'true'].includes(c.req.query('ignoreFlagged') ?? '')
  const result = await examItemAnalysis(tenant.id, examId, { ignoreFlagged })
  if (!result) return c.json({ error: 'Ujian tidak ditemukan' }, 404)
  return c.json(result)
})

resellerRoutes.get('/analytics/items/export', async (c) => {
  const tenant = tenantOf(c)
  const examId = c.req.query('examId')
  if (!examId) return c.json({ error: 'examId wajib diisi' }, 400)
  const ignoreFlagged = ['1', 'true'].includes(c.req.query('ignoreFlagged') ?? '')
  const result = await examItemAnalysis(tenant.id, examId, { ignoreFlagged })
  if (!result) return c.json({ error: 'Ujian tidak ditemukan' }, 404)
  return c.body(itemAnalysisCsv(result), 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="analisis-butir-${result.exam.id}.csv"`,
  })
})

resellerRoutes.get('/analytics/ai-compare', async (c) => {
  const tenant = tenantOf(c)
  const examId = c.req.query('examId')
  if (!examId) return c.json({ error: 'examId wajib diisi' }, 400)
  const result = await examAiComparison(tenant.id, examId)
  if (!result) return c.json({ error: 'Ujian tidak ditemukan' }, 404)
  return c.json({ examId, ...result, items: result.items.slice(0, 200) })
})

/* ------------------------------ siswa ------------------------------ */

async function loadTenantStudents(
  tenantId: string,
  opts: { q?: string; page?: number; limit?: number; classId?: string } = {},
) {
  const page = Math.max(1, opts.page ?? 1)
  const limit = Math.min(10000, Math.max(1, opts.limit ?? 50))
  const q = opts.q?.trim()

  const conditions = [eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.role, 'student')]
  if (q) {
    const pattern = `%${q.replace(/[%_]/g, '\\$&')}%`
    conditions.push(or(ilike(users.name, pattern), ilike(users.email, pattern))!)
  }
  if (opts.classId) {
    const memberIds = (
      await db
        .select({ userId: classMembers.userId })
        .from(classMembers)
        .where(and(eq(classMembers.tenantId, tenantId), eq(classMembers.classId, opts.classId)))
    ).map((row) => row.userId)
    if (!memberIds.length) return { total: 0, page, limit, students: [] }
    conditions.push(inArray(tenantMembers.userId, memberIds))
  }

  const [totalRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tenantMembers)
    .innerJoin(users, eq(users.id, tenantMembers.userId))
    .where(and(...conditions))

  const rows = await db
    .select({ user: users, joinedAt: tenantMembers.createdAt, profile: studentProfiles })
    .from(tenantMembers)
    .innerJoin(users, eq(users.id, tenantMembers.userId))
    .leftJoin(
      studentProfiles,
      and(eq(studentProfiles.tenantId, tenantId), eq(studentProfiles.userId, users.id)),
    )
    .where(and(...conditions))
    .orderBy(desc(tenantMembers.createdAt))
    .limit(limit)
    .offset((page - 1) * limit)

  const userIds = rows.map((row) => row.user.id)
  const [attemptRows, spendRows] = userIds.length
    ? await Promise.all([
        db
          .select({
            userId: attempts.userId,
            n: sql<number>`count(*)::int`,
            last: sql<string>`max(${attempts.startedAt})`,
          })
          .from(attempts)
          .where(and(eq(attempts.tenantId, tenantId), inArray(attempts.userId, userIds)))
          .groupBy(attempts.userId),
        db
          .select({
            userId: orders.userId,
            total: sql<number>`coalesce(sum(${orders.amountIdr} - ${orders.discountIdr}), 0)::int`,
            count: sql<number>`count(*)::int`,
          })
          .from(orders)
          .where(
            and(
              eq(orders.tenantId, tenantId),
              inArray(orders.userId, userIds),
              inArray(orders.status, ['paid', 'fulfilled']),
            ),
          )
          .groupBy(orders.userId),
      ])
    : [[], []]

  const attemptMap = new Map(attemptRows.map((row) => [row.userId, row]))
  const spendMap = new Map(spendRows.map((row) => [row.userId, row]))

  return {
    total: totalRow?.n ?? 0,
    page,
    limit,
    students: rows.map(({ user, joinedAt, profile }) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      status: user.status,
      joinedAt,
      attempts: attemptMap.get(user.id)?.n ?? 0,
      lastAttemptAt: attemptMap.get(user.id)?.last ?? null,
      lifetimeSpendIdr: spendMap.get(user.id)?.total ?? 0,
      paidOrders: spendMap.get(user.id)?.count ?? 0,
      tags: profile?.tags ?? [],
      note: profile?.note ?? '',
      source: profile?.source ?? '',
      lastContactedAt: profile?.lastContactedAt ?? null,
    })),
  }
}

resellerRoutes.get('/students', async (c) => {
  const tenant = tenantOf(c)
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))
  const q = c.req.query('q') || undefined
  const classId = c.req.query('classId') || undefined
  return c.json(await loadTenantStudents(tenant.id, { q, page, limit, classId }))
})

const manualAccessSchema = z.object({
  packageId: z.string().min(3).optional().or(z.literal('')),
  durationDays: z.number().int().min(1).max(3650).optional().nullable(),
  attemptLimit: z.number().int().min(1).max(100).optional().nullable(),
  note: z.string().max(500).optional(),
})

/** Tambah peserta manual oleh staf (pembelian offline, transfer, dsb). */
resellerRoutes.post('/students', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  const body = z
    .object({
      name: z.string().min(2).max(80),
      email: z.string().email().max(160),
      phone: z.string().max(30).optional().or(z.literal('')),
      packageId: z.string().min(3).optional().or(z.literal('')),
      durationDays: z.number().int().min(1).max(3650).optional().nullable(),
      attemptLimit: z.number().int().min(1).max(100).optional().nullable(),
      note: z.string().max(500).optional(),
    })
    .parse(await c.req.json())

  const email = normalizeStudentEmail(body.email)
  const [existingUser] = await db.select().from(users).where(eq(users.email, email)).limit(1)
  if (existingUser && existingUser.status !== 'active') {
    return c.json({ error: 'Email ini terdaftar pada akun yang tidak aktif.' }, 409)
  }

  let pkg: typeof packages.$inferSelect | undefined
  if (body.packageId) {
    ;[pkg] = await db
      .select()
      .from(packages)
      .where(and(eq(packages.id, body.packageId), eq(packages.tenantId, tenant.id)))
      .limit(1)
    if (!pkg) return c.json({ error: 'Paket tidak ditemukan' }, 404)
  }

  const result = await db.transaction(async (tx) => {
    const student = await findOrCreateStudent(
      {
        tenantId: tenant.id,
        name: body.name,
        email,
        phone: body.phone || null,
        locale: tenant.defaultLocale,
      },
      tx,
    )
    const entitlement = pkg
      ? await grantEntitlement(
          {
            tenantId: tenant.id,
            userId: student.userId,
            pkg,
            durationDays: body.durationDays,
            attemptLimit: body.attemptLimit,
            source: 'manual',
            actorId: actor.id,
            note: body.note?.trim() || 'ditambahkan staf',
          },
          tx,
        )
      : null
    return { ...student, entitlement }
  })

  if (result.created) {
    const token = newToken()
    await db.insert(passwordResets).values({
      id: newId('rst'),
      userId: result.userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    })
    queueMail(
      setPasswordMail({
        to: email,
        name: body.name.trim(),
        url: `${config.publicBaseUrl}/reset?token=${encodeURIComponent(token)}`,
        brand: tenant.name,
        brandColor: (tenant.brandJson as any)?.primary,
        packageName: pkg?.name,
      }),
      { tenantId: tenant.id },
    )
  } else if (result.entitlement && pkg) {
    queueMail(
      accessGrantedMail({
        to: email,
        name: existingUser?.name ?? body.name.trim(),
        brand: tenant.name,
        brandColor: (tenant.brandJson as any)?.primary,
        packageName: pkg.name,
        attempts: result.entitlement.attemptsTotal,
        expiresAt: result.entitlement.expiresAt.toLocaleDateString('id-ID'),
        url: tenantUrl(tenant, '/app'),
      }),
      { tenantId: tenant.id },
    )
  }

  return c.json(
    {
      student: {
        id: result.userId,
        name: existingUser?.name ?? body.name.trim(),
        email,
        phone: body.phone || null,
      },
      created: result.created,
      entitlement: result.entitlement,
      invited: result.created,
    },
    201,
  )
})

resellerRoutes.get('/students/:id/entitlements', async (c) => {
  const tenant = tenantOf(c)
  const [member] = await db
    .select({ id: tenantMembers.id })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenant.id),
        eq(tenantMembers.userId, c.req.param('id')),
        eq(tenantMembers.role, 'student'),
      ),
    )
    .limit(1)
  if (!member) return c.json({ error: 'Peserta tidak ditemukan' }, 404)

  const rows = await db
    .select({ entitlement: entitlements, packageName: packages.name })
    .from(entitlements)
    .innerJoin(packages, eq(packages.id, entitlements.packageId))
    .where(and(eq(entitlements.tenantId, tenant.id), eq(entitlements.userId, c.req.param('id'))))
    .orderBy(desc(entitlements.createdAt))

  return c.json({
    entitlements: rows.map(({ entitlement, packageName }) => ({ ...entitlement, packageName })),
  })
})

/** Beri akses paket manual ke peserta yang sudah ada. */
resellerRoutes.post('/students/:id/entitlements', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  const body = manualAccessSchema
    .extend({ packageId: z.string().min(3) })
    .parse(await c.req.json())

  const [row] = await db
    .select({ id: tenantMembers.id, user: users })
    .from(tenantMembers)
    .innerJoin(users, eq(users.id, tenantMembers.userId))
    .where(
      and(
        eq(tenantMembers.tenantId, tenant.id),
        eq(tenantMembers.userId, c.req.param('id')),
        eq(tenantMembers.role, 'student'),
      ),
    )
    .limit(1)
  if (!row) return c.json({ error: 'Peserta tidak ditemukan' }, 404)

  const [pkg] = await db
    .select()
    .from(packages)
    .where(and(eq(packages.id, body.packageId), eq(packages.tenantId, tenant.id)))
    .limit(1)
  if (!pkg) return c.json({ error: 'Paket tidak ditemukan' }, 404)

  const entitlement = await grantEntitlement({
    tenantId: tenant.id,
    userId: row.user.id,
    pkg,
    durationDays: body.durationDays,
    attemptLimit: body.attemptLimit,
    source: 'manual',
    actorId: actor.id,
    note: body.note?.trim() || 'akses manual staf',
  })

  if (row.user.status === 'active') {
    queueMail(
      accessGrantedMail({
        to: row.user.email,
        name: row.user.name,
        brand: tenant.name,
        brandColor: (tenant.brandJson as any)?.primary,
        packageName: pkg.name,
        attempts: entitlement.attemptsTotal,
        expiresAt: entitlement.expiresAt.toLocaleDateString('id-ID'),
        url: tenantUrl(tenant, '/app'),
      }),
      { tenantId: tenant.id },
    )
  }

  return c.json({ entitlement }, 201)
})

/* ------------------------------- kelas ------------------------------ */

async function findTenantClass(tenantId: string, id: string) {
  const [row] = await db
    .select()
    .from(classes)
    .where(and(eq(classes.id, id), eq(classes.tenantId, tenantId)))
    .limit(1)
  return row ?? null
}

resellerRoutes.get('/classes', async (c) => {
  const tenant = tenantOf(c)
  const rows = await db
    .select()
    .from(classes)
    .where(eq(classes.tenantId, tenant.id))
    .orderBy(desc(classes.createdAt))
  const memberCounts = await db
    .select({ classId: classMembers.classId, n: sql<number>`count(*)::int` })
    .from(classMembers)
    .where(eq(classMembers.tenantId, tenant.id))
    .groupBy(classMembers.classId)
  const examCounts = await db
    .select({ classId: classExams.classId, n: sql<number>`count(*)::int` })
    .from(classExams)
    .where(eq(classExams.tenantId, tenant.id))
    .groupBy(classExams.classId)
  const memberMap = new Map(memberCounts.map((row) => [row.classId, row.n]))
  const examMap = new Map(examCounts.map((row) => [row.classId, row.n]))
  return c.json({
    classes: rows.map((row) => ({
      ...row,
      memberCount: memberMap.get(row.id) ?? 0,
      examCount: examMap.get(row.id) ?? 0,
    })),
  })
})

resellerRoutes.post('/classes', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  const body = z
    .object({ name: z.string().min(2).max(80), description: z.string().max(300).optional() })
    .parse(await c.req.json())
  const [created] = await db
    .insert(classes)
    .values({
      id: newId('cls'),
      tenantId: tenant.id,
      name: body.name.trim(),
      description: body.description?.trim() || null,
    })
    .returning()
  await recordAudit({ tenantId: tenant.id, actorId: actor.id, action: 'class.create', entity: 'class', entityId: created.id, after: { name: created.name } })
  return c.json({ class: created }, 201)
})

resellerRoutes.get('/classes/:id', async (c) => {
  const tenant = tenantOf(c)
  const cls = await findTenantClass(tenant.id, c.req.param('id'))
  if (!cls) return c.json({ error: 'Kelas tidak ditemukan' }, 404)
  const members = await db
    .select({ userId: users.id, name: users.name, email: users.email, joinedAt: classMembers.createdAt })
    .from(classMembers)
    .innerJoin(users, eq(users.id, classMembers.userId))
    .where(and(eq(classMembers.classId, cls.id), eq(classMembers.tenantId, tenant.id)))
    .orderBy(asc(classMembers.createdAt))
  const assigned = await db
    .select({ examId: classExams.examId })
    .from(classExams)
    .where(and(eq(classExams.classId, cls.id), eq(classExams.tenantId, tenant.id)))
  return c.json({ class: cls, members, examIds: assigned.map((row) => row.examId) })
})

resellerRoutes.patch('/classes/:id', async (c) => {
  const tenant = tenantOf(c)
  const body = z
    .object({ name: z.string().min(2).max(80).optional(), description: z.string().max(300).nullable().optional() })
    .parse(await c.req.json())
  const patch: Record<string, any> = {}
  if (body.name !== undefined) patch.name = body.name.trim()
  if (body.description !== undefined) patch.description = body.description?.trim() || null
  const [updated] = await db
    .update(classes)
    .set(patch)
    .where(and(eq(classes.id, c.req.param('id')), eq(classes.tenantId, tenant.id)))
    .returning()
  if (!updated) return c.json({ error: 'Kelas tidak ditemukan' }, 404)
  return c.json({ class: updated })
})

resellerRoutes.delete('/classes/:id', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  const cls = await findTenantClass(tenant.id, c.req.param('id'))
  if (!cls) return c.json({ error: 'Kelas tidak ditemukan' }, 404)
  await db.transaction(async (tx) => {
    await tx.delete(classMembers).where(and(eq(classMembers.classId, cls.id), eq(classMembers.tenantId, tenant.id)))
    await tx.delete(classExams).where(and(eq(classExams.classId, cls.id), eq(classExams.tenantId, tenant.id)))
    await tx.delete(classes).where(and(eq(classes.id, cls.id), eq(classes.tenantId, tenant.id)))
  })
  await recordAudit({ tenantId: tenant.id, actorId: actor.id, action: 'class.delete', entity: 'class', entityId: cls.id, after: { name: cls.name } })
  return c.json({ ok: true })
})

resellerRoutes.post('/classes/:id/members', async (c) => {
  const tenant = tenantOf(c)
  const cls = await findTenantClass(tenant.id, c.req.param('id'))
  if (!cls) return c.json({ error: 'Kelas tidak ditemukan' }, 404)
  const body = z.object({ userIds: z.array(z.string().min(3)).min(1).max(500) }).parse(await c.req.json())
  const valid = await db
    .select({ userId: tenantMembers.userId })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenant.id),
        eq(tenantMembers.role, 'student'),
        inArray(tenantMembers.userId, body.userIds),
      ),
    )
  if (!valid.length) return c.json({ error: 'Peserta tidak ditemukan di tenant ini' }, 404)
  const inserted = await db
    .insert(classMembers)
    .values(valid.map((row) => ({ id: newId('clm'), tenantId: tenant.id, classId: cls.id, userId: row.userId })))
    .onConflictDoNothing({ target: [classMembers.classId, classMembers.userId] })
    .returning({ id: classMembers.id })
  return c.json({ ok: true, added: inserted.length })
})

resellerRoutes.delete('/classes/:id/members/:userId', async (c) => {
  const tenant = tenantOf(c)
  const cls = await findTenantClass(tenant.id, c.req.param('id'))
  if (!cls) return c.json({ error: 'Kelas tidak ditemukan' }, 404)
  await db
    .delete(classMembers)
    .where(
      and(
        eq(classMembers.classId, cls.id),
        eq(classMembers.tenantId, tenant.id),
        eq(classMembers.userId, c.req.param('userId')),
      ),
    )
  return c.json({ ok: true })
})

resellerRoutes.post('/classes/:id/exams', async (c) => {
  const tenant = tenantOf(c)
  const cls = await findTenantClass(tenant.id, c.req.param('id'))
  if (!cls) return c.json({ error: 'Kelas tidak ditemukan' }, 404)
  const body = z.object({ examId: z.string().min(3) }).parse(await c.req.json())
  const [exam] = await db
    .select({ id: exams.id })
    .from(exams)
    .where(and(eq(exams.id, body.examId), eq(exams.tenantId, tenant.id)))
    .limit(1)
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan' }, 404)
  await db
    .insert(classExams)
    .values({ id: newId('cle'), tenantId: tenant.id, classId: cls.id, examId: exam.id })
    .onConflictDoNothing({ target: [classExams.classId, classExams.examId] })
  return c.json({ ok: true })
})

resellerRoutes.delete('/classes/:id/exams/:examId', async (c) => {
  const tenant = tenantOf(c)
  const cls = await findTenantClass(tenant.id, c.req.param('id'))
  if (!cls) return c.json({ error: 'Kelas tidak ditemukan' }, 404)
  await db
    .delete(classExams)
    .where(
      and(
        eq(classExams.classId, cls.id),
        eq(classExams.tenantId, tenant.id),
        eq(classExams.examId, c.req.param('examId')),
      ),
    )
  return c.json({ ok: true })
})

/* ---------------------------- tim & email --------------------------- */

const isTenantOwner = (c: any) => {
  const user = c.get('user')
  if (user?.isSuperadmin) return true
  return c.get('membership')?.role === 'owner'
}

resellerRoutes.get('/staff', async (c) => {
  const tenant = tenantOf(c)
  if (!isTenantOwner(c)) return c.json({ error: 'Hanya pemilik tenant yang dapat mengelola staf' }, 403)
  const rows = await db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      role: tenantMembers.role,
      joinedAt: tenantMembers.createdAt,
    })
    .from(tenantMembers)
    .innerJoin(users, eq(users.id, tenantMembers.userId))
    .where(and(eq(tenantMembers.tenantId, tenant.id), inArray(tenantMembers.role, ['owner', 'staff'])))
    .orderBy(asc(tenantMembers.createdAt))
  return c.json({ staff: rows })
})

resellerRoutes.post('/staff', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  if (!isTenantOwner(c)) return c.json({ error: 'Hanya pemilik tenant yang dapat menambah staf' }, 403)
  const body = z
    .object({ name: z.string().min(2).max(80), email: z.string().email().max(160) })
    .parse(await c.req.json())
  const email = normalizeStudentEmail(body.email)

  const [existingUser] = await db.select().from(users).where(eq(users.email, email)).limit(1)
  if (existingUser && existingUser.status !== 'active') {
    return c.json({ error: 'Email ini terdaftar pada akun yang tidak aktif.' }, 409)
  }
  if (existingUser) {
    const [existingMember] = await db
      .select({ role: tenantMembers.role })
      .from(tenantMembers)
      .where(and(eq(tenantMembers.tenantId, tenant.id), eq(tenantMembers.userId, existingUser.id)))
      .limit(1)
    if (existingMember && (existingMember.role === 'owner' || existingMember.role === 'staff')) {
      return c.json({ error: 'Email ini sudah menjadi staf tenant.' }, 409)
    }
  }

  const result = await db.transaction(async (tx) => {
    const student = await findOrCreateStudent(
      {
        tenantId: tenant.id,
        name: body.name,
        email,
        locale: tenant.defaultLocale,
      },
      tx,
    )
    await tx
      .update(tenantMembers)
      .set({ role: 'staff' })
      .where(and(eq(tenantMembers.tenantId, tenant.id), eq(tenantMembers.userId, student.userId)))
    return student
  })

  if (result.created) {
    const token = newToken()
    await db.insert(passwordResets).values({
      id: newId('rst'),
      userId: result.userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    })
    queueMail(
      setPasswordMail({
        to: email,
        name: body.name.trim(),
        url: `${config.publicBaseUrl}/reset?token=${encodeURIComponent(token)}`,
        brand: tenant.name,
        brandColor: (tenant.brandJson as any)?.primary,
      }),
      { tenantId: tenant.id },
    )
  }

  await recordAudit({
    tenantId: tenant.id,
    actorId: actor.id,
    action: 'staff.add',
    entity: 'tenant_member',
    entityId: result.userId,
    after: { email, name: body.name.trim(), createdAccount: result.created },
  })
  return c.json(
    {
      member: { userId: result.userId, name: existingUser?.name ?? body.name.trim(), email, role: 'staff' },
      created: result.created,
    },
    201,
  )
})

resellerRoutes.delete('/staff/:userId', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  if (!isTenantOwner(c)) return c.json({ error: 'Hanya pemilik tenant yang dapat menghapus staf' }, 403)
  const [member] = await db
    .select({ id: tenantMembers.id })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenant.id),
        eq(tenantMembers.userId, c.req.param('userId')),
        eq(tenantMembers.role, 'staff'),
      ),
    )
    .limit(1)
  if (!member) return c.json({ error: 'Staf tidak ditemukan (pemilik tenant tidak dapat dihapus)' }, 404)
  await db.delete(tenantMembers).where(eq(tenantMembers.id, member.id))
  await recordAudit({
    tenantId: tenant.id,
    actorId: actor.id,
    action: 'staff.remove',
    entity: 'tenant_member',
    entityId: c.req.param('userId'),
  })
  return c.json({ ok: true })
})

/** Riwayat email tenant (tanpa payload sensitif) untuk kebutuhan dukungan. */
resellerRoutes.get('/emails', async (c) => {
  const tenant = tenantOf(c)
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))
  const q = c.req.query('q')?.trim().toLowerCase() || undefined
  const filters = [eq(mailLog.tenantId, tenant.id)]
  if (q) filters.push(sql`(lower(${mailLog.to}) like ${`%${q}%`} or lower(${mailLog.subject}) like ${`%${q}%`})`)
  const where = and(...filters)

  const [countRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(mailLog)
    .where(where)
  const rows = await db
    .select({
      id: mailLog.id,
      to: mailLog.to,
      subject: mailLog.subject,
      status: mailLog.status,
      attempts: mailLog.attempts,
      lastError: mailLog.lastError,
      sentAt: mailLog.sentAt,
      createdAt: mailLog.createdAt,
    })
    .from(mailLog)
    .where(where)
    .orderBy(desc(mailLog.createdAt))
    .limit(limit)
    .offset((page - 1) * limit)
  return c.json({ emails: rows, total: countRow?.n ?? 0, page, limit })
})

/* ---------------------------- pengumuman ---------------------------- */

resellerRoutes.use(
  '/announcements',
  rateLimit({ kind: 'STRICT', scope: 'tenant:announcements', methods: ['POST'] }),
)

resellerRoutes.get('/announcements', async (c) => {
  const tenant = tenantOf(c)
  return c.json({ announcements: await listAnnouncements(tenant.id) })
})

resellerRoutes.post('/announcements', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  const body = z
    .object({
      title: z.string().min(2).max(120),
      body: z.string().min(2).max(5000),
      email: z.boolean().optional(),
    })
    .parse(await c.req.json())

  const result = await createAnnouncement({
    tenantId: tenant.id,
    title: body.title,
    body: body.body,
    sendEmail: body.email,
    actorId: actor.id,
  })
  await recordAudit({
    tenantId: tenant.id,
    actorId: actor.id,
    action: 'announcement.create',
    entity: 'announcement',
    entityId: result.announcement.id,
    after: { title: result.announcement.title, recipients: result.recipients, email: Boolean(body.email) },
  })
  return c.json(result, 201)
})

/** Perpanjang, reset kuota, atau cabut entitlement peserta. */
resellerRoutes.patch('/entitlements/:id', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  const body = z
    .object({
      action: z.enum(['extend', 'reset', 'revoke']),
      days: z.number().int().min(1).max(3650).optional(),
    })
    .parse(await c.req.json())

  const [ent] = await db
    .select()
    .from(entitlements)
    .where(and(eq(entitlements.id, c.req.param('id')), eq(entitlements.tenantId, tenant.id)))
    .limit(1)
  if (!ent) return c.json({ error: 'Entitlement tidak ditemukan' }, 404)

  const now = new Date()
  const patch: Record<string, any> = {}
  if (body.action === 'extend') {
    const days = body.days ?? 30
    const base = ent.expiresAt.getTime() > now.getTime() ? ent.expiresAt : now
    patch.expiresAt = new Date(base.getTime() + days * 24 * 60 * 60 * 1000)
    if (ent.status !== 'revoked') patch.status = 'active'
  } else if (body.action === 'reset') {
    if (ent.status === 'revoked') return c.json({ error: 'Akses sudah dicabut — perpanjang tidak akan mengaktifkannya kembali.' }, 400)
    patch.attemptsUsed = 0
    if (ent.expiresAt.getTime() > now.getTime()) patch.status = 'active'
  } else {
    patch.status = 'revoked'
  }

  const [updated] = await db
    .update(entitlements)
    .set(patch)
    .where(and(eq(entitlements.id, ent.id), eq(entitlements.tenantId, tenant.id)))
    .returning()

  await recordAudit({
    tenantId: tenant.id,
    actorId: actor.id,
    action: `entitlement.${body.action}`,
    entity: 'entitlement',
    entityId: ent.id,
    before: { status: ent.status, attemptsUsed: ent.attemptsUsed, expiresAt: ent.expiresAt },
    after: patch,
  })
  return c.json({ entitlement: updated })
})

/* --------------------------- impor peserta -------------------------- */

resellerRoutes.use(
  '/students/import',
  rateLimit({ kind: 'STRICT', scope: 'tenant:student-import', methods: ['POST'] }),
)

resellerRoutes.get('/students/import/template', async (c) => {
  const tenant = tenantOf(c)
  const rows = await db
    .select({ name: packages.name })
    .from(packages)
    .where(eq(packages.tenantId, tenant.id))
    .orderBy(asc(packages.sort))
    .limit(3)
  const csv = studentImportTemplateCsv(rows.map((row) => row.name))
  return c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="template-peserta-${tenant.slug}.csv"`,
  })
})

resellerRoutes.post('/students/import', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  const body = z
    .object({
      csv: z.string().min(1).max(2_000_000),
      dryRun: z.boolean().optional(),
    })
    .parse(await c.req.json())

  const result = await importStudentsCsv({
    tenantId: tenant.id,
    csv: body.csv,
    dryRun: body.dryRun,
    actorId: actor.id,
  })
  // Laporan validasi selalu 200 — bukan error transport.
  return c.json(result)
})

/* ------------------------------ voucher ----------------------------- */

resellerRoutes.get('/vouchers', async (c) => {
  const tenant = tenantOf(c)
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))
  const q = c.req.query('q') || undefined
  return c.json(await listVouchers(tenant.id, { page, limit, q }))
})

resellerRoutes.post('/vouchers', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  const body = z
    .object({
      packageId: z.string().min(3),
      count: z.number().int().min(1).max(100).default(1),
      prefix: z.string().max(20).optional(),
      maxUses: z.number().int().min(1).max(1000).optional(),
      durationDays: z.number().int().min(1).max(3650).optional().nullable(),
      attemptLimit: z.number().int().min(1).max(100).optional().nullable(),
      expiresAt: z.string().datetime().optional().nullable(),
      note: z.string().max(160).optional(),
    })
    .parse(await c.req.json())

  const [pkg] = await db
    .select()
    .from(packages)
    .where(and(eq(packages.id, body.packageId), eq(packages.tenantId, tenant.id)))
    .limit(1)
  if (!pkg) return c.json({ error: 'Paket tidak ditemukan' }, 404)

  let expiresAt: Date | null = null
  if (body.expiresAt) {
    expiresAt = new Date(body.expiresAt)
    if (Number.isNaN(expiresAt.getTime())) return c.json({ error: 'Tanggal kedaluwarsa tidak valid' }, 400)
    if (expiresAt <= new Date()) return c.json({ error: 'Tanggal kedaluwarsa harus di masa depan' }, 400)
  }

  const result = await createVoucherBatch({
    tenantId: tenant.id,
    pkg,
    count: body.count,
    prefix: body.prefix,
    maxUses: body.maxUses,
    durationDays: body.durationDays,
    attemptLimit: body.attemptLimit,
    expiresAt,
    note: body.note,
    actorId: actor.id,
  })

  await db.insert(auditLog).values({
    id: newId('aud'),
    tenantId: tenant.id,
    actorId: actor.id,
    action: 'voucher.create',
    entity: 'access_voucher',
    entityId: result.batchId,
    afterJson: {
      packageId: pkg.id,
      count: result.vouchers.length,
      maxUses: body.maxUses ?? 1,
      expiresAt: expiresAt?.toISOString() ?? null,
    },
  })

  return c.json({ batchId: result.batchId, vouchers: result.vouchers }, 201)
})

resellerRoutes.patch('/vouchers/:id', async (c) => {
  const tenant = tenantOf(c)
  const body = z.object({ status: z.enum(['active', 'disabled']) }).parse(await c.req.json())
  const [updated] = await db
    .update(accessVouchers)
    .set({ status: body.status })
    .where(and(eq(accessVouchers.id, c.req.param('id')), eq(accessVouchers.tenantId, tenant.id)))
    .returning()
  if (!updated) return c.json({ error: 'Voucher tidak ditemukan' }, 404)
  return c.json({ voucher: updated })
})

resellerRoutes.get('/vouchers/export', async (c) => {
  const tenant = tenantOf(c)
  const { vouchers } = await listVouchers(tenant.id, { page: 1, limit: 5000 })
  const headers = ['kode', 'paket', 'kuota', 'terpakai', 'berlaku_sampai', 'status', 'catatan']
  const rows = vouchers.map((voucher) => [
    voucher.code,
    voucher.packageName,
    voucher.maxUses,
    voucher.usedCount,
    voucher.expiresAt ? new Date(voucher.expiresAt).toISOString() : '',
    voucher.status,
    voucher.note ?? '',
  ])
  const csv = '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
  return c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="voucher-${tenant.slug}.csv"`,
  })
})

const csvCell = (value: unknown) => {
  const text = value == null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

resellerRoutes.get('/students/export', async (c) => {
  const tenant = tenantOf(c)
  const students = (
    await loadTenantStudents(tenant.id, {
      q: c.req.query('q') || undefined,
      classId: c.req.query('classId') || undefined,
      limit: 10000,
    })
  ).students
  const headers = ['nama', 'email', 'telepon', 'status', 'bergabung', 'attempt', 'pesanan_lunas', 'total_belanja', 'tag', 'sumber', 'catatan']
  const rows = students.map((student) => [
    student.name,
    student.email,
    student.phone ?? '',
    student.status,
    student.joinedAt instanceof Date ? student.joinedAt.toISOString() : student.joinedAt,
    student.attempts,
    student.paidOrders,
    student.lifetimeSpendIdr,
    student.tags.join(';'),
    student.source,
    student.note,
  ])
  const csv = '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
  return c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="peserta-${tenant.slug}.csv"`,
  })
})

resellerRoutes.patch('/students/:id/crm', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const body = z
    .object({
      tags: z.array(z.string().min(1).max(24)).max(12).optional(),
      note: z.string().max(2000).optional(),
      source: z.string().max(80).optional(),
      lastContactedAt: z.string().datetime().nullable().optional(),
    })
    .parse(await c.req.json())

  const [member] = await db
    .select({ id: tenantMembers.id })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenant.id),
        eq(tenantMembers.userId, c.req.param('id')),
        eq(tenantMembers.role, 'student'),
      ),
    )
    .limit(1)
  if (!member) return c.json({ error: 'Peserta tidak ditemukan' }, 404)

  const patch: Record<string, any> = {
    tags: body.tags ?? [],
    note: body.note ?? null,
    source: body.source ?? null,
    updatedBy: user.id,
    updatedAt: new Date(),
  }
  if (body.lastContactedAt !== undefined) {
    patch.lastContactedAt = body.lastContactedAt ? new Date(body.lastContactedAt) : null
  }

  const [profile] = await db
    .insert(studentProfiles)
    .values({
      tenantId: tenant.id,
      userId: c.req.param('id'),
      lastContactedAt: null,
      ...patch,
    })
    .onConflictDoUpdate({
      target: [studentProfiles.tenantId, studentProfiles.userId],
      set: patch,
    })
    .returning()

  return c.json({ profile })
})

/* ------------------------------ paket ------------------------------ */

resellerRoutes.get('/packages', async (c) => {
  const tenant = tenantOf(c)
  const rows = await db
    .select({ pkg: packages, exam: exams })
    .from(packages)
    .innerJoin(exams, eq(exams.id, packages.examId))
    .where(eq(packages.tenantId, tenant.id))
    .orderBy(asc(packages.sort), desc(packages.createdAt))
  return c.json({
    packages: rows.map(({ pkg, exam }) => ({ ...pkg, examTitle: exam.title })),
  })
})

const packageSchema = z.object({
  name: z.string().min(2).max(80),
  examId: z.string().min(3),
  description: z.string().max(500).optional(),
  priceIdr: z.number().int().min(0).max(100_000_000),
  durationDays: z.number().int().min(1).max(3650),
  attemptLimit: z.number().int().min(1).max(100),
  features: z.array(z.string().max(120)).max(12).default([]),
  isActive: z.boolean().default(true),
  sort: z.number().int().default(0),
})

resellerRoutes.post('/packages', async (c) => {
  const tenant = tenantOf(c)
  if (!(await canCreatePackage(tenant.id))) {
    return c.json({ error: 'Batas paket langganan tercapai. Tingkatkan paket untuk menambah paket.' }, 403)
  }
  const body = packageSchema.parse(await c.req.json())
  const [exam] = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, body.examId), eq(exams.tenantId, tenant.id)))
    .limit(1)
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan' }, 404)

  const [created] = await db
    .insert(packages)
    .values({
      id: newId('pkg'),
      tenantId: tenant.id,
      examId: exam.id,
      examType: exam.examType,
      name: body.name,
      description: body.description,
      priceIdr: body.priceIdr,
      durationDays: body.durationDays,
      attemptLimit: body.attemptLimit,
      featuresJson: body.features,
      isActive: body.isActive,
      sort: body.sort,
    })
    .returning()
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'package.create',
    entity: 'package',
    entityId: created.id,
    after: { name: created.name, priceIdr: created.priceIdr, durationDays: created.durationDays, attemptLimit: created.attemptLimit },
  })
  return c.json({ package: created }, 201)
})

resellerRoutes.patch('/packages/:id', async (c) => {
  const tenant = tenantOf(c)
  const body = packageSchema.partial().parse(await c.req.json())
  const patch: Record<string, any> = {}
  if (body.name !== undefined) patch.name = body.name
  if (body.description !== undefined) patch.description = body.description
  if (body.priceIdr !== undefined) patch.priceIdr = body.priceIdr
  if (body.durationDays !== undefined) patch.durationDays = body.durationDays
  if (body.attemptLimit !== undefined) patch.attemptLimit = body.attemptLimit
  if (body.features !== undefined) patch.featuresJson = body.features
  if (body.isActive !== undefined) patch.isActive = body.isActive
  if (body.sort !== undefined) patch.sort = body.sort
  if (body.examId !== undefined) {
    const [exam] = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, body.examId), eq(exams.tenantId, tenant.id)))
      .limit(1)
    if (!exam) return c.json({ error: 'Ujian tidak ditemukan' }, 404)
    patch.examId = exam.id
    patch.examType = exam.examType
  }
  const [updated] = await db
    .update(packages)
    .set(patch)
    .where(and(eq(packages.id, c.req.param('id')), eq(packages.tenantId, tenant.id)))
    .returning()
  if (!updated) return c.json({ error: 'Paket tidak ditemukan' }, 404)
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'package.update',
    entity: 'package',
    entityId: updated.id,
    after: patch,
  })
  return c.json({ package: updated })
})

resellerRoutes.delete('/packages/:id', async (c) => {
  const tenant = tenantOf(c)
  const [updated] = await db
    .update(packages)
    .set({ isActive: false })
    .where(and(eq(packages.id, c.req.param('id')), eq(packages.tenantId, tenant.id)))
    .returning({ id: packages.id, name: packages.name })
  if (updated) {
    await recordAudit({
      tenantId: tenant.id,
      actorId: c.get('user')?.id,
      action: 'package.deactivate',
      entity: 'package',
      entityId: updated.id,
      after: { name: updated.name },
    })
  }
  return c.json({ ok: true })
})

/* --------------------------- ujian (offering) --------------------------- */

resellerRoutes.get('/templates', async (c) => {
  const rows = await db
    .select()
    .from(examTemplates)
    .where(eq(examTemplates.status, 'active'))
    .orderBy(asc(examTemplates.examType), desc(examTemplates.version))
  return c.json({ templates: rows })
})

/** Dokumen administrasi ujian: kartu ujian, daftar hadir, berita acara. */
resellerRoutes.get('/exams/:examId/documents', async (c) => {
  const tenant = tenantOf(c)
  const result = await loadExamDocuments(tenant.id, c.req.param('examId'))
  if (!result) return c.json({ error: 'Ujian tidak ditemukan' }, 404)
  return c.json(result)
})

resellerRoutes.get('/exams', async (c) => {
  const tenant = tenantOf(c)
  const rows = await db
    .select({ exam: exams, template: examTemplates })
    .from(exams)
    .innerJoin(examTemplates, eq(examTemplates.id, exams.templateVersionId))
    .where(eq(exams.tenantId, tenant.id))
    .orderBy(desc(exams.createdAt))
  return c.json({
    exams: rows.map(({ exam, template }) => ({ ...exam, templateName: template.name, templateVersion: template.version })),
  })
})

const examSettingsSchema = z.object({
  maxViolations: z.number().int().min(1).max(20).optional(),
  blockCopy: z.boolean().optional(),
  blockPaste: z.boolean().optional(),
  blockContextMenu: z.boolean().optional(),
  maxConcurrent: z.number().int().min(0).max(10_000).optional(),
  passingScore: z.number().int().min(0).max(1000).optional(),
  autoRetake: z.boolean().optional(),
  lockDevice: z.boolean().optional(),
})

const examScheduleSchema = z.object({
  scheduleStart: z.string().datetime().nullable().optional(),
  scheduleEnd: z.string().datetime().nullable().optional(),
  accessToken: z.string().max(40).nullable().optional(),
})

function parseScheduleDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error('Tanggal jadwal tidak valid')
  return date
}

resellerRoutes.post('/exams', async (c) => {
  const tenant = tenantOf(c)
  const body = z
    .object({
      templateVersionId: z.string().min(3),
      title: z.string().min(2).max(120),
      description: z.string().max(500).optional(),
    })
    .merge(examScheduleSchema)
    .extend({ settings: examSettingsSchema.optional() })
    .parse(await c.req.json())

  const [template] = await db
    .select()
    .from(examTemplates)
    .where(and(eq(examTemplates.id, body.templateVersionId), eq(examTemplates.status, 'active')))
    .limit(1)
  if (!template) return c.json({ error: 'Template tidak aktif atau tidak ditemukan' }, 404)

  const scheduleStart = parseScheduleDate(body.scheduleStart)
  const scheduleEnd = parseScheduleDate(body.scheduleEnd)
  if (scheduleStart && scheduleEnd && scheduleEnd <= scheduleStart) {
    return c.json({ error: 'Jadwal selesai harus setelah jadwal mulai' }, 400)
  }

  const [created] = await db
    .insert(exams)
    .values({
      id: newId('exm'),
      tenantId: tenant.id,
      templateVersionId: template.id,
      examType: template.examType,
      title: body.title,
      description: body.description,
      isActive: true,
      scheduleStart,
      scheduleEnd,
      accessToken: normalizeAccessToken(body.accessToken) || null,
      settingsJson: body.settings ? resolveExamPolicy(body.settings) : null,
    })
    .returning()
  return c.json({ exam: created }, 201)
})

resellerRoutes.patch('/exams/:id', async (c) => {
  const tenant = tenantOf(c)
  const body = z
    .object({
      title: z.string().min(2).max(120).optional(),
      description: z.string().max(500).optional(),
      isActive: z.boolean().optional(),
    })
    .merge(examScheduleSchema)
    .extend({ settings: examSettingsSchema.optional() })
    .parse(await c.req.json())

  const [existing] = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, c.req.param('id')), eq(exams.tenantId, tenant.id)))
    .limit(1)
  if (!existing) return c.json({ error: 'Ujian tidak ditemukan' }, 404)

  const scheduleStart =
    body.scheduleStart !== undefined ? parseScheduleDate(body.scheduleStart) : existing.scheduleStart
  const scheduleEnd = body.scheduleEnd !== undefined ? parseScheduleDate(body.scheduleEnd) : existing.scheduleEnd
  if (scheduleStart && scheduleEnd && scheduleEnd <= scheduleStart) {
    return c.json({ error: 'Jadwal selesai harus setelah jadwal mulai' }, 400)
  }

  const patch: Record<string, any> = {}
  if (body.title !== undefined) patch.title = body.title
  if (body.description !== undefined) patch.description = body.description
  if (body.isActive !== undefined) patch.isActive = body.isActive
  if (body.scheduleStart !== undefined) patch.scheduleStart = scheduleStart
  if (body.scheduleEnd !== undefined) patch.scheduleEnd = scheduleEnd
  if (body.accessToken !== undefined) patch.accessToken = normalizeAccessToken(body.accessToken) || null
  if (body.settings !== undefined) {
    patch.settingsJson = resolveExamPolicy({ ...(existing.settingsJson ?? {}), ...body.settings })
  }

  const [updated] = await db
    .update(exams)
    .set(patch)
    .where(and(eq(exams.id, existing.id), eq(exams.tenantId, tenant.id)))
    .returning()
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'exam.update',
    entity: 'exam',
    entityId: updated.id,
    after: {
      title: updated.title,
      isActive: updated.isActive,
      scheduleStart: updated.scheduleStart,
      scheduleEnd: updated.scheduleEnd,
      tokenChanged: body.accessToken !== undefined,
      settings: updated.settingsJson ?? null,
    },
  })
  return c.json({ exam: updated })
})

/* ------------------------------ order ------------------------------ */

resellerRoutes.get('/orders', async (c) => {
  const tenant = tenantOf(c)
  const tab = c.req.query('status') || 'all'
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))
  const filters = [eq(orders.tenantId, tenant.id)]
  if (tab === 'paid') filters.push(inArray(orders.status, ['paid', 'fulfilled']))
  else if (tab === 'pending') filters.push(eq(orders.status, 'pending'))
  else if (tab === 'refunded') filters.push(eq(orders.status, 'refunded'))

  const [totalRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(...filters))

  const countRows = await db
    .select({ status: orders.status, n: sql<number>`count(*)::int` })
    .from(orders)
    .where(eq(orders.tenantId, tenant.id))
    .groupBy(orders.status)
  const counts = { all: 0, paid: 0, pending: 0, refunded: 0 }
  for (const row of countRows) {
    counts.all += row.n
    if (row.status === 'paid' || row.status === 'fulfilled') counts.paid += row.n
    else if (row.status === 'pending') counts.pending += row.n
    else if (row.status === 'refunded') counts.refunded += row.n
  }

  const rows = await db
    .select({ order: orders, pkg: packages, user: users })
    .from(orders)
    .innerJoin(packages, eq(packages.id, orders.packageId))
    .innerJoin(users, eq(users.id, orders.userId))
    .where(and(...filters))
    .orderBy(desc(orders.createdAt))
    .limit(limit)
    .offset((page - 1) * limit)
  return c.json({
    total: totalRow?.n ?? 0,
    page,
    limit,
    counts,
    orders: rows.map(({ order, pkg, user }) => ({
      ...order,
      packageName: pkg.name,
      studentName: user.name,
      studentEmail: user.email,
    })),
  })
})

/** Staf tenant bisa mengirim ulang tautan akses dari meja bantuan. */
resellerRoutes.post('/orders/:id/resend-access', async (c) => {
  const tenant = tenantOf(c)
  const [row] = await db
    .select({ order: orders, pkg: packages, user: users })
    .from(orders)
    .innerJoin(packages, eq(packages.id, orders.packageId))
    .innerJoin(users, eq(users.id, orders.userId))
    .where(and(eq(orders.tenantId, tenant.id), eq(orders.id, c.req.param('id'))))
    .limit(1)
  if (!row) return c.json({ error: 'Pesanan tidak ditemukan' }, 404)

  if (row.user.status === 'active') {
    const token = newToken()
    await db.insert(passwordResets).values({
      id: newId('rst'),
      userId: row.user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    })
    queueMail(
      resetPasswordMail({
        to: row.user.email,
        name: row.user.name,
        url: `${config.publicBaseUrl}/reset?token=${encodeURIComponent(token)}`,
        brand: tenant.name,
        brandColor: (tenant.brandJson as any)?.primary,
        statusUrl: tenantUrl(tenant, `/status-pesanan?invoice=${encodeURIComponent(row.order.invoiceNo)}&email=${encodeURIComponent(row.user.email)}`),
      }),
      { tenantId: tenant.id },
    )
  }

  return c.json({ ok: true, message: 'Tautan akses dikirim ke email siswa.' })
})

/**
 * Tindak lanjut refund/chargeback: cabut entitlement dari order yang sudah
 * ditandai `refunded` oleh webhook, dan nonaktifkan sertifikat yang terbit
 * dari attempt peserta tersebut.
 */
resellerRoutes.post('/orders/:id/revoke-access', async (c) => {
  const tenant = tenantOf(c)
  const actor = c.get('user')!
  const body = z.object({ reason: z.string().min(3).max(300).optional() }).parse(await c.req.json().catch(() => ({})))

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, c.req.param('id')), eq(orders.tenantId, tenant.id)))
    .limit(1)
  if (!order) return c.json({ error: 'Pesanan tidak ditemukan' }, 404)
  if (order.status !== 'refunded') {
    return c.json({ error: 'Hanya pesanan berstatus refunded yang bisa dicabut aksesnya' }, 400)
  }

  const reason = body.reason?.trim() || `Refund/chargeback ${order.invoiceNo}`
  const { revokedEntitlements, revokedCertificates } = await revokeOrderAccess(tenant.id, order.id, reason)

  await recordAudit({
    tenantId: tenant.id,
    actorId: actor.id,
    action: 'order.revoke_access',
    entity: 'order',
    entityId: order.id,
    after: { invoiceNo: order.invoiceNo, revokedEntitlements, revokedCertificates, reason },
  })

  return c.json({ ok: true, revokedEntitlements, revokedCertificates })
})

/* -------------------------- pengajuan refund -------------------------- */

resellerRoutes.get('/refunds', async (c) => {
  const tenant = tenantOf(c)
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))
  const status = c.req.query('status') || undefined
  const q = c.req.query('q')?.trim() || undefined

  const filters = [eq(refundRequests.tenantId, tenant.id)]
  if (status === 'pending' || status === 'approved' || status === 'rejected') {
    filters.push(eq(refundRequests.status, status))
  }
  if (q) {
    filters.push(sql`(lower(${orders.invoiceNo}) like ${`%${q.toLowerCase()}%`} or lower(${users.email}) like ${`%${q.toLowerCase()}%`})`)
  }
  const where = and(...filters)

  const [countRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(refundRequests)
    .innerJoin(orders, eq(orders.id, refundRequests.orderId))
    .innerJoin(users, eq(users.id, refundRequests.userId))
    .where(where)
  const rows = await db
    .select({
      request: refundRequests,
      invoiceNo: orders.invoiceNo,
      amountIdr: orders.amountIdr,
      orderStatus: orders.status,
      name: users.name,
      email: users.email,
    })
    .from(refundRequests)
    .innerJoin(orders, eq(orders.id, refundRequests.orderId))
    .innerJoin(users, eq(users.id, refundRequests.userId))
    .where(where)
    .orderBy(desc(refundRequests.createdAt))
    .limit(limit)
    .offset((page - 1) * limit)

  const countRows = await db
    .select({ status: refundRequests.status, n: sql<number>`count(*)::int` })
    .from(refundRequests)
    .where(eq(refundRequests.tenantId, tenant.id))
    .groupBy(refundRequests.status)
  const counts = { all: 0, pending: 0, approved: 0, rejected: 0 }
  for (const row of countRows) {
    counts.all += row.n
    if (row.status === 'pending' || row.status === 'approved' || row.status === 'rejected') counts[row.status] = row.n
  }

  return c.json({
    refunds: rows.map(({ request, invoiceNo, amountIdr, orderStatus, name, email }) => ({
      id: request.id,
      orderId: request.orderId,
      invoiceNo,
      amountIdr,
      orderStatus,
      userId: request.userId,
      name,
      email,
      reason: request.reason,
      status: request.status,
      reviewNote: request.reviewNote,
      reviewedBy: request.reviewedBy,
      reviewedAt: request.reviewedAt,
      createdAt: request.createdAt,
    })),
    total: countRow?.n ?? 0,
    page,
    limit,
    counts,
  })
})

async function loadPendingRefund(c: any) {
  const tenant = tenantOf(c)
  const [row] = await db
    .select({ request: refundRequests, order: orders })
    .from(refundRequests)
    .innerJoin(orders, eq(orders.id, refundRequests.orderId))
    .where(
      and(
        eq(refundRequests.id, c.req.param('id')),
        eq(refundRequests.tenantId, tenant.id),
      ),
    )
    .limit(1)
  if (!row || row.request.status !== 'pending') return null
  return { tenant, ...row }
}

resellerRoutes.post('/refunds/:id/approve', async (c) => {
  const actor = c.get('user')!
  const body = z.object({ reviewNote: z.string().max(500).optional() }).parse(await c.req.json().catch(() => ({})))
  const found = await loadPendingRefund(c)
  if (!found) return c.json({ error: 'Pengajuan refund tidak ditemukan atau sudah diproses' }, 404)
  const { tenant, request, order } = found

  const now = new Date()
  const reason = body.reviewNote?.trim() || `Refund disetujui untuk ${order.invoiceNo}`
  if (order.status !== 'refunded') {
    await db
      .update(orders)
      .set({ status: 'refunded', reversedAt: now })
      .where(and(eq(orders.id, order.id), eq(orders.tenantId, tenant.id)))
  }
  const revoked = await revokeOrderAccess(tenant.id, order.id, reason)
  await db
    .update(refundRequests)
    .set({
      status: 'approved',
      reviewNote: body.reviewNote?.trim() || null,
      reviewedBy: actor.id,
      reviewedAt: now,
    })
    .where(eq(refundRequests.id, request.id))
  await db.insert(notifications).values({
    id: newId('ntf'),
    tenantId: tenant.id,
    userId: request.userId,
    type: 'refund_approved',
    title: 'Pengajuan refund disetujui',
    body: `Refund untuk ${order.invoiceNo} telah disetujui. Akses terkait dinonaktifkan.`,
    href: `/${tenant.slug}/app/pesanan`,
  })
  void sendPushToUsers([request.userId], {
    title: 'Refund disetujui',
    body: `Pengajuan refund ${order.invoiceNo} telah disetujui.`,
    url: `/${tenant.slug}/app/pesanan`,
    tag: `refund-${request.id}`,
  }).catch(() => {})
  await recordAudit({
    tenantId: tenant.id,
    actorId: actor.id,
    action: 'refund.approve',
    entity: 'refund_request',
    entityId: request.id,
    after: { invoiceNo: order.invoiceNo, ...revoked },
  })
  return c.json({ ok: true, ...revoked })
})

resellerRoutes.post('/refunds/:id/reject', async (c) => {
  const actor = c.get('user')!
  const body = z.object({ reviewNote: z.string().min(3).max(500) }).parse(await c.req.json())
  const found = await loadPendingRefund(c)
  if (!found) return c.json({ error: 'Pengajuan refund tidak ditemukan atau sudah diproses' }, 404)
  const { tenant, request, order } = found

  const now = new Date()
  await db
    .update(refundRequests)
    .set({
      status: 'rejected',
      reviewNote: body.reviewNote.trim(),
      reviewedBy: actor.id,
      reviewedAt: now,
    })
    .where(eq(refundRequests.id, request.id))
  await db.insert(notifications).values({
    id: newId('ntf'),
    tenantId: tenant.id,
    userId: request.userId,
    type: 'refund_rejected',
    title: 'Pengajuan refund ditolak',
    body: `Refund untuk ${order.invoiceNo} tidak disetujui: ${body.reviewNote.trim()}`.slice(0, 240),
    href: `/${tenant.slug}/app/pesanan`,
  })
  void sendPushToUsers([request.userId], {
    title: 'Refund ditolak',
    body: `Pengajuan refund ${order.invoiceNo} tidak disetujui.`,
    url: `/${tenant.slug}/app/pesanan`,
    tag: `refund-${request.id}`,
  }).catch(() => {})
  await recordAudit({
    tenantId: tenant.id,
    actorId: actor.id,
    action: 'refund.reject',
    entity: 'refund_request',
    entityId: request.id,
    after: { invoiceNo: order.invoiceNo, reviewNote: body.reviewNote.trim() },
  })
  return c.json({ ok: true })
})

resellerRoutes.get('/ledger', async (c) => {
  const tenant = tenantOf(c)
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))
  const [countRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(ledger)
    .where(eq(ledger.tenantId, tenant.id))
  const rows = await db
    .select()
    .from(ledger)
    .where(eq(ledger.tenantId, tenant.id))
    .orderBy(desc(ledger.createdAt))
    .limit(limit)
    .offset((page - 1) * limit)
  return c.json({ ledger: rows, total: countRow?.n ?? 0, page, limit, balanceIdr: tenant.balanceIdr })
})

resellerRoutes.get('/payouts', async (c) => {
  const tenant = tenantOf(c)
  const rows = await db
    .select()
    .from(payouts)
    .where(eq(payouts.tenantId, tenant.id))
    .orderBy(desc(payouts.createdAt))
  return c.json({ payouts: rows, balanceIdr: tenant.balanceIdr })
})

resellerRoutes.post('/payouts', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const body = z
    .object({
      amountIdr: z.number().int().min(50_000),
      bank: z.string().min(2).max(40),
      number: z.string().min(4).max(40),
      holder: z.string().min(2).max(80),
    })
    .parse(await c.req.json())

  if (body.amountIdr > tenant.balanceIdr) return c.json({ error: 'Saldo tidak mencukupi' }, 400)

  const [created] = await db
    .insert(payouts)
    .values({
      id: newId('pay'),
      tenantId: tenant.id,
      amountIdr: body.amountIdr,
      method: 'bank_transfer',
      accountJson: { bank: body.bank, number: body.number, holder: body.holder },
      status: 'pending',
      requestedBy: user.id,
    })
    .returning()
  await recordAudit({
    tenantId: tenant.id,
    actorId: user.id,
    action: 'payout.request',
    entity: 'payout',
    entityId: created.id,
    after: { amountIdr: created.amountIdr, bank: body.bank },
  })
  return c.json({ payout: created }, 201)
})

/* ----------------------------- attempt ----------------------------- */

resellerRoutes.get('/attempts', async (c) => {
  const tenant = tenantOf(c)
  const flaggedOnly = c.req.query('flagged') === '1'
  const examId = c.req.query('examId') || undefined
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))
  const filters = [eq(attempts.tenantId, tenant.id)]
  if (flaggedOnly) filters.push(eq(attempts.flagged, true))
  if (examId) filters.push(eq(attempts.examId, examId))
  const classId = c.req.query('classId') || undefined
  if (classId) {
    const memberIds = (
      await db
        .select({ userId: classMembers.userId })
        .from(classMembers)
        .where(and(eq(classMembers.tenantId, tenant.id), eq(classMembers.classId, classId)))
    ).map((row) => row.userId)
    if (!memberIds.length) return c.json({ total: 0, page, limit, attempts: [] })
    filters.push(inArray(attempts.userId, memberIds))
  }

  const [totalRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(attempts)
    .innerJoin(exams, eq(exams.id, attempts.examId))
    .innerJoin(users, eq(users.id, attempts.userId))
    .where(and(...filters))

  const rows = await db
    .select({ attempt: attempts, exam: exams, user: users })
    .from(attempts)
    .innerJoin(exams, eq(exams.id, attempts.examId))
    .innerJoin(users, eq(users.id, attempts.userId))
    .where(and(...filters))
    .orderBy(desc(attempts.startedAt))
    .limit(limit)
    .offset((page - 1) * limit)
  return c.json({
    total: totalRow?.n ?? 0,
    page,
    limit,
    attempts: rows.map(({ attempt, exam, user }) => ({
      id: attempt.id,
      student: user.name,
      email: user.email,
      examTitle: exam.title,
      status: attempt.status,
      totalScore: attempt.totalScore,
      band: attempt.band,
      flagged: attempt.flagged,
      integrityScore: attempt.integrityScore,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
    })),
  })
})

/* ------------------------- ekspor hasil ujian ------------------------ */

resellerRoutes.get('/results', async (c) => {
  const tenant = tenantOf(c)
  const examId = c.req.query('examId') || undefined
  const status = (c.req.query('status') || undefined) as any
  const classId = c.req.query('classId') || undefined
  const rows = await loadTenantResults(tenant.id, { examId, status, classId })
  return c.json({ results: rows, summary: summarizeResults(rows) })
})

resellerRoutes.get('/results/export', async (c) => {
  const tenant = tenantOf(c)
  const examId = c.req.query('examId') || undefined
  const status = (c.req.query('status') || undefined) as any
  const classId = c.req.query('classId') || undefined
  const rows = await loadTenantResults(tenant.id, { examId, status, classId })
  return c.body(resultsCsv(rows), 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="hasil-ujian-${tenant.slug}.csv"`,
  })
})

resellerRoutes.get('/attempts/:id', async (c) => {
  const tenant = tenantOf(c)
  const [row] = await db
    .select({ attempt: attempts, exam: exams, user: users })
    .from(attempts)
    .innerJoin(exams, eq(exams.id, attempts.examId))
    .innerJoin(users, eq(users.id, attempts.userId))
    .where(and(eq(attempts.id, c.req.param('id')), eq(attempts.tenantId, tenant.id)))
    .limit(1)
  if (!row) return c.json({ error: 'Attempt tidak ditemukan' }, 404)

  const violations = await db
    .select()
    .from(attemptViolations)
    .where(eq(attemptViolations.attemptId, row.attempt.id))
    .orderBy(asc(attemptViolations.at))

  const items = await db
    .select({ item: attemptItems, answer: answersTable, question: questionBank })
    .from(attemptItems)
    .leftJoin(answersTable, eq(answersTable.attemptItemId, attemptItems.id))
    .innerJoin(questionBank, eq(questionBank.id, attemptItems.questionId))
    .where(eq(attemptItems.attemptId, row.attempt.id))
    .orderBy(asc(attemptItems.position))

  return c.json({
    attempt: { ...row.attempt, studentName: row.user.name, studentEmail: row.user.email, examTitle: row.exam.title },
    violations: violations.map((v) => ({
      ...v,
      label: VIOLATION_LABEL[v.type as keyof typeof VIOLATION_LABEL]?.id ?? v.type,
    })),
    items: items.map(({ item, answer, question }) => ({
      id: item.id,
      position: item.position,
      stem: question.stem,
      type: question.type,
      correct: question.correctJson,
      response: answer?.responseJson ?? null,
      isCorrect: answer?.isCorrect ?? null,
      scoreRaw: answer?.scoreRaw ?? null,
      gradedBy: answer?.gradedBy ?? null,
      points: item.pointsSnapshot,
      explanation: question.explanation,
    })),
  })
})

resellerRoutes.post('/attempts/:id/invalidate', async (c) => {
  const tenant = tenantOf(c)
  const body = z.object({ reason: z.string().min(3).max(300) }).parse(await c.req.json())
  const [updated] = await db
    .update(attempts)
    .set({
      status: 'invalidated',
      flagged: true,
      flagReasons: sql`${attempts.flagReasons} || ${JSON.stringify([`invalidated: ${body.reason}`])}::jsonb`,
    })
    .where(and(eq(attempts.id, c.req.param('id')), eq(attempts.tenantId, tenant.id)))
    .returning()
  if (!updated) return c.json({ error: 'Attempt tidak ditemukan' }, 404)
  return c.json({ ok: true })
})

resellerRoutes.post('/attempts/:id/grade', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const body = z
    .object({ scores: z.array(z.object({ itemId: z.string(), band: z.number().min(0).max(9) })).min(1) })
    .parse(await c.req.json())

  const [attempt] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.id, c.req.param('id')), eq(attempts.tenantId, tenant.id)))
    .limit(1)
  if (!attempt) return c.json({ error: 'Attempt tidak ditemukan' }, 404)

  for (const row of body.scores) {
    await db
      .update(answersTable)
      .set({
        scoreRaw: Math.round(row.band * 10),
        gradedBy: user.id,
        gradedAt: new Date(),
      })
      .where(and(eq(answersTable.attemptItemId, row.itemId), eq(answersTable.attemptId, attempt.id)))
  }

  const result = await finalizeAttempt(attempt.id, { force: true })
  return c.json({ ok: true, result })
})

/**
 * Saran skor esai berbantuan AI. Hanya mengembalikan band + alasan; tidak
 * mengubah nilai tersimpan. Guru tetap menyimpan lewat `POST /attempts/:id/grade`.
 */
resellerRoutes.post('/attempts/:id/ai-suggest', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const body = z
    .object({ itemId: z.string().min(1), language: z.enum(['id', 'en']).optional() })
    .parse(await c.req.json())
  const language = body.language ?? 'id'
  const msg = (id: string, en: string) => (language === 'en' ? en : id)

  const [attempt] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.id, c.req.param('id')), eq(attempts.tenantId, tenant.id)))
    .limit(1)
  if (!attempt) return c.json({ error: msg('Attempt tidak ditemukan', 'Attempt not found') }, 404)

  const [row] = await db
    .select({ item: attemptItems, answer: answersTable, question: questionBank })
    .from(attemptItems)
    .leftJoin(answersTable, eq(answersTable.attemptItemId, attemptItems.id))
    .innerJoin(questionBank, eq(questionBank.id, attemptItems.questionId))
    .where(and(eq(attemptItems.id, body.itemId), eq(attemptItems.attemptId, attempt.id)))
    .limit(1)
  if (!row) return c.json({ error: msg('Soal tidak ditemukan pada attempt ini', 'Question not found in this attempt') }, 404)
  if (row.question.type !== 'essay') {
    return c.json(
      { error: msg('Penilaian AI hanya mendukung soal esai', 'AI grading only supports essay questions'), code: 'unsupported_type' },
      400,
    )
  }

  const response = row.answer?.responseJson
  const answerText = typeof response?.text === 'string' ? response.text.trim() : ''
  if (!answerText) {
    return c.json({ error: msg('Jawaban peserta kosong', 'Student response is empty'), code: 'empty_answer' }, 400)
  }

  try {
    const quota = await tenantAiQuota(tenant.id)
    if (quota.exceeded) {
      return c.json(
        {
          error: msg(
            `Batas saran AI bulan ini sudah tercapai (${quota.used}/${quota.limit}). Naikkan batas di Pengaturan atau nilai manual.`,
            `Monthly AI suggestion limit reached (${quota.used}/${quota.limit}). Raise the limit in Settings or grade manually.`,
          ),
          code: 'ai_limit_reached',
        },
        429,
      )
    }

    const { config: aiConfig } = await resolveTenantAiConfig(tenant.id)
    const suggestion = await gradeWithProvider(
      {
        stem: row.question.stem,
        instructions: row.question.explanation,
        rubric: row.answer?.rubricJson ?? null,
        answer: answerText,
        language,
      },
      aiConfig,
    )

    await db.insert(attemptEvents).values({
      id: newId('aev'),
      attemptId: attempt.id,
      type: 'ai_suggestion',
      payloadJson: {
        itemId: row.item.id,
        band: suggestion.band,
        provider: suggestion.provider,
        model: suggestion.model,
        rationale: suggestion.rationale,
      },
    })
    await recordAudit({
      tenantId: tenant.id,
      actorId: user.id,
      action: 'attempt.ai_suggest',
      entity: 'attempt',
      entityId: attempt.id,
      after: { itemId: row.item.id, band: suggestion.band, provider: suggestion.provider, model: suggestion.model },
    })

    return c.json({ suggestion: { itemId: row.item.id, ...suggestion } })
  } catch (error) {
    if (error instanceof AiGraderError) {
      const status = error.code === 'not_configured' ? 503 : 502
      return c.json({ error: aiErrorMessage(error.code, language), code: error.code }, status)
    }
    throw error
  }
})

resellerRoutes.get('/ai-settings', async (c) => {
  const tenant = tenantOf(c)
  return c.json(await aiSettingsView(tenant.id))
})

resellerRoutes.put('/ai-settings', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const body = z
    .object({
      provider: z.enum(['inherit', 'openai-compatible', 'anthropic', 'gemini', 'ollama']),
      apiKey: z.string().max(500).optional(),
      model: z.string().max(120).optional(),
      baseUrl: z.string().max(300).optional(),
      monthlyLimit: z.number().int().min(0).max(1_000_000).optional(),
      autoGrade: z.boolean().optional(),
    })
    .parse(await c.req.json())
  try {
    return c.json(await saveTenantAiSettings(tenant.id, body, user.id))
  } catch (error) {
    if (error instanceof AiSettingsError) return c.json({ error: error.message }, error.status)
    throw error
  }
})

resellerRoutes.post('/ai-settings/test', async (c) => {
  const tenant = tenantOf(c)
  const body = await c.req.json().catch(() => ({}))
  const language = body?.language === 'en' ? 'en' : 'id'
  try {
    return c.json({ result: await testTenantAiConnection(tenant.id, language) })
  } catch (error) {
    if (error instanceof AiGraderError) {
      const status = error.code === 'not_configured' ? 503 : 502
      return c.json({ error: aiErrorMessage(error.code, language), code: error.code }, status)
    }
    if (error instanceof AiSettingsError) return c.json({ error: error.message }, error.status)
    throw error
  }
})

resellerRoutes.get('/certificate-template', async (c) => {
  const tenant = tenantOf(c)
  return c.json(await getCertificateTemplate(tenant.id))
})

resellerRoutes.patch('/certificate-template', async (c) => {
  const tenant = tenantOf(c)
  try {
    return c.json(await saveCertificateTemplate(tenant.id, await c.req.json()))
  } catch (err) {
    if (err instanceof CertificateTemplateError) return c.json({ error: err.message }, err.status)
    throw err
  }
})

resellerRoutes.get('/certificates', async (c) => {
  const tenant = tenantOf(c)
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))
  const q = c.req.query('q')?.trim().toLowerCase() || undefined
  const filters = [eq(certificates.tenantId, tenant.id)]
  if (q) {
    filters.push(sql`(lower(${certificates.serial}) like ${`%${q}%`} or lower(${certificates.holderName}) like ${`%${q}%`})`)
  }
  const where = and(...filters)

  const [countRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(certificates)
    .where(where)
  const rows = await db
    .select()
    .from(certificates)
    .where(where)
    .orderBy(desc(certificates.issuedAt))
    .limit(limit)
    .offset((page - 1) * limit)
  return c.json({ certificates: rows, total: countRow?.n ?? 0, page, limit })
})

resellerRoutes.post('/certificates/:id/revoke', async (c) => {
  const tenant = tenantOf(c)
  const body = z.object({ reason: z.string().min(3).max(300) }).parse(await c.req.json())
  const [updated] = await db
    .update(certificates)
    .set({ status: 'revoked', revokedAt: new Date(), revokedReason: body.reason })
    .where(and(eq(certificates.id, c.req.param('id')), eq(certificates.tenantId, tenant.id)))
    .returning()
  if (!updated) return c.json({ error: 'Sertifikat tidak ditemukan' }, 404)
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'certificate.revoke',
    entity: 'certificate',
    entityId: updated.id,
    after: { serial: updated.serial, reason: body.reason },
  })
  return c.json({ certificate: updated })
})

/* --------------------------- website builder --------------------------- */

resellerRoutes.get('/site', async (c) => {
  const tenant = tenantOf(c)
  const [doc] = await db
    .select()
    .from(siteDocuments)
    .where(eq(siteDocuments.tenantId, tenant.id))
    .limit(1)

  return c.json({
    draft: doc?.draftJson ?? defaultSiteDocument(tenant.name),
    published: doc?.publishedJson ?? null,
    version: doc?.version ?? 1,
    publishedAt: doc?.publishedAt ?? null,
  })
})

resellerRoutes.put('/site/draft', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const body = z.object({ site: z.any() }).parse(await c.req.json())
  const site = body.site
  if (!site || !Array.isArray(site.blocks)) return c.json({ error: 'Struktur halaman tidak valid' }, 422)

  const [existing] = await db
    .select()
    .from(siteDocuments)
    .where(eq(siteDocuments.tenantId, tenant.id))
    .limit(1)

  if (existing) {
    await db
      .update(siteDocuments)
      .set({ draftJson: site, updatedAt: new Date(), updatedBy: user.id })
      .where(eq(siteDocuments.id, existing.id))
  } else {
    await db.insert(siteDocuments).values({
      id: newId('doc'),
      tenantId: tenant.id,
      draftJson: site,
      version: 1,
      updatedBy: user.id,
    })
  }
  return c.json({ ok: true, savedAt: new Date().toISOString() })
})

resellerRoutes.post('/site/publish', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const [doc] = await db
    .select()
    .from(siteDocuments)
    .where(eq(siteDocuments.tenantId, tenant.id))
    .limit(1)
  if (!doc?.draftJson) return c.json({ error: 'Belum ada draft untuk dipublikasikan' }, 400)

  const version = (doc.version ?? 1) + 1
  await db.transaction(async (tx) => {
    await tx
      .update(siteDocuments)
      .set({
        publishedJson: doc.draftJson,
        version,
        publishedAt: new Date(),
        updatedAt: new Date(),
        updatedBy: user.id,
      })
      .where(eq(siteDocuments.id, doc.id))
    await tx.insert(siteRevisions).values({
      id: newId('rev'),
      tenantId: tenant.id,
      json: doc.draftJson,
      createdBy: user.id,
    })
  })
  return c.json({ ok: true, version })
})

/* ------------------------------ upload ------------------------------ */

resellerRoutes.post('/uploads', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const body = await c.req.parseBody()
  const file = body.file
  if (!(file instanceof File)) return c.json({ error: 'File tidak ditemukan' }, 400)
  const invalid = validateUpload(file.type, file.size)
  if (invalid) return c.json({ error: invalid }, 422)

  const key = buildKey(tenant.id, file.type, file.name)
  const stored = await putObject({
    key,
    body: await file.arrayBuffer(),
    mime: file.type,
    size: file.size,
  })
  const { uploads } = await import('../db/schema')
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

/* ------------------------------ settings ------------------------------ */

resellerRoutes.patch('/settings', async (c) => {
  const tenant = tenantOf(c)
  const body = z
    .object({
      name: z.string().min(2).max(80).optional(),
      description: z.string().max(500).optional(),
      logoUrl: z.string().max(500).optional(),
      defaultLocale: z.enum(['id', 'en']).optional(),
      brand: z.record(z.any()).optional(),
      contact: z.record(z.any()).optional(),
    })
    .parse(await c.req.json())

  const patch: Record<string, any> = {}
  if (body.name !== undefined) patch.name = body.name
  if (body.description !== undefined) patch.description = body.description
  if (body.logoUrl !== undefined) patch.logoUrl = body.logoUrl
  if (body.defaultLocale !== undefined) patch.defaultLocale = body.defaultLocale
  if (body.brand !== undefined) patch.brandJson = body.brand
  if (body.contact !== undefined) patch.contactJson = body.contact

  const [updated] = await db.update(tenants).set(patch).where(eq(tenants.id, tenant.id)).returning()
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'tenant.settings_update',
    entity: 'tenant',
    entityId: tenant.id,
    after: Object.keys(patch).length ? patch : { noop: true },
  })
  return c.json({ tenant: updated })
})

/* --------------------------- domain kustom tenant --------------------------- */

resellerRoutes.get('/domain', async (c) => {
  const tenant = tenantOf(c)
  return c.json({ domain: customDomainView(tenant) })
})

resellerRoutes.put('/domain', async (c) => {
  const tenant = tenantOf(c)
  const body = z.object({ domain: z.string().min(4).max(300) }).parse(await c.req.json())
  const domain = normalizeDomainInput(body.domain)
  if (!isValidDomain(domain)) {
    return c.json({ error: 'Format domain tidak valid. Contoh: ujian.lpkcerdas.id' }, 400)
  }
  if (isReservedDomain(domain)) {
    return c.json({ error: 'Domain tersebut tidak dapat dipakai sebagai domain kustom.' }, 400)
  }
  const [clash] = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(and(eq(tenants.customDomain, domain), ne(tenants.id, tenant.id)))
    .limit(1)
  if (clash) return c.json({ error: 'Domain sudah dipakai tenant lain.' }, 409)

  if (tenant.customDomain && tenant.customDomain !== domain && tenant.customDomainCfId) {
    await cfDeleteCustomHostname(tenant.customDomainCfId).catch(() => {})
  }

  let cfId: string | null = null
  let warning: string | null = null
  if (cloudflareConfigured()) {
    try {
      const created = await cfCreateCustomHostname(domain)
      cfId = created.id
    } catch (error) {
      warning = `Cloudflare for SaaS: ${error instanceof Error ? error.message : 'gagal mendaftarkan hostname'}`
    }
  }

  const token = randomBytes(16).toString('hex')
  const [updated] = await db
    .update(tenants)
    .set({
      customDomain: domain,
      customDomainToken: token,
      customDomainVerifiedAt: null,
      customDomainCheckedAt: null,
      customDomainCfId: cfId,
    })
    .where(eq(tenants.id, tenant.id))
    .returning()
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'tenant.domain_set',
    entity: 'tenant',
    entityId: tenant.id,
    before: tenant.customDomain ? { domain: tenant.customDomain } : undefined,
    after: { domain },
  })
  return c.json({ domain: customDomainView(updated), warning })
})

resellerRoutes.delete('/domain', async (c) => {
  const tenant = tenantOf(c)
  if (tenant.customDomainCfId) {
    await cfDeleteCustomHostname(tenant.customDomainCfId).catch(() => {})
  }
  const [updated] = await db
    .update(tenants)
    .set({
      customDomain: null,
      customDomainToken: null,
      customDomainVerifiedAt: null,
      customDomainCheckedAt: null,
      customDomainCfId: null,
    })
    .where(eq(tenants.id, tenant.id))
    .returning()
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'tenant.domain_remove',
    entity: 'tenant',
    entityId: tenant.id,
    before: { domain: tenant.customDomain },
  })
  return c.json({ domain: customDomainView(updated) })
})

resellerRoutes.post('/domain/verify', async (c) => {
  const tenant = tenantOf(c)
  if (!tenant.customDomain) return c.json({ error: 'Belum ada domain kustom yang diatur.' }, 400)
  const result = await verifyCustomDomain(tenant)
  const [updated] = await db
    .update(tenants)
    .set({
      customDomainVerifiedAt: result.verified ? new Date() : null,
      customDomainCheckedAt: new Date(),
    })
    .where(eq(tenants.id, tenant.id))
    .returning()
  if (result.verified) {
    await recordAudit({
      tenantId: tenant.id,
      actorId: c.get('user')?.id,
      action: 'tenant.domain_verify',
      entity: 'tenant',
      entityId: tenant.id,
      after: { domain: tenant.customDomain },
    })
  }
  return c.json({ domain: customDomainView(updated), verified: result.verified, checks: result.checks, detail: result.detail })
})

/* ------------------------------- promo ------------------------------- */

resellerRoutes.get('/promo', async (c) => {
  const tenant = tenantOf(c)
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))
  const q = c.req.query('q')?.trim().toLowerCase() || undefined
  const filters = [eq(promoCodes.tenantId, tenant.id)]
  if (q) filters.push(sql`lower(${promoCodes.code}) like ${`%${q}%`}`)
  const where = and(...filters)

  const [countRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(promoCodes)
    .where(where)
  const rows = await db
    .select()
    .from(promoCodes)
    .where(where)
    .orderBy(desc(promoCodes.createdAt))
    .limit(limit)
    .offset((page - 1) * limit)
  const used = await db
    .select({ promoId: promoRedemptions.promoId, n: sql<number>`count(*)::int` })
    .from(promoRedemptions)
    .where(eq(promoRedemptions.tenantId, tenant.id))
    .groupBy(promoRedemptions.promoId)
  const usedMap = new Map(used.map((row) => [row.promoId, row.n]))
  return c.json({
    promos: rows.map((row) => ({ ...row, redemptionCount: usedMap.get(row.id) ?? 0 })),
    total: countRow?.n ?? 0,
    page,
    limit,
  })
})

resellerRoutes.post('/promo', async (c) => {
  const tenant = tenantOf(c)
  const { allowed, tier } = await assertFeature(tenant.id, 'promo')
  if (!allowed) return c.json({ error: `Kode promo tersedia mulai paket Starter. Paket Anda: ${TIER_LABEL[tier]}.` }, 403)
  const body = z
    .object({
      code: z.string().min(3).max(24),
      type: z.enum(['percent', 'fixed']),
      value: z.number().int().positive(),
      minPurchaseIdr: z.number().int().min(0).optional(),
      maxDiscountIdr: z.number().int().positive().nullable().optional(),
      usageLimit: z.number().int().positive().nullable().optional(),
      expiresAt: z.string().datetime().nullable().optional(),
      note: z.string().max(160).optional(),
    })
    .parse(await c.req.json())

  const code = body.code.trim().toUpperCase()
  if (!/^[A-Z0-9-]{3,24}$/.test(code)) {
    return c.json({ error: 'Kode hanya boleh huruf, angka, dan tanda hubung' }, 400)
  }
  if (body.type === 'percent' && body.value > 9999) {
    return c.json({ error: 'Diskon persen maksimal 99,99%' }, 400)
  }
  if (body.type === 'fixed' && body.value < 1000) {
    return c.json({ error: 'Diskon nominal minimal Rp 1.000' }, 400)
  }

  const [promo] = await db
    .insert(promoCodes)
    .values({
      id: newId('promo'),
      tenantId: tenant.id,
      code,
      type: body.type,
      value: body.value,
      minPurchaseIdr: body.minPurchaseIdr ?? 0,
      maxDiscountIdr: body.maxDiscountIdr ?? null,
      usageLimit: body.usageLimit ?? null,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
      note: body.note?.trim() || null,
    })
    .onConflictDoNothing({ target: [promoCodes.tenantId, promoCodes.code] })
    .returning()
  if (!promo) return c.json({ error: 'Kode promo sudah dipakai' }, 409)
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'promo.create',
    entity: 'promo',
    entityId: promo.id,
    after: { code: promo.code, type: promo.type, value: promo.value },
  })
  return c.json({ promo }, 201)
})

resellerRoutes.patch('/promo/:id', async (c) => {
  const tenant = tenantOf(c)
  const body = z
    .object({
      status: z.enum(['active', 'disabled']).optional(),
      note: z.string().max(160).nullable().optional(),
      usageLimit: z.number().int().positive().nullable().optional(),
    })
    .parse(await c.req.json())

  const [updated] = await db
    .update(promoCodes)
    .set({
      ...(body.status ? { status: body.status } : {}),
      ...(body.note !== undefined ? { note: body.note } : {}),
      ...(body.usageLimit !== undefined ? { usageLimit: body.usageLimit } : {}),
    })
    .where(and(eq(promoCodes.id, c.req.param('id')), eq(promoCodes.tenantId, tenant.id)))
    .returning()
  if (!updated) return c.json({ error: 'Kode promo tidak ditemukan' }, 404)
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'promo.update',
    entity: 'promo',
    entityId: updated.id,
    after: body,
  })
  return c.json({ promo: updated })
})

/* ------------------------------ affiliate ------------------------------ */

resellerRoutes.get('/affiliate', async (c) => {
  const tenant = tenantOf(c)
  const rows = await db
    .select()
    .from(affiliates)
    .where(eq(affiliates.tenantId, tenant.id))
    .orderBy(desc(affiliates.createdAt))
  const clicks = await db
    .select({ affiliateId: affiliateClicks.affiliateId, n: sql<number>`count(*)::int` })
    .from(affiliateClicks)
    .where(eq(affiliateClicks.tenantId, tenant.id))
    .groupBy(affiliateClicks.affiliateId)
  const conversions = await db
    .select({
      affiliateId: affiliateConversions.affiliateId,
      n: sql<number>`count(*)::int`,
      earningsIdr: sql<number>`coalesce(sum(${affiliateConversions.commissionIdr}),0)::int`,
    })
    .from(affiliateConversions)
    .where(eq(affiliateConversions.tenantId, tenant.id))
    .groupBy(affiliateConversions.affiliateId)
  const balances = await affiliatePayoutBalances(tenant.id)
  const clickMap = new Map(clicks.map((r) => [r.affiliateId, r.n]))
  const convMap = new Map(conversions.map((r) => [r.affiliateId, r]))
  return c.json({
    affiliates: rows.map((row) => ({
      ...row,
      clicks: clickMap.get(row.id) ?? 0,
      conversions: convMap.get(row.id)?.n ?? 0,
      earningsIdr: convMap.get(row.id)?.earningsIdr ?? 0,
      reservedIdr: balances.get(row.id)?.reservedIdr ?? 0,
      paidIdr: balances.get(row.id)?.paidIdr ?? 0,
      availableIdr: balances.get(row.id)?.availableIdr ?? 0,
    })),
  })
})

resellerRoutes.post('/affiliate', async (c) => {
  const tenant = tenantOf(c)
  const { allowed, tier } = await assertFeature(tenant.id, 'affiliate')
  if (!allowed) return c.json({ error: `Afiliasi tersedia mulai paket Pro. Paket Anda: ${TIER_LABEL[tier]}.` }, 403)
  const body = z
    .object({
      name: z.string().max(80).optional(),
      email: z.string().email().max(160),
      commissionBps: z.number().int().min(0).max(5000).default(1000),
      code: z.string().max(24).optional(),
    })
    .parse(await c.req.json())

  const code = body.code
    ? normalizeAffiliateCode(body.code)
    : `REF-${newId('ref').slice(-6).toUpperCase()}`
  if (!/^[A-Z0-9-]{3,24}$/.test(code)) {
    return c.json({ error: 'Kode hanya boleh huruf, angka, dan tanda hubung' }, 400)
  }

  const [row] = await db
    .insert(affiliates)
    .values({
      id: newId('aff'),
      tenantId: tenant.id,
      email: body.email.toLowerCase().trim(),
      name: body.name?.trim() || null,
      code,
      commissionBps: body.commissionBps,
    })
    .onConflictDoNothing({ target: [affiliates.tenantId, affiliates.code] })
    .returning()
  if (!row) return c.json({ error: 'Kode afiliasi sudah dipakai' }, 409)
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'affiliate.create',
    entity: 'affiliate',
    entityId: row.id,
    after: { code: row.code, commissionBps: row.commissionBps },
  })
  return c.json({ affiliate: row }, 201)
})

resellerRoutes.patch('/affiliate/:id', async (c) => {
  const tenant = tenantOf(c)
  const body = z
    .object({
      status: z.enum(['active', 'disabled']).optional(),
      commissionBps: z.number().int().min(0).max(5000).optional(),
    })
    .parse(await c.req.json())
  const [updated] = await db
    .update(affiliates)
    .set({
      ...(body.status ? { status: body.status } : {}),
      ...(body.commissionBps !== undefined ? { commissionBps: body.commissionBps } : {}),
    })
    .where(and(eq(affiliates.id, c.req.param('id')), eq(affiliates.tenantId, tenant.id)))
    .returning()
  if (!updated) return c.json({ error: 'Afiliasi tidak ditemukan' }, 404)
  await recordAudit({
    tenantId: tenant.id,
    actorId: c.get('user')?.id,
    action: 'affiliate.update',
    entity: 'affiliate',
    entityId: updated.id,
    after: body,
  })
  return c.json({ affiliate: updated })
})

resellerRoutes.get('/affiliate-payouts', async (c) => {
  const tenant = tenantOf(c)
  return c.json({ payouts: await listTenantAffiliatePayouts(tenant.id) })
})

resellerRoutes.post('/affiliate-payouts', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const body = z
    .object({
      affiliateId: z.string().min(1),
      amountIdr: z.number().int().min(1_000),
      bank: z.string().trim().min(2).max(40),
      accountNumber: z.string().trim().min(4).max(40),
      accountHolder: z.string().trim().min(2).max(80),
      requestKey: z.string().trim().max(80).optional(),
      note: z.string().trim().max(200).optional(),
    })
    .parse(await c.req.json())

  try {
    const result = await requestAffiliatePayout({
      tenantId: tenant.id,
      affiliateId: body.affiliateId,
      amountIdr: body.amountIdr,
      bank: body.bank,
      accountNumber: body.accountNumber,
      accountHolder: body.accountHolder,
      requestedBy: user.id,
      requestKey: body.requestKey,
      note: body.note,
    })
    return c.json(result, result.replayed ? 200 : 201)
  } catch (error) {
    if (error instanceof AffiliatePayoutError) return c.json({ error: error.message }, error.status)
    throw error
  }
})

resellerRoutes.get('/subscription', async (c) => {
  const tenant = tenantOf(c)
  const tier = await activeTier(tenant.id)
  const detail = await tenantWithTier(tenant.id)
  const [plans, orders] = await Promise.all([
    db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.isActive, true))
      .orderBy(asc(subscriptionPlans.sortOrder)),
    db
      .select()
      .from(subscriptionOrders)
      .where(eq(subscriptionOrders.tenantId, tenant.id))
      .orderBy(desc(subscriptionOrders.createdAt))
      .limit(10),
  ])
  return c.json({
    ...detail,
    current: detail,
    plans,
    orders,
    tier,
    label: TIER_LABEL[tier],
    limits: {
      ...TIER_LIMITS[tier],
      // Infinity tidak bisa diserialisasi JSON; -1 = tanpa batas.
      packages: Number.isFinite(TIER_LIMITS[tier].packages) ? TIER_LIMITS[tier].packages : -1,
    },
  })
})

/* ------------------------------ integrasi ------------------------------ */

const API_SCOPES = ['orders:read', 'attempts:read', 'packages:read', 'students:read', '*'] as const
const WEBHOOK_EVENTS = ['order.paid', 'attempt.flagged', 'certificate.issued', '*'] as const

resellerRoutes.get('/api-keys', async (c) => {
  const tenant = tenantOf(c)
  const rows = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      scopesJson: apiKeys.scopesJson,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
      createdAt: apiKeys.createdAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.tenantId, tenant.id))
    .orderBy(desc(apiKeys.createdAt))
  return c.json({ keys: rows })
})

resellerRoutes.post('/api-keys', async (c) => {
  const tenant = tenantOf(c)
  const body = z
    .object({ name: z.string().min(2).max(80), scopes: z.array(z.enum(API_SCOPES)).min(1) })
    .parse(await c.req.json())
  const token = `tk_${newToken()}`
  const [row] = await db
    .insert(apiKeys)
    .values({
      id: newId('key'),
      tenantId: tenant.id,
      name: body.name,
      prefix: token.slice(0, 12),
      keyHash: sha256(token),
      scopesJson: [...body.scopes],
    })
    .returning({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, scopesJson: apiKeys.scopesJson })
  // Key mentah hanya ditampilkan sekali — setelah ini hanya hash yang tersimpan.
  return c.json({ key: row, token }, 201)
})

resellerRoutes.delete('/api-keys/:id', async (c) => {
  const tenant = tenantOf(c)
  const [row] = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, c.req.param('id')), eq(apiKeys.tenantId, tenant.id)))
    .returning({ id: apiKeys.id })
  if (!row) return c.json({ error: 'API key tidak ditemukan' }, 404)
  return c.json({ ok: true })
})

resellerRoutes.get('/webhooks', async (c) => {
  const tenant = tenantOf(c)
  const rows = await db
    .select()
    .from(webhookEndpoints)
    .where(eq(webhookEndpoints.tenantId, tenant.id))
    .orderBy(desc(webhookEndpoints.createdAt))
  const stats = await db
    .select({
      endpointId: webhookDeliveries.endpointId,
      total: sql<number>`count(*)::int`,
      failed: sql<number>`count(*) filter (where not ${webhookDeliveries.success})::int`,
    })
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.tenantId, tenant.id))
    .groupBy(webhookDeliveries.endpointId)
  const statMap = new Map(stats.map((s) => [s.endpointId, s]))
  return c.json({
    endpoints: rows.map((row) => ({
      ...row,
      secret: undefined,
      deliveries: statMap.get(row.id)?.total ?? 0,
      failed: statMap.get(row.id)?.failed ?? 0,
    })),
  })
})

resellerRoutes.post('/webhooks', async (c) => {
  const tenant = tenantOf(c)
  const body = z
    .object({
      url: z.string().url().max(500),
      events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
      secret: z.string().min(16).max(120).optional(),
    })
    .parse(await c.req.json())
  const secret = body.secret ?? newToken()
  const [row] = await db
    .insert(webhookEndpoints)
    .values({
      id: newId('whe'),
      tenantId: tenant.id,
      url: body.url,
      secret,
      eventsJson: [...body.events],
    })
    .returning()
  return c.json({ endpoint: { ...row, secret }, webhookSecret: secret }, 201)
})

resellerRoutes.patch('/webhooks/:id', async (c) => {
  const tenant = tenantOf(c)
  const body = z
    .object({
      url: z.string().url().max(500).optional(),
      events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).optional(),
      status: z.enum(['active', 'disabled']).optional(),
    })
    .parse(await c.req.json())
  const [row] = await db
    .update(webhookEndpoints)
    .set({
      ...(body.url ? { url: body.url } : {}),
      ...(body.events ? { eventsJson: [...body.events] } : {}),
      ...(body.status ? { status: body.status } : {}),
    })
    .where(and(eq(webhookEndpoints.id, c.req.param('id')), eq(webhookEndpoints.tenantId, tenant.id)))
    .returning()
  if (!row) return c.json({ error: 'Endpoint tidak ditemukan' }, 404)
  return c.json({ endpoint: { ...row, secret: undefined } })
})

resellerRoutes.delete('/webhooks/:id', async (c) => {
  const tenant = tenantOf(c)
  const [row] = await db
    .delete(webhookEndpoints)
    .where(and(eq(webhookEndpoints.id, c.req.param('id')), eq(webhookEndpoints.tenantId, tenant.id)))
    .returning({ id: webhookEndpoints.id })
  if (!row) return c.json({ error: 'Endpoint tidak ditemukan' }, 404)
  return c.json({ ok: true })
})

resellerRoutes.post('/webhooks/:id/test', async (c) => {
  const tenant = tenantOf(c)
  const [endpoint] = await db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.id, c.req.param('id')), eq(webhookEndpoints.tenantId, tenant.id)))
    .limit(1)
  if (!endpoint) return c.json({ error: 'Endpoint tidak ditemukan' }, 404)
  await triggerWebhooks(tenant.id, 'order.paid', {
    test: true,
    orderId: 'test',
    invoiceNo: 'INV-TEST',
    amountIdr: 0,
  })
  return c.json({ ok: true })
})

resellerRoutes.get('/webhooks/:id/deliveries', async (c) => {
  const tenant = tenantOf(c)
  const rows = await db
    .select()
    .from(webhookDeliveries)
    .where(and(eq(webhookDeliveries.endpointId, c.req.param('id')), eq(webhookDeliveries.tenantId, tenant.id)))
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(50)
  return c.json({ deliveries: rows })
})

/* ------------------------------ dukungan ------------------------------ */

resellerRoutes.get('/support', async (c) => {
  const tenant = tenantOf(c)
  const rows = await db
    .select({ ticket: supportTickets, name: users.name, email: users.email })
    .from(supportTickets)
    .innerJoin(users, eq(users.id, supportTickets.userId))
    .where(eq(supportTickets.tenantId, tenant.id))
    .orderBy(desc(supportTickets.updatedAt))
    .limit(100)
  const ids = rows.map((r) => r.ticket.id)
  const messages = ids.length
    ? await db
        .select({ ticketId: supportMessages.ticketId, total: sql<number>`count(*)::int` })
        .from(supportMessages)
        .where(inArray(supportMessages.ticketId, ids))
        .groupBy(supportMessages.ticketId)
    : []
  return c.json({
    tickets: rows.map((r) => ({
      ...r.ticket,
      studentName: r.name,
      studentEmail: r.email,
      messageCount: messages.find((m) => m.ticketId === r.ticket.id)?.total ?? 0,
    })),
  })
})

resellerRoutes.get('/support/:id', async (c) => {
  const tenant = tenantOf(c)
  const [ticket] = await db
    .select()
    .from(supportTickets)
    .where(and(eq(supportTickets.id, c.req.param('id')), eq(supportTickets.tenantId, tenant.id)))
    .limit(1)
  if (!ticket) return c.json({ error: 'Tiket tidak ditemukan' }, 404)
  const messages = await db
    .select()
    .from(supportMessages)
    .where(eq(supportMessages.ticketId, ticket.id))
    .orderBy(asc(supportMessages.createdAt))
  return c.json({ ticket, messages })
})

resellerRoutes.post('/support/:id/reply', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const body = z.object({ body: z.string().min(1).max(4000) }).parse(await c.req.json())
  const [ticket] = await db
    .select()
    .from(supportTickets)
    .where(and(eq(supportTickets.id, c.req.param('id')), eq(supportTickets.tenantId, tenant.id)))
    .limit(1)
  if (!ticket) return c.json({ error: 'Tiket tidak ditemukan' }, 404)

  await db.transaction(async (tx) => {
    await tx.insert(supportMessages).values({
      id: newId('msg'),
      ticketId: ticket.id,
      authorId: user.id,
      authorRole: user.isSuperadmin ? 'superadmin' : 'staff',
      body: body.body.trim(),
    })
    await tx
      .update(supportTickets)
      .set({ status: 'answered', updatedAt: new Date() })
      .where(eq(supportTickets.id, ticket.id))
    await tx.insert(notifications).values({
      id: newId('ntf'),
      tenantId: tenant.id,
      userId: ticket.userId,
      type: 'support_reply',
      title: 'Balasan dari dukungan',
      body: body.body.trim().slice(0, 200),
      href: `/${tenant.slug}/app/bantuan`,
    })
  })

  const [student] = await db
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, ticket.userId))
    .limit(1)
  if (student) {
    queueMail(
      supportReplyMail({
        to: student.email,
        name: student.name,
        brand: tenant.name,
        brandColor: (tenant.brandJson as any)?.primary,
        ticketSubject: ticket.subject,
        body: body.body.trim(),
        url: tenantUrl(tenant, '/app/bantuan'),
      }),
      { tenantId: tenant.id },
    )
    void sendPushToUsers([ticket.userId], {
      title: 'Balasan dari dukungan',
      body: `Tiket "${ticket.subject}" telah dibalas.`,
      url: `/${tenant.slug}/app/bantuan`,
      tag: `ticket-${ticket.id}`,
    }).catch(() => {})
  }

  return c.json({ ok: true })
})

resellerRoutes.patch('/support/:id', async (c) => {
  const tenant = tenantOf(c)
  const body = z.object({ status: z.enum(['open', 'answered', 'closed']) }).parse(await c.req.json())
  const [ticket] = await db
    .update(supportTickets)
    .set({ status: body.status, updatedAt: new Date() })
    .where(and(eq(supportTickets.id, c.req.param('id')), eq(supportTickets.tenantId, tenant.id)))
    .returning()
  if (!ticket) return c.json({ error: 'Tiket tidak ditemukan' }, 404)
  return c.json({ ticket })
})

/* ---------------------------- notifikasi ---------------------------- */

resellerRoutes.get('/notifications', async (c) => {
  const tenant = tenantOf(c)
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

resellerRoutes.post('/notifications/read-all', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.tenantId, tenant.id),
        eq(notifications.userId, user.id),
        sql`${notifications.readAt} is null`,
      ),
    )
  return c.json({ ok: true })
})

resellerRoutes.post('/notifications/:id/read', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.id, c.req.param('id')),
        eq(notifications.tenantId, tenant.id),
        eq(notifications.userId, user.id),
      ),
    )
  return c.json({ ok: true })
})

/* ---------------------------- langganan ---------------------------- */

resellerRoutes.post('/subscription/checkout', async (c) => {
  const tenant = tenantOf(c)
  const user = c.get('user')!
  const body = z
    .object({ planId: z.string().min(3), method: z.string().optional() })
    .parse(await c.req.json())

  const [plan] = await db
    .select()
    .from(subscriptionPlans)
    .where(and(eq(subscriptionPlans.id, body.planId), eq(subscriptionPlans.isActive, true)))
    .limit(1)
  if (!plan) return c.json({ error: 'Paket tidak ditemukan' }, 404)

  if (plan.priceIdr === 0) {
    await setTenantTier({ tenantId: tenant.id, tier: plan.tier, periodDays: null })
    return c.json({ ok: true, mode: 'free', tier: plan.tier })
  }

  const orderId = newId('sub')
  const invoiceNo = `SUB-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${orderId.slice(-6).toUpperCase()}`
  const provider = getProvider()
  await db.insert(subscriptionOrders).values({
    id: orderId,
    invoiceNo,
    tenantId: tenant.id,
    requestedBy: user.id,
    planId: plan.id,
    tier: plan.tier,
    amountIdr: plan.priceIdr,
    periodDays: plan.periodDays,
    status: 'pending',
    provider: provider.name,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  })

  const method = body.method && isCoreMethod(body.method) ? body.method : undefined
  try {
    const charge = await createCharge(
      {
        orderId,
        invoiceNo,
        amountIdr: plan.priceIdr,
        customerName: user.name,
        customerEmail: user.email,
        description: `Langganan ${plan.name} — ${tenant.name}`,
      },
      method,
    )
    await db
      .update(subscriptionOrders)
      .set({
        providerRef: charge.providerRef,
        instructions: charge.instructions as Record<string, any> | null,
      })
      .where(eq(subscriptionOrders.id, orderId))
    return c.json(
      {
        order: { id: orderId, invoiceNo, amountIdr: plan.priceIdr, tier: plan.tier, status: 'pending' },
        mode: charge.mode,
        method: method ?? 'snap',
        embedToken: charge.embedToken ?? null,
        redirectUrl: charge.redirectUrl,
        instructions: charge.instructions ?? null,
      },
      201,
    )
  } catch (error) {
    await db
      .update(subscriptionOrders)
      .set({ status: 'failed' })
      .where(eq(subscriptionOrders.id, orderId))
    throw error
  }
})

resellerRoutes.get('/subscription/orders', async (c) => {
  const tenant = tenantOf(c)
  void expireSubscriptionOrders().catch(() => undefined)
  const rows = await db
    .select()
    .from(subscriptionOrders)
    .where(eq(subscriptionOrders.tenantId, tenant.id))
    .orderBy(desc(subscriptionOrders.createdAt))
    .limit(20)
  return c.json({ orders: rows })
})

resellerRoutes.post('/subscription/orders/:id/reconcile', async (c) => {
  const tenant = tenantOf(c)
  const [order] = await db
    .select()
    .from(subscriptionOrders)
    .where(and(eq(subscriptionOrders.id, c.req.param('id')), eq(subscriptionOrders.tenantId, tenant.id)))
    .limit(1)
  if (!order) return c.json({ error: 'Transaksi tidak ditemukan' }, 404)
  return c.json(await reconcileSubscriptionOrder(order.id))
})
