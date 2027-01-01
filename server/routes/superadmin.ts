import { and, asc, desc, eq, ilike, inArray, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import { config } from '../config'
import { db } from '../db/client'
import {
  affiliatePayouts,
  affiliates,
  auditLog,
  examTemplates,
  orders,
  packages,
  partFamilies,
  payouts,
  questionBank,
  questionGroups,
  scoreBands,
  subscriptionPlans,
  tenantSubscriptions,
  scoringProfiles,
  templateParts,
  templateSections,
  tenants,
  users,
  webhookEvents,
} from '../db/schema'
import { newId } from '../lib/ids'
import { buildKey, putObject, validateUpload } from '../lib/storage'
import { requireSuperadmin } from '../middleware/auth'
import type { AppEnv } from '../middleware/auth'
import { rateLimit } from '../middleware/rate-limit'
import { exportBankCsv, restoreBankCsv } from '../services/bank-backup'
import { importQuestionCsv, importTemplateCsv } from '../services/bank-import'
import { normalizeStem } from '../../shared/questions'
import type { QuestionType } from '../../shared/types'
import {
  AffiliatePayoutError,
  listAffiliatePayoutsForAdmin,
  reviewAffiliatePayout,
} from '../services/affiliate-payouts'
import { recordPayout } from '../services/ledger'
import { tenantUrl } from '../services/custom-domain'
import { affiliatePayoutMail, deliverMail, listProblemMails, mailStats, queueMail } from '../services/mail'
import { notifyTenantStaff } from '../services/notifications'
import { monitoringSnapshot } from '../services/monitoring'
import {
  extendAttemptDeadline,
  listProctorUpdates,
  resetAttemptDevice,
  sendProctorMessage,
  setAttemptPaused,
} from '../services/proctoring'
import { TIERS, TIER_LABEL, setTenantTier, type Tier } from '../services/tiers'

export const superRoutes = new Hono<AppEnv>()
superRoutes.use('*', requireSuperadmin)
superRoutes.use('/bank/import', rateLimit({ kind: 'STRICT', scope: 'admin:import' }))
superRoutes.use('/bank/restore', rateLimit({ kind: 'STRICT', scope: 'admin:restore' }))

/** Snapshot sekali — dipakai fallback bila browser tidak mendukung SSE. */
superRoutes.get('/monitoring', async (c) => c.json(await monitoringSnapshot()))

/** Pengawas menambah waktu ujian peserta yang sedang berjalan. */
superRoutes.post('/monitoring/attempts/:id/extend', async (c) => {
  const user = c.get('user')!
  const body = z.object({ minutes: z.number().int() }).parse(await c.req.json())
  const result = await extendAttemptDeadline(c.req.param('id'), body.minutes, user.id)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  return c.json({ ok: true, deadlineAt: result.deadlineAt, minutes: result.minutes })
})

/** Pengawas mengirim pesan yang tampil langsung di layar ujian peserta. */
superRoutes.post('/monitoring/attempts/:id/message', async (c) => {
  const user = c.get('user')!
  const body = z.object({ text: z.string() }).parse(await c.req.json())
  const result = await sendProctorMessage(c.req.param('id'), body.text, user.id)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  return c.json({ ok: true, message: result.message })
})

/** Jeda / lanjutkan ujian peserta (jam berhenti saat dijeda). */
superRoutes.post('/monitoring/attempts/:id/pause', async (c) => {
  const user = c.get('user')!
  const body = z.object({ paused: z.boolean() }).parse(await c.req.json())
  const result = await setAttemptPaused(c.req.param('id'), body.paused, user.id)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  return c.json({ ok: true, paused: result.paused, pausedAt: result.pausedAt, deadlineAt: result.deadlineAt })
})

/** Lepas ikatan perangkat peserta agar bisa lanjut di perangkat baru. */
superRoutes.post('/monitoring/attempts/:id/reset-device', async (c) => {
  const user = c.get('user')!
  const result = await resetAttemptDevice(c.req.param('id'), user.id)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  return c.json({ ok: true })
})

/** Riwayat aksi pengawas (perpanjangan waktu & pesan) untuk satu attempt. */
superRoutes.get('/monitoring/attempts/:id/history', async (c) => {
  const history = await listProctorUpdates(c.req.param('id'))
  if (!history) return c.json({ error: 'Attempt tidak ditemukan' }, 404)
  return c.json(history)
})

/**
 * Server-Sent Events untuk panel monitoring. Tiap 3 detik kirim snapshot baru.
 * Promise sengaja dibiarkan terbuka sampai koneksi ditutup; kalau callback
 * selesai lebih awal, Hono akan menutup stream-nya.
 */
superRoutes.get('/monitoring/stream', (c) =>
  streamSSE(c, async (stream) => {
    const send = async () => {
      await stream.writeSSE({ event: 'snapshot', data: JSON.stringify(await monitoringSnapshot()) })
    }
    try {
      await send()
    } catch {
      return
    }
    const timer = setInterval(() => {
      void send().catch(() => {})
    }, 3000)
    await new Promise<void>((resolve) => {
      const stop = () => {
        clearInterval(timer)
        resolve()
      }
      c.req.raw.signal.addEventListener('abort', stop, { once: true })
      if (c.req.raw.signal.aborted) stop()
    })
  }),
)

superRoutes.get('/overview', async (c) => {
  const [tenantCount] = await db.select({ n: sql<number>`count(*)::int` }).from(tenants)
  const [userCount] = await db.select({ n: sql<number>`count(*)::int` }).from(users)
  const [orderCount] = await db.select({ n: sql<number>`count(*)::int` }).from(orders)
  const [gmv] = await db
    .select({ total: sql<number>`coalesce(sum(${orders.amountIdr}),0)::int` })
    .from(orders)
    .where(inArray(orders.status, ['paid', 'fulfilled']))
  const [commission] = await db
    .select({ total: sql<number>`coalesce(sum(${orders.commissionIdr}),0)::int` })
    .from(orders)
    .where(inArray(orders.status, ['paid', 'fulfilled']))
  const mails = await mailStats()

  const recentTenants = await db.select().from(tenants).orderBy(desc(tenants.createdAt)).limit(8)
  const pendingPayouts = await db
    .select({ payout: payouts, tenant: tenants })
    .from(payouts)
    .innerJoin(tenants, eq(tenants.id, payouts.tenantId))
    .where(eq(payouts.status, 'pending'))
    .orderBy(desc(payouts.createdAt))

  return c.json({
    stats: {
      tenants: tenantCount?.n ?? 0,
      users: userCount?.n ?? 0,
      orders: orderCount?.n ?? 0,
      gmvIdr: gmv?.total ?? 0,
      commissionIdr: commission?.total ?? 0,
      mailPending: mails.pending,
      mailFailed: mails.failed,
    },
    recentTenants,
    pendingPayouts: pendingPayouts.map(({ payout, tenant }) => ({
      ...payout,
      tenantName: tenant.name,
      tenantSlug: tenant.slug,
    })),
  })
})

/* ------------------------------- email ------------------------------- */

superRoutes.get('/mail', async (c) => {
  const [stats, recent] = await Promise.all([mailStats(), listProblemMails()])
  return c.json({ stats, mails: recent })
})

/** Coba ulang satu email secara manual lewat panel superadmin. */
superRoutes.post('/mail/:id/retry', async (c) => {
  await deliverMail(c.req.param('id'))
  return c.json({ ok: true })
})

/* ------------------------------ tenant ------------------------------ */

/* ---------------------- webhook pembayaran ------------------------- */

superRoutes.get('/webhooks', async (c) => {
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 100))
  const filter = c.req.query('filter') || 'all'
  const rows = await db
    .select()
    .from(webhookEvents)
    .orderBy(desc(webhookEvents.createdAt))
    .limit(limit)

  const events = rows.map((row) => {
    const payload = (row.payloadJson ?? {}) as Record<string, any>
    return {
      id: row.id,
      provider: row.provider,
      eventId: row.eventId,
      orderRef: payload.order_id ?? payload.external_id ?? payload.event_id ?? null,
      transactionStatus: payload.transaction_status ?? payload.status ?? null,
      statusCode: payload.status_code ?? null,
      grossAmount: payload.gross_amount ?? payload.amount ?? null,
      result: row.result,
      processedAt: row.processedAt,
      createdAt: row.createdAt,
    }
  })

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const summary = {
    total24h: rows.filter((row) => row.createdAt >= dayAgo).length,
    processed: rows.filter((row) => row.result && !row.result.startsWith('ignored')).length,
    ignored: rows.filter((row) => row.result?.startsWith('ignored')).length,
    unprocessed: rows.filter((row) => !row.processedAt).length,
  }

  const filtered =
    filter === 'all'
      ? events
      : filter === 'ignored'
        ? events.filter((row) => row.result?.startsWith('ignored'))
        : filter === 'unprocessed'
          ? events.filter((row) => !row.processedAt)
          : events.filter((row) => row.result === filter)

  return c.json({ events: filtered, summary })
})

superRoutes.get('/tenants', async (c) => {
  const rows = await db
    .select({
      tenant: tenants,
      students: sql<number>`(select count(*)::int from tenant_members tm where tm.tenant_id = ${tenants.id} and tm.role = 'student')`,
      attempts: sql<number>`(select count(*)::int from attempts a where a.tenant_id = ${tenants.id})`,
      revenue: sql<number>`(select coalesce(sum(o.amount_idr),0)::int from orders o where o.tenant_id = ${tenants.id} and o.status in ('paid','fulfilled'))`,
      tier: sql<string>`(select ts.tier from tenant_subscriptions ts where ts.tenant_id = ${tenants.id})`,
    })
    .from(tenants)
    .orderBy(desc(tenants.createdAt))
  return c.json({ tenants: rows.map((r) => ({ ...r.tenant, ...r, tenant: undefined })) })
})

superRoutes.patch('/tenants/:id', async (c) => {
  const body = z
    .object({
      status: z.enum(['active', 'suspended']).optional(),
      commissionBps: z.number().int().min(0).max(5000).optional(),
      name: z.string().min(2).max(80).optional(),
    })
    .parse(await c.req.json())
  const [updated] = await db.update(tenants).set(body).where(eq(tenants.id, c.req.param('id'))).returning()
  if (!updated) return c.json({ error: 'Tenant tidak ditemukan' }, 404)
  await writeAudit(c, 'tenant.update', 'tenant', updated.id, body)
  return c.json({ tenant: updated })
})

/* ---------------------------- templates ---------------------------- */

superRoutes.get('/templates', async (c) => {
  const templates = await db
    .select()
    .from(examTemplates)
    .orderBy(asc(examTemplates.examType), desc(examTemplates.version))
  const sections = await db.select().from(templateSections)
  const parts = await db.select().from(templateParts)

  return c.json({
    templates: templates.map((template) => {
      const own = sections.filter((section) => section.templateId === template.id)
      const sectionIds = new Set(own.map((section) => section.id))
      return {
        ...template,
        sectionCount: own.length,
        partCount: parts.filter((part) => sectionIds.has(part.sectionId)).length,
      }
    }),
  })
})

superRoutes.get('/families', async (c) => {
  const rows = await db.select().from(partFamilies).orderBy(asc(partFamilies.examType), asc(partFamilies.skill))
  return c.json({ families: rows })
})

superRoutes.get('/templates/:id', async (c) => {
  const [template] = await db.select().from(examTemplates).where(eq(examTemplates.id, c.req.param('id'))).limit(1)
  if (!template) return c.json({ error: 'Template tidak ditemukan' }, 404)

  const sections = await db
    .select()
    .from(templateSections)
    .where(eq(templateSections.templateId, template.id))
    .orderBy(asc(templateSections.position))

  const parts = sections.length
    ? await db
        .select({ part: templateParts, family: partFamilies })
        .from(templateParts)
        .innerJoin(partFamilies, eq(partFamilies.id, templateParts.familyId))
        .where(inArray(templateParts.sectionId, sections.map((s) => s.id)))
        .orderBy(asc(templateParts.position))
    : []

  return c.json({
    template,
    sections: sections.map((section) => ({
      ...section,
      parts: parts
        .filter((p) => p.part.sectionId === section.id)
        .map(({ part, family }) => ({ ...part, familyCode: family.code, familyName: family.name })),
    })),
  })
})

superRoutes.post('/templates', async (c) => {
  const body = z
    .object({
      examType: z.enum(['toefl_itp', 'toeic_lr', 'ielts_academic', 'marlins']),
      name: z.string().min(2).max(120),
      scoringProfileId: z.string().optional(),
    })
    .parse(await c.req.json())

  const [maxRow] = await db
    .select({ v: sql<number>`coalesce(max(${examTemplates.version}),0)::int` })
    .from(examTemplates)
    .where(eq(examTemplates.examType, body.examType))

  const [created] = await db
    .insert(examTemplates)
    .values({
      id: newId('tpl'),
      examType: body.examType,
      name: body.name,
      version: (maxRow?.v ?? 0) + 1,
      status: 'draft',
      scoringProfileId: body.scoringProfileId,
      settingsJson: {
        shuffleQuestions: true,
        shuffleOptions: true,
        allowBack: false,
        maxViolations: 5,
        showResult: true,
        excludeLastAttempts: 3,
      },
    })
    .returning()
  return c.json({ template: created }, 201)
})

superRoutes.patch('/templates/:id', async (c) => {
  const body = z
    .object({
      name: z.string().min(2).max(120).optional(),
      status: z.enum(['draft', 'active', 'retired']).optional(),
      scoringProfileId: z.string().optional(),
      settings: z.record(z.any()).optional(),
    })
    .parse(await c.req.json())

  if (body.status === 'active') {
    const problems = await validateTemplate(c.req.param('id'))
    if (problems.length) return c.json({ error: 'Template belum bisa diaktifkan', problems }, 422)
  }

  const patch: Record<string, any> = {}
  if (body.name) patch.name = body.name
  if (body.status) patch.status = body.status
  if (body.scoringProfileId) patch.scoringProfileId = body.scoringProfileId
  if (body.settings) patch.settingsJson = body.settings
  if (body.status === 'active') patch.publishedAt = new Date()

  const [updated] = await db.update(examTemplates).set(patch).where(eq(examTemplates.id, c.req.param('id'))).returning()
  if (!updated) return c.json({ error: 'Template tidak ditemukan' }, 404)
  await writeAudit(c, 'template.update', 'template', updated.id, patch)
  return c.json({ template: updated })
})

superRoutes.post('/templates/:id/clone', async (c) => {
  const [source] = await db.select().from(examTemplates).where(eq(examTemplates.id, c.req.param('id'))).limit(1)
  if (!source) return c.json({ error: 'Template tidak ditemukan' }, 404)

  const [maxRow] = await db
    .select({ v: sql<number>`coalesce(max(${examTemplates.version}),0)::int` })
    .from(examTemplates)
    .where(eq(examTemplates.examType, source.examType))

  const newTemplateId = newId('tpl')
  const sections = await db.select().from(templateSections).where(eq(templateSections.templateId, source.id))
  const parts = sections.length
    ? await db.select().from(templateParts).where(inArray(templateParts.sectionId, sections.map((s) => s.id)))
    : []

  await db.transaction(async (tx) => {
    await tx.insert(examTemplates).values({
      id: newTemplateId,
      examType: source.examType,
      name: source.name,
      version: (maxRow?.v ?? 0) + 1,
      status: 'draft',
      scoringProfileId: source.scoringProfileId,
      settingsJson: source.settingsJson,
    })
    for (const section of sections) {
      const sectionId = newId('sec')
      await tx.insert(templateSections).values({ ...section, id: sectionId, templateId: newTemplateId })
      for (const part of parts.filter((p) => p.sectionId === section.id)) {
        await tx.insert(templateParts).values({ ...part, id: newId('prt'), sectionId })
      }
    }
  })

  return c.json({ ok: true, templateId: newTemplateId }, 201)
})

superRoutes.post('/templates/:id/sections', async (c) => {
  const body = z
    .object({
      skill: z.enum(['listening', 'structure', 'reading', 'writing', 'speaking', 'grammar', 'vocabulary', 'pronunciation', 'numbers']),
      position: z.number().int().default(0),
      durationMin: z.number().int().min(1).max(240),
      instructions: z.string().max(2000).optional(),
    })
    .parse(await c.req.json())
  const [created] = await db
    .insert(templateSections)
    .values({ id: newId('sec'), templateId: c.req.param('id'), ...body })
    .returning()
  return c.json({ section: created }, 201)
})

superRoutes.patch('/sections/:id', async (c) => {
  const body = z
    .object({
      durationMin: z.number().int().min(1).max(240).optional(),
      position: z.number().int().optional(),
      instructions: z.string().max(2000).optional(),
    })
    .parse(await c.req.json())
  const [updated] = await db.update(templateSections).set(body).where(eq(templateSections.id, c.req.param('id'))).returning()
  if (!updated) return c.json({ error: 'Section tidak ditemukan' }, 404)
  return c.json({ section: updated })
})

superRoutes.delete('/sections/:id', async (c) => {
  const id = c.req.param('id')
  const parts = await db.select({ id: templateParts.id }).from(templateParts).where(eq(templateParts.sectionId, id))
  if (parts.length) return c.json({ error: 'Hapus part terlebih dahulu' }, 409)
  await db.delete(templateSections).where(eq(templateSections.id, id))
  return c.json({ ok: true })
})

superRoutes.post('/sections/:id/parts', async (c) => {
  const body = z
    .object({
      familyId: z.string().min(3),
      position: z.number().int().default(0),
      instructions: z.string().max(2000).optional(),
      questionCount: z.number().int().min(0).default(0),
      groupMode: z.enum(['single', 'passage', 'conversation', 'talk']).default('single'),
      groupCount: z.number().int().min(0).default(0),
      questionsPerGroup: z.number().int().min(0).default(0),
      audioMode: z.enum(['per_question', 'per_group', 'section']).default('per_question'),
      poolMin: z.number().int().min(0).default(0),
      onShortfall: z.enum(['fail', 'best_effort']).default('fail'),
      difficultyMix: z.record(z.number()).optional(),
    })
    .parse(await c.req.json())

  const [created] = await db
    .insert(templateParts)
    .values({
      id: newId('prt'),
      sectionId: c.req.param('id'),
      familyId: body.familyId,
      position: body.position,
      instructions: body.instructions,
      questionCount: body.questionCount,
      groupMode: body.groupMode,
      groupCount: body.groupCount,
      questionsPerGroup: body.questionsPerGroup,
      audioMode: body.audioMode,
      poolMin: body.poolMin,
      onShortfall: body.onShortfall,
      difficultyMixJson: body.difficultyMix,
    })
    .returning()
  return c.json({ part: created }, 201)
})

superRoutes.patch('/parts/:id', async (c) => {
  const body = z
    .object({
      questionCount: z.number().int().min(0).optional(),
      groupMode: z.enum(['single', 'passage', 'conversation', 'talk']).optional(),
      groupCount: z.number().int().min(0).optional(),
      questionsPerGroup: z.number().int().min(0).optional(),
      audioMode: z.enum(['per_question', 'per_group', 'section']).optional(),
      poolMin: z.number().int().min(0).optional(),
      onShortfall: z.enum(['fail', 'best_effort']).optional(),
      position: z.number().int().optional(),
      instructions: z.string().max(2000).optional(),
    })
    .parse(await c.req.json())
  const [updated] = await db.update(templateParts).set(body).where(eq(templateParts.id, c.req.param('id'))).returning()
  if (!updated) return c.json({ error: 'Part tidak ditemukan' }, 404)
  return c.json({ part: updated })
})

superRoutes.delete('/parts/:id', async (c) => {
  await db.delete(templateParts).where(eq(templateParts.id, c.req.param('id')))
  return c.json({ ok: true })
})

/* --------------------------- question bank --------------------------- */

const BANK_TYPES = ['mc', 'multi', 'essay', 'speaking', 'matching', 'cloze', 'ordering']
const BANK_DIFFICULTIES = ['easy', 'medium', 'hard']
const BANK_STATUSES = ['active', 'retired']

/** Cari soal lain di family yang sama dengan stem setara (abaikan huruf besar & spasi ganda). */
async function findDuplicateQuestion(familyId: string, stem: string) {
  const normalized = normalizeStem(stem)
  const [row] = await db
    .select({
      id: questionBank.id,
      familyId: questionBank.familyId,
      stem: questionBank.stem,
      type: questionBank.type,
      status: questionBank.status,
    })
    .from(questionBank)
    .where(
      and(
        eq(questionBank.familyId, familyId),
        sql`lower(regexp_replace(btrim(${questionBank.stem}), '\\s+', ' ', 'g')) = ${normalized}`,
      ),
    )
    .limit(1)
  return row ?? null
}

superRoutes.get('/bank', async (c) => {
  const familyId = c.req.query('familyId') || undefined
  const q = c.req.query('q')?.trim() || undefined
  const type = c.req.query('type') || undefined
  const difficulty = c.req.query('difficulty') || undefined
  const status = c.req.query('status') || undefined
  const page = Math.max(1, Number(c.req.query('page')) || 1)
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50))

  const filters = []
  if (familyId) filters.push(eq(questionBank.familyId, familyId))
  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`
    filters.push(ilike(questionBank.stem, pattern))
  }
  if (type && BANK_TYPES.includes(type)) filters.push(eq(questionBank.type, type as QuestionType))
  if (difficulty && BANK_DIFFICULTIES.includes(difficulty)) filters.push(eq(questionBank.difficulty, difficulty))
  if (status && BANK_STATUSES.includes(status)) filters.push(eq(questionBank.status, status))
  const where = filters.length ? and(...filters) : undefined

  const [countRow] = await db.select({ n: sql<number>`count(*)::int` }).from(questionBank).where(where)
  const rows = await db
    .select()
    .from(questionBank)
    .where(where)
    .orderBy(desc(questionBank.createdAt))
    .limit(limit)
    .offset((page - 1) * limit)
  return c.json({ questions: rows, total: countRow?.n ?? 0, page, limit })
})

/** Downloadable starter file — mirrors the parser's accepted headers. */
superRoutes.get('/bank/import/template', (c) => {
  const familyCode = c.req.query('family') || 'itp.listening.short'
  return c.body(importTemplateCsv(familyCode), 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="bank-soal-template.csv"`,
  })
})

/**
 * Bulk import. Send raw CSV as `{ csv }` (the UI uploads the file text) and
 * optionally `dryRun: true` to validate without writing.
 */
superRoutes.post('/bank/import', async (c) => {
  const body = z
    .object({
      csv: z.string().min(1).max(8_000_000),
      familyId: z.string().optional(),
      dryRun: z.boolean().default(false),
    })
    .parse(await c.req.json())

  const result = await importQuestionCsv(body.csv, { dryRun: body.dryRun, defaultFamilyId: body.familyId })
  // Always 200 — a validation report is a successful response, not a transport error.
  return c.json(result)
})

/** Stable-ID backup so a restore cannot break historical attempt references. */
superRoutes.get('/bank/export', async (c) => {
  const familyId = c.req.query('familyId') || undefined
  const status = c.req.query('status') || undefined
  const result = await exportBankCsv({ familyId, status })
  const suffix = familyId ? `-${familyId}` : ''
  return c.body(result.csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="toeflynk-bank${suffix}.csv"`,
    'X-Question-Count': String(result.count),
  })
})

/** Upsert from a full backup. `dryRun` validates without writing. */
superRoutes.post('/bank/restore', async (c) => {
  const body = z
    .object({
      csv: z.string().min(1).max(12_000_000),
      dryRun: z.boolean().default(false),
    })
    .parse(await c.req.json())
  return c.json(await restoreBankCsv(body.csv, body.dryRun))
})

const bankSchema = z.object({
  familyId: z.string().min(3),
  groupId: z.string().optional().nullable(),
  type: z.enum(['mc', 'multi', 'essay', 'speaking', 'matching', 'cloze', 'ordering']).default('mc'),
  stem: z.string().min(3),
  options: z.array(z.object({ key: z.string().min(1).max(4), text: z.string() })).default([]),
  correct: z.array(z.string()).default([]),
  extra: z.record(z.any()).optional().nullable(),
  audioUrl: z.string().optional().nullable(),
  imageUrl: z.string().optional().nullable(),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  explanation: z.string().max(2000).optional().nullable(),
  tags: z.array(z.string()).default([]),
})

superRoutes.post('/bank', async (c) => {
  const body = bankSchema.extend({ allowDuplicate: z.boolean().optional() }).parse(await c.req.json())
  const { allowDuplicate, ...data } = body
  if (!allowDuplicate) {
    const duplicate = await findDuplicateQuestion(data.familyId, data.stem)
    if (duplicate) {
      return c.json({ error: 'Soal dengan stem yang sama sudah ada di bank ini.', duplicate }, 409)
    }
  }
  const [created] = await db
    .insert(questionBank)
    .values({
      id: newId('qst'),
      familyId: data.familyId,
      groupId: data.groupId ?? null,
      type: data.type,
      stem: data.stem,
      optionsJson: data.options,
      correctJson: data.correct,
      extraJson: data.extra ?? null,
      audioUrl: data.audioUrl ?? null,
      imageUrl: data.imageUrl ?? null,
      difficulty: data.difficulty,
      explanation: data.explanation ?? null,
      tags: data.tags,
    })
    .returning()
  return c.json({ question: created }, 201)
})

superRoutes.patch('/bank/:id', async (c) => {
  const body = bankSchema.partial().extend({ allowDuplicate: z.boolean().optional() }).parse(await c.req.json())
  const { allowDuplicate, ...data } = body
  const [existing] = await db.select().from(questionBank).where(eq(questionBank.id, c.req.param('id'))).limit(1)
  if (!existing) return c.json({ error: 'Soal tidak ditemukan' }, 404)

  if (!allowDuplicate && (data.stem !== undefined || data.familyId !== undefined)) {
    const duplicate = await findDuplicateQuestion(data.familyId ?? existing.familyId, data.stem ?? existing.stem)
    if (duplicate && duplicate.id !== existing.id) {
      return c.json({ error: 'Soal dengan stem yang sama sudah ada di bank ini.', duplicate }, 409)
    }
  }

  const patch: Record<string, any> = { ...data }
  if (data.options) {
    patch.optionsJson = data.options
    delete patch.options
  }
  if (data.correct) {
    patch.correctJson = data.correct
    delete patch.correct
  }
  if (data.extra !== undefined) {
    patch.extraJson = data.extra
    delete patch.extra
  }
  const [updated] = await db.update(questionBank).set(patch).where(eq(questionBank.id, existing.id)).returning()
  return c.json({ question: updated })
})

superRoutes.delete('/bank/:id', async (c) => {
  await db.update(questionBank).set({ status: 'retired' }).where(eq(questionBank.id, c.req.param('id')))
  return c.json({ ok: true })
})

superRoutes.get('/groups', async (c) => {
  const familyId = c.req.query('familyId')
  const rows = familyId
    ? await db.select().from(questionGroups).where(eq(questionGroups.familyId, familyId)).orderBy(asc(questionGroups.position))
    : await db.select().from(questionGroups).orderBy(desc(questionGroups.createdAt)).limit(200)
  return c.json({ groups: rows })
})

superRoutes.post('/groups', async (c) => {
  const body = z
    .object({
      familyId: z.string().min(3),
      title: z.string().max(160).optional(),
      body: z.string().optional(),
      audioUrl: z.string().optional(),
      imageUrl: z.string().optional(),
      position: z.number().int().default(0),
    })
    .parse(await c.req.json())
  const [created] = await db
    .insert(questionGroups)
    .values({ id: newId('grp'), ...body })
    .returning()
  return c.json({ group: created }, 201)
})

superRoutes.patch('/groups/:id', async (c) => {
  const body = z
    .object({
      title: z.string().max(160).optional(),
      body: z.string().optional(),
      audioUrl: z.string().optional(),
      imageUrl: z.string().optional(),
      position: z.number().int().optional(),
    })
    .parse(await c.req.json())
  const [updated] = await db.update(questionGroups).set(body).where(eq(questionGroups.id, c.req.param('id'))).returning()
  return c.json({ group: updated })
})

superRoutes.delete('/groups/:id', async (c) => {
  await db.delete(questionGroups).where(eq(questionGroups.id, c.req.param('id')))
  return c.json({ ok: true })
})

/* ------------------------------ scoring ------------------------------ */

superRoutes.get('/scoring-profiles', async (c) => {
  const profiles = await db.select().from(scoringProfiles).orderBy(asc(scoringProfiles.examType))
  const bands = profiles.length
    ? await db.select().from(scoreBands).where(inArray(scoreBands.profileId, profiles.map((p) => p.id)))
    : []
  return c.json({
    profiles: profiles.map((p) => ({ ...p, bands: bands.filter((b) => b.profileId === p.id) })),
  })
})

superRoutes.patch('/scoring-profiles/:id', async (c) => {
  const body = z
    .object({
      levels: z
        .array(
          z.object({
            min: z.number().int().min(0).max(100),
            level: z.string().trim().min(1).max(60),
            description: z.string().trim().max(200).optional(),
            tone: z.enum(['green', 'blue', 'amber', 'orange', 'red']).optional(),
          }),
        )
        .min(1)
        .max(10),
    })
    .parse(await c.req.json())
  const [profile] = await db.select().from(scoringProfiles).where(eq(scoringProfiles.id, c.req.param('id'))).limit(1)
  if (!profile) return c.json({ error: 'not_found' }, 404)
  const config = (profile.configJson ?? {}) as Record<string, unknown>
  const levels = [...body.levels].sort((a, b) => b.min - a.min)
  const [updated] = await db
    .update(scoringProfiles)
    .set({ configJson: { ...config, levels } })
    .where(eq(scoringProfiles.id, profile.id))
    .returning()
  return c.json({ profile: updated })
})

superRoutes.patch('/score-bands/:id', async (c) => {
  const body = z
    .object({
      rawMin: z.number().int().optional(),
      rawMax: z.number().int().optional(),
      outMin: z.number().int().optional(),
      outMax: z.number().int().optional(),
      mode: z.enum(['linear', 'lookup', 'percentage']).optional(),
    })
    .parse(await c.req.json())
  const [updated] = await db.update(scoreBands).set(body).where(eq(scoreBands.id, c.req.param('id'))).returning()
  return c.json({ band: updated })
})

/* --------------------------- order & payout --------------------------- */

superRoutes.get('/orders', async (c) => {
  const rows = await db
    .select({ order: orders, tenant: tenants, pkg: packages, user: users })
    .from(orders)
    .innerJoin(tenants, eq(tenants.id, orders.tenantId))
    .innerJoin(packages, eq(packages.id, orders.packageId))
    .innerJoin(users, eq(users.id, orders.userId))
    .orderBy(desc(orders.createdAt))
    .limit(300)
  return c.json({
    orders: rows.map(({ order, tenant, pkg, user }) => ({
      ...order,
      tenantName: tenant.name,
      packageName: pkg.name,
      studentName: user.name,
    })),
  })
})

superRoutes.get('/payouts', async (c) => {
  const rows = await db
    .select({ payout: payouts, tenant: tenants })
    .from(payouts)
    .innerJoin(tenants, eq(tenants.id, payouts.tenantId))
    .orderBy(desc(payouts.createdAt))
  return c.json({ payouts: rows.map(({ payout, tenant }) => ({ ...payout, tenantName: tenant.name, tenantSlug: tenant.slug })) })
})

superRoutes.post('/payouts/:id/approve', async (c) => {
  const body = z.object({ proofUrl: z.string().optional() }).parse(await c.req.json().catch(() => ({})))
  const [payout] = await db.select().from(payouts).where(eq(payouts.id, c.req.param('id'))).limit(1)
  if (!payout) return c.json({ error: 'Payout tidak ditemukan' }, 404)
  if (payout.status !== 'pending') return c.json({ error: 'Payout sudah diproses' }, 409)

  await recordPayout({ tenantId: payout.tenantId, payoutId: payout.id, amountIdr: payout.amountIdr })
  const [updated] = await db
    .update(payouts)
    .set({ status: 'paid', reviewedBy: c.get('user')!.id, reviewedAt: new Date(), proofUrl: body.proofUrl })
    .where(eq(payouts.id, payout.id))
    .returning()
  return c.json({ payout: updated })
})

superRoutes.post('/payouts/:id/reject', async (c) => {
  const body = z.object({ note: z.string().min(3).max(300) }).parse(await c.req.json())
  const [updated] = await db
    .update(payouts)
    .set({ status: 'rejected', note: body.note, reviewedBy: c.get('user')!.id, reviewedAt: new Date() })
    .where(eq(payouts.id, c.req.param('id')))
    .returning()
  return c.json({ payout: updated })
})

superRoutes.get('/affiliate-payouts', async (c) => {
  return c.json({ payouts: await listAffiliatePayoutsForAdmin() })
})

/** Staf tenant dan afiliasi mendapat kabar setelah review, bukan saat pengajuan. */
async function announceAffiliatePayoutDecision(payoutId: string, decision: 'paid' | 'rejected') {
  const [detail] = await db
    .select({ payout: affiliatePayouts, affiliate: affiliates, tenant: tenants })
    .from(affiliatePayouts)
    .innerJoin(affiliates, eq(affiliates.id, affiliatePayouts.affiliateId))
    .innerJoin(tenants, eq(tenants.id, affiliatePayouts.tenantId))
    .where(eq(affiliatePayouts.id, payoutId))
    .limit(1)
  if (!detail) return

  const { payout, affiliate, tenant } = detail
  const affiliateName = affiliate.name ?? affiliate.email
  await notifyTenantStaff(tenant.id, {
    type: 'affiliate_payout',
    title: decision === 'paid' ? 'Komisi afiliasi dikonfirmasi' : 'Pencairan afiliasi ditolak',
    body: `${affiliateName} — ${payout.amountIdr.toLocaleString('id-ID')}`,
    href: `/${tenant.slug}/admin/afiliasi`,
  })
  queueMail(
    affiliatePayoutMail({
      to: affiliate.email,
      name: affiliateName,
      brand: tenant.name,
      brandColor: (tenant.brandJson as any)?.primary,
      amountIdr: payout.amountIdr,
      decision,
      proofUrl: payout.proofUrl,
      note: payout.note,
      url: tenantUrl(tenant, '/admin/afiliasi'),
    }),
    { tenantId: tenant.id },
  )
}

superRoutes.post('/affiliate-payouts/:id/approve', async (c) => {
  const body = z.object({ proofUrl: z.string().trim().max(500).optional() }).parse(await c.req.json().catch(() => ({})))
  try {
    const updated = await reviewAffiliatePayout({
      id: c.req.param('id'),
      reviewerId: c.get('user')!.id,
      decision: 'paid',
      proofUrl: body.proofUrl,
    })
    await announceAffiliatePayoutDecision(updated.id, 'paid')
    return c.json({ payout: updated })
  } catch (error) {
    if (error instanceof AffiliatePayoutError) return c.json({ error: error.message }, error.status)
    throw error
  }
})

superRoutes.post('/affiliate-payouts/:id/reject', async (c) => {
  const body = z.object({ note: z.string().trim().min(3).max(300) }).parse(await c.req.json())
  try {
    const updated = await reviewAffiliatePayout({
      id: c.req.param('id'),
      reviewerId: c.get('user')!.id,
      decision: 'rejected',
      note: body.note,
    })
    await announceAffiliatePayoutDecision(updated.id, 'rejected')
    return c.json({ payout: updated })
  } catch (error) {
    if (error instanceof AffiliatePayoutError) return c.json({ error: error.message }, error.status)
    throw error
  }
})

superRoutes.get('/audit', async (c) => {
  const rows = await db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(200)
  return c.json({ audit: rows })
})

/* ------------------------------ upload ------------------------------ */

superRoutes.post('/uploads', async (c) => {
  const user = c.get('user')!
  const body = await c.req.parseBody()
  const file = body.file
  if (!(file instanceof File)) return c.json({ error: 'File tidak ditemukan' }, 400)
  const invalid = validateUpload(file.type, file.size)
  if (invalid) return c.json({ error: invalid }, 422)

  const key = buildKey(null, file.type, file.name)
  const stored = await putObject({ key, body: await file.arrayBuffer(), mime: file.type, size: file.size })
  return c.json({ url: stored.url, key: stored.key, provider: stored.provider }, 201)
})

/* ------------------------------ helper ------------------------------ */

async function validateTemplate(templateId: string) {
  const problems: string[] = []
  const sections = await db.select().from(templateSections).where(eq(templateSections.templateId, templateId))
  if (!sections.length) problems.push('Template belum memiliki section')

  const parts = sections.length
    ? await db.select().from(templateParts).where(inArray(templateParts.sectionId, sections.map((s) => s.id)))
    : []
  if (!parts.length) problems.push('Template belum memiliki part/tipe soal')

  for (const part of parts) {
    const [family] = await db.select().from(partFamilies).where(eq(partFamilies.id, part.familyId)).limit(1)
    const code = family?.code ?? part.id
    const [bankCount] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(questionBank)
      .where(and(eq(questionBank.familyId, part.familyId), eq(questionBank.status, 'active')))

    const quota =
      part.groupMode === 'single'
        ? part.questionCount
        : part.groupCount * (part.questionsPerGroup || 1)

    if (quota <= 0) problems.push(`Part ${code}: kuota soal belum diisi`)
    if (part.poolMin > 0 && (bankCount?.n ?? 0) < part.poolMin) {
      problems.push(`Part ${code}: pool ${bankCount?.n ?? 0} < minimum ${part.poolMin}`)
    }
    if (part.poolMin === 0 && (bankCount?.n ?? 0) < quota) {
      problems.push(`Part ${code}: soal tersedia ${bankCount?.n ?? 0}, butuh ${quota}`)
    }
    if (part.groupMode !== 'single') {
      const groups = await db
        .select({ id: questionGroups.id })
        .from(questionGroups)
        .where(eq(questionGroups.familyId, part.familyId))
      if (groups.length < part.groupCount) {
        problems.push(`Part ${code}: grup tersedia ${groups.length}, butuh ${part.groupCount}`)
      }
    }
  }
  return problems
}

async function writeAudit(
  c: any,
  action: string,
  entity: string,
  entityId: string,
  after: Record<string, any>,
) {
  const user = c.get('user')
  await db.insert(auditLog).values({
    id: newId('aud'),
    actorId: user?.id ?? null,
    action,
    entity,
    entityId,
    afterJson: after,
  })
}


/* ------------------------------ langganan ------------------------------ */

superRoutes.get('/plans', async (c) => {
  const plans = await db
    .select()
    .from(subscriptionPlans)
    .orderBy(asc(subscriptionPlans.sortOrder))
  const counts = await db
    .select({ tier: tenantSubscriptions.tier, n: sql<number>`count(*)::int` })
    .from(tenantSubscriptions)
    .where(eq(tenantSubscriptions.status, 'active'))
    .groupBy(tenantSubscriptions.tier)
  const byTier = new Map(counts.map((row) => [row.tier, row.n]))
  return c.json({
    plans: plans.map((plan) => ({ ...plan, activeTenants: byTier.get(plan.tier) ?? 0 })),
  })
})

superRoutes.patch('/plans/:id', async (c) => {
  const body = z
    .object({ priceIdr: z.number().int().min(0).optional(), isActive: z.boolean().optional() })
    .parse(await c.req.json())
  const [updated] = await db
    .update(subscriptionPlans)
    .set({
      ...(body.priceIdr !== undefined ? { priceIdr: body.priceIdr } : {}),
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
    })
    .where(eq(subscriptionPlans.id, c.req.param('id')))
    .returning()
  if (!updated) return c.json({ error: 'Paket tidak ditemukan' }, 404)
  return c.json({ plan: updated })
})

superRoutes.post('/tenants/:id/subscription', async (c) => {
  const body = z
    .object({
      tier: z.enum(TIERS),
      periodDays: z.number().int().min(1).max(3650).nullable().optional(),
    })
    .parse(await c.req.json())
  const [tenant] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, c.req.param('id'))).limit(1)
  if (!tenant) return c.json({ error: 'Tenant tidak ditemukan' }, 404)
  const result = await setTenantTier({
    tenantId: tenant.id,
    tier: body.tier as Tier,
    periodDays: body.periodDays ?? 30,
  })
  return c.json({ ...result, label: TIER_LABEL[result.tier] })
})
