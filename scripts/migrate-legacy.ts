/**
 * Migrasi data dari database Toeflynk lama (Next.js + Prisma) ke model baru
 * (Hono + Drizzle, multi-tenant).
 *
 * Sumber dibaca lewat `LEGACY_DATABASE_URL` (read-only). Tujuan memakai
 * `DATABASE_URL` yang sama dengan aplikasi. Skrip berjalan dalam SATU transaksi:
 * bila ada yang gagal, tidak ada baris yang tersimpan.
 *
 *   LEGACY_DATABASE_URL=postgres://... DATABASE_URL=postgres://... \
 *     bun run scripts/migrate-legacy.ts [--dry-run]
 *
 * Cakupan:
 *   - User seller -> users + tenants + tenant_members(owner) + tenant_subscriptions
 *   - StudentAccount -> users + tenant_members(student)
 *   - QuestionBank/QuestionOption/ReadingPassage -> part_families, question_groups, question_bank
 *   - Scoring TOEFL ITP (tabel konversi lama = baru) -> scoring_profiles + score_bands
 *   - Template 50/40/50 -> exam_templates + template_sections + template_parts
 *   - Product TOEFL_SIMULATION -> exams + packages
 *   - Order -> orders (+ payments bila ada uang masuk)
 *   - StudentExamCredit -> entitlements
 *   - ExamSession/ExamAnswer/ExamActivityLog/ExamResult -> attempts, attempt_groups,
 *     attempt_items, answers, attempt_violations, attempt_events, certificates
 *
 * Sengaja tidak dimigrasi (tidak ada padanan / bukan data inti):
 *   - produk non-simulasi (COURSE, EBOOK, WORKSHOP, COACHING)
 *   - akun demo seed lama (user1..user4@toeflynk.com) beserta produknya
 *   - PromoCodeCredit/PromoCodePurchase, Customer, Notification, ProductView,
 *     MicrositeView, AffiliateClick, SellerTierLog, AdminAuditLog, Subscription
 *   - template sertifikat & microsite HTML (brand/contact dipetakan ke tenant)
 */
import postgres from 'postgres'
import { eq, sql } from 'drizzle-orm'
import { db, sql as targetSql } from '../server/db/client'
import * as s from '../server/db/schema'
import { newCode, newId, newToken } from '../server/lib/ids'
import { hashPassword } from '../server/lib/password'
import { sha256 } from '../server/lib/crypto'
import { itpMap, levelFor } from '../server/services/conversion'
import { signPayload } from '../server/services/certificate'
import { defaultSiteDocument } from '../shared/blocks'
import { validateSlug } from '../shared/constants'

const legacyUrl =
  process.env.LEGACY_DATABASE_URL ?? 'postgres://toeflynk:toeflynk@127.0.0.1:5433/toeflynk_old'
const dryRun = process.argv.includes('--dry-run')

/** Akun demo dari seed Prisma lama — bukan pelanggan sungguhan. */
const DEMO_EMAILS = new Set([
  'user1@toeflynk.com',
  'user2@toeflynk.com',
  'user3@toeflynk.com',
  'user4@toeflynk.com',
])

const FAMILY = {
  listening: 'legacy.itp.listening',
  completion: 'legacy.itp.structure.completion',
  written: 'legacy.itp.structure.written',
  reading: 'legacy.itp.reading',
} as const

const FAMILY_NAME: Record<string, string> = {
  [FAMILY.listening]: 'Listening — Bank Lama',
  [FAMILY.completion]: 'Structure — Sentence Completion (Bank Lama)',
  [FAMILY.written]: 'Written Expression (Bank Lama)',
  [FAMILY.reading]: 'Reading Comprehension (Bank Lama)',
}

const TEMPLATE_NAME = 'TOEFL ITP — Format Lengkap (Bank Lama)'
const PACKAGE_DURATION_DAYS = 365
const ENTITLEMENT_VALID_DAYS = 365
const EXAM_DURATION_MIN = 35 + 25 + 55

/* ----------------------------- util teks ----------------------------- */

function decodeEntities(str: string) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
}

/** HTML lama (WordPress-style &nbsp; + <p>) -> teks biasa untuk UI baru. */
function htmlToText(html: string) {
  if (!html) return ''
  let out = String(html)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  out = decodeEntities(out).replace(/\u00a0/g, ' ')
  out = out
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
  return out.replace(/\n{3,}/g, '\n\n').trim()
}

function inlineText(value: string) {
  return htmlToText(value).replace(/\s+/g, ' ').trim()
}

const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86400000)
const asDate = (value: any): Date => (value instanceof Date ? value : new Date(value))

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

async function insertChunks(tx: any, table: any, rows: any[], size = 400) {
  for (const part of chunk(rows, size)) {
    if (part.length) await tx.insert(table).values(part)
  }
}

/* ------------------------------- sumber ------------------------------- */

const src = postgres(legacyUrl, { max: 1, onnotice: () => {} })

const [
  oldUsers,
  oldProfiles,
  oldMicrosites,
  oldStudents,
  oldCredits,
  oldProducts,
  oldProductSettings,
  oldOrders,
  oldResults,
  oldSessions,
  oldAnswers,
  oldLogs,
  oldQuestions,
  oldOptions,
  oldPassages,
] = await Promise.all([
  src<any[]>`select * from "User" order by "createdAt"`,
  src<any[]>`select * from "SellerProfile"`,
  src<any[]>`select * from "MicrositeSettings"`,
  src<any[]>`select * from "StudentAccount" order by "createdAt"`,
  src<any[]>`select * from "StudentExamCredit" order by "createdAt"`,
  src<any[]>`select * from "Product" order by "createdAt"`,
  src<any[]>`select * from "ProductSettings"`,
  src<any[]>`select * from "Order" order by "createdAt"`,
  src<any[]>`select * from "ExamResult" order by "createdAt"`,
  src<any[]>`select * from "ExamSession" order by "createdAt"`,
  src<any[]>`select * from "ExamAnswer" order by "createdAt"`,
  src<any[]>`select * from "ExamActivityLog" order by "createdAt"`,
  src<any[]>`select * from "QuestionBank" order by "questionNumber"`,
  src<any[]>`select * from "QuestionOption" order by "optionKey"`,
  src<any[]>`select * from "ReadingPassage" order by "createdAt"`,
])

const profileByUser = new Map(oldProfiles.map((p) => [p.userId, p]))
const micrositeByUser = new Map(oldMicrosites.map((m) => [m.userId, m]))
const settingsByProduct = new Map(oldProductSettings.map((p) => [p.productId, p]))
const studentById = new Map(oldStudents.map((st) => [st.id, st]))
const optionsByQuestion = new Map<string, any[]>()
for (const o of oldOptions) {
  const list = optionsByQuestion.get(o.questionId) ?? []
  list.push(o)
  optionsByQuestion.set(o.questionId, list)
}
const answersBySession = new Map<string, any[]>()
for (const a of oldAnswers) {
  const list = answersBySession.get(a.sessionId) ?? []
  list.push(a)
  answersBySession.set(a.sessionId, list)
}
const logsBySession = new Map<string, any[]>()
for (const l of oldLogs) {
  const list = logsBySession.get(l.sessionId) ?? []
  list.push(l)
  logsBySession.set(l.sessionId, list)
}

// Hasil lama dipasangkan ke sesi lewat studentId + completedAt (tidak ada FK eksplisit).
const resultBySession = new Map<string, any>()
for (const session of oldSessions) {
  const completed = session.completedAt ? asDate(session.completedAt) : asDate(session.createdAt)
  const match = oldResults.find(
    (r) =>
      r.studentId === session.studentId &&
      Math.abs(asDate(r.createdAt).getTime() - completed.getTime()) <= 5000,
  )
  if (match) resultBySession.set(session.id, match)
}

/* ----------------------------- transformasi ----------------------------- */

const warnings: string[] = []

// 1. Seller -> tenant
const sellerUsers = oldUsers.filter(
  (u) => profileByUser.has(u.id) && !DEMO_EMAILS.has(String(u.email).toLowerCase()),
)

interface TenantPlan {
  oldUserId: string
  tenantId: string
  slug: string
  name: string
  profile: any
  microsite: any
  tier: string
  status: string
  startedAt: Date
  expiresAt: Date | null
}

const tenants: TenantPlan[] = sellerUsers.map((u) => {
  const profile = profileByUser.get(u.id)
  const microsite = micrositeByUser.get(u.id) ?? {}
  let slug = String(u.username ?? '').toLowerCase().trim()
  if (validateSlug(slug)) slug = `seller-${String(u.id).slice(-8).toLowerCase()}`
  const name = String(profile?.headline ?? '').trim() || String(u.name ?? u.username ?? slug)
  const tier = String(profile?.sellerTier ?? 'FREE').toLowerCase()
  const startedAt = profile?.subscriptionStart ? asDate(profile.subscriptionStart) : asDate(u.createdAt)
  const expiresAt = profile?.subscriptionEnd ? asDate(profile.subscriptionEnd) : null
  const status = expiresAt && expiresAt.getTime() <= Date.now() ? 'expired' : 'active'
  return {
    oldUserId: u.id,
    tenantId: newId('tnt'),
    slug,
    name,
    profile,
    microsite,
    tier: ['free', 'starter', 'pro', 'business'].includes(tier) ? tier : 'free',
    status,
    startedAt,
    expiresAt,
  }
})

const tenantByOldUser = new Map(tenants.map((t) => [t.oldUserId, t]))
const tenantBySlug = new Map(tenants.map((t) => [t.slug, t]))

// 2. User + keanggotaan
const userIdByEmail = new Map<string, string>()
const userIdByOldUser = new Map<string, string>()
const placeholderHash = await hashPassword(newToken())

const userRows: any[] = []
const memberRows: any[] = []

for (const u of sellerUsers) {
  const plan = tenantByOldUser.get(u.id)!
  const email = String(u.email).toLowerCase().trim()
  const microsite = plan.microsite
  userRows.push({
    id: u.id,
    email,
    passwordHash: u.password, // bcrypt lama kompatibel dengan bcryptjs baru
    name: String(u.name ?? u.username ?? email),
    phone: plan.profile?.whatsapp || microsite.contactPhone || null,
    locale: 'id',
    isSuperadmin: u.role === 'ADMIN',
    status: 'active',
    avatarUrl: u.avatar ?? null,
    createdAt: asDate(u.createdAt),
  })
  userIdByEmail.set(email, u.id)
  userIdByOldUser.set(u.id, u.id)
  memberRows.push({
    id: newId('tmb'),
    tenantId: plan.tenantId,
    userId: u.id,
    role: 'owner',
    createdAt: asDate(u.createdAt),
  })
}

const memberKey = new Set(memberRows.map((m) => `${m.tenantId}:${m.userId}`))
const studentUserMap = new Map<string, string>() // StudentAccount.id -> userId
const studentAccountRows: any[] = []

for (const st of oldStudents) {
  const plan = tenantByOldUser.get(st.ownerUserId)
  if (!plan) continue // mahasiswa milik seller demo / tidak termigrasi
  const email = String(st.buyerEmail).toLowerCase().trim()
  let userId = userIdByEmail.get(email)
  if (!userId) {
    userId = newId('usr')
    userIdByEmail.set(email, userId)
    userRows.push({
      id: userId,
      email,
      passwordHash: placeholderHash, // acak; siswa masuk lewat "lupa kata sandi"
      name: String(st.buyerName ?? email),
      phone: st.buyerWhatsapp || null,
      locale: 'id',
      isSuperadmin: false,
      status: 'active',
      createdAt: asDate(st.createdAt),
    })
  }
  studentUserMap.set(st.id, userId)
  studentAccountRows.push({ ...st, userId })
  const key = `${plan.tenantId}:${userId}`
  if (!memberKey.has(key)) {
    memberKey.add(key)
    memberRows.push({
      id: newId('tmb'),
      tenantId: plan.tenantId,
      userId,
      role: 'student',
      createdAt: asDate(st.createdAt),
    })
  }
}

// 3. Produk simulasi -> exam + package
interface ProductPlan {
  productId: string
  tenantId: string
  examId: string
  packageId: string
  title: string
  priceIdr: number
  attemptLimit: number
  certificateIncluded: boolean
  isActive: boolean
  createdAt: Date
  description: string | null
}

const simProducts = oldProducts.filter(
  (p) => p.productType === 'TOEFL_SIMULATION' && tenantByOldUser.has(p.userId),
)
const productPlans: ProductPlan[] = []
const examByTenant = new Map<string, { id: string; title: string; createdAt: Date }>()

// Produk dalam satu tenant dengan judul sama berbagi satu exam, beda paket.
const productsByTenant = new Map<string, any[]>()
for (const p of simProducts) {
  const list = productsByTenant.get(p.userId) ?? []
  list.push(p)
  productsByTenant.set(p.userId, list)
}

for (const [ownerOldId, products] of productsByTenant) {
  const plan = tenantByOldUser.get(ownerOldId)!
  const ordered = [...products].sort((a, b) => {
    const aa = settingsByProduct.get(a.id)
    const bb = settingsByProduct.get(b.id)
    const activeDiff = Number(Boolean(aa?.isArchived)) - Number(Boolean(bb?.isArchived))
    if (activeDiff) return activeDiff
    return asDate(a.createdAt).getTime() - asDate(b.createdAt).getTime()
  })
  const primary = ordered[0]
  const examId = newId('exm')
  examByTenant.set(plan.tenantId, {
    id: examId,
    title: String(primary.title),
    createdAt: asDate(primary.createdAt),
  })

  const titleCount = new Map<string, number>()
  for (const p of ordered) titleCount.set(p.title, (titleCount.get(p.title) ?? 0) + 1)

  ordered.forEach((p, index) => {
    const st = settingsByProduct.get(p.id) ?? {}
    const price = Number(st.promoPrice ?? p.price ?? 0)
    const attemptLimit = Math.max(1, Number(st.examCredits ?? 1))
    const title = String(p.title)
    const name = (titleCount.get(title) ?? 0) > 1
      ? `${title} — Rp${price.toLocaleString('id-ID')}`
      : title
    productPlans.push({
      productId: p.id,
      tenantId: plan.tenantId,
      examId,
      packageId: newId('pkg'),
      title: name,
      priceIdr: price,
      attemptLimit,
      certificateIncluded: st.certificateIncluded !== false,
      isActive: !st.isArchived,
      createdAt: asDate(p.createdAt),
      description: p.description ? htmlToText(String(p.description)) : null,
    })
    void index
  })
}

const productPlanById = new Map(productPlans.map((p) => [p.productId, p]))
const productTitleByExam = new Map<string, string>()
for (const p of simProducts) {
  const plan = productPlanById.get(p.id)
  if (plan && !productTitleByExam.has(plan.examId)) productTitleByExam.set(plan.examId, String(p.title))
}
const examDescriptionByTenant = new Map<string, string | null>()
for (const p of simProducts) {
  const plan = productPlanById.get(p.id)
  if (plan && !examDescriptionByTenant.has(plan.tenantId)) {
    examDescriptionByTenant.set(plan.tenantId, p.description ? htmlToText(String(p.description)) : null)
  }
}

// 4. Order + entitlement
const orderRows: any[] = []
const paymentRows: any[] = []
const orderPlanByOldId = new Map<string, { id: string; invoiceNo: string; creditId?: string }>()
const orderIdsByStudentProduct = new Map<string, string[]>()

for (const o of oldOrders) {
  const product = productPlanById.get(o.productId)
  if (!product) continue
  const st = studentById.get(o.studentId)
  const userId = st ? studentUserMap.get(st.id) : undefined
  if (!userId) {
    warnings.push(`Order ${o.id} dilewati: siswa tidak ditemukan`)
    continue
  }
  const createdAt = asDate(o.createdAt)
  let status: string
  if (o.status === 'COMPLETED') status = 'fulfilled'
  else if (o.status === 'REFUNDED') status = 'refunded'
  else if (o.status === 'CANCELLED') status = 'failed'
  else status = createdAt.getTime() + 86400000 < Date.now() ? 'expired' : 'pending'

  const discount = Math.max(0, Math.min(product.priceIdr, Number(o.discountAmount ?? 0)))
  const net = Math.max(0, product.priceIdr - discount)
  const orderId = newId('ord')
  orderRows.push({
    id: orderId,
    invoiceNo: String(o.id),
    tenantId: product.tenantId,
    userId,
    packageId: product.packageId,
    amountIdr: product.priceIdr,
    discountIdr: discount,
    promoCode: null,
    affiliateId: null,
    commissionBps: 0,
    commissionIdr: 0,
    resellerNetIdr: net,
    status,
    provider: 'legacy',
    providerRef: o.promoCreditId ?? null,
    paidAt: o.status === 'COMPLETED' ? createdAt : null,
    expiresAt: addDays(createdAt, 1),
    createdAt,
  })
  orderPlanByOldId.set(o.id, { id: orderId })
  if (o.status === 'COMPLETED') {
    const key = `${o.studentId}:${o.productId}`
    const list = orderIdsByStudentProduct.get(key) ?? []
    list.push(orderId)
    orderIdsByStudentProduct.set(key, list)
    if (net > 0) {
      paymentRows.push({
        id: newId('pay'),
        orderId,
        provider: 'legacy',
        providerTxnId: null,
        method: 'legacy',
        amountIdr: net,
        status: 'paid',
        rawJson: { legacyOrderId: o.id, promoCreditId: o.promoCreditId ?? null },
        createdAt,
      })
    }
  }
}

const entitlementRows: any[] = []
const entitlementIdByCredit = new Map<string, string>()
for (const c of oldCredits) {
  const product = productPlanById.get(c.productId)
  const st = studentById.get(c.studentId)
  const userId = st ? studentUserMap.get(st.id) : undefined
  if (!product || !userId) continue
  const createdAt = asDate(c.createdAt)
  const entId = newId('ent')
  entitlementIdByCredit.set(c.id, entId)
  const orderPool = orderIdsByStudentProduct.get(`${c.studentId}:${c.productId}`) ?? []
  const orderId = orderPool.shift() ?? null
  orderIdsByStudentProduct.set(`${c.studentId}:${c.productId}`, orderPool)
  const total = Math.max(0, Number(c.totalCredit ?? 0))
  const used = Math.max(0, Math.min(total, Number(c.usedCredit ?? 0)))
  entitlementRows.push({
    id: entId,
    tenantId: product.tenantId,
    userId,
    packageId: product.packageId,
    examId: product.examId,
    orderId,
    examType: 'toefl_itp',
    attemptsTotal: total,
    attemptsUsed: used,
    startsAt: createdAt,
    expiresAt: addDays(createdAt, ENTITLEMENT_VALID_DAYS),
    status: 'active',
    createdAt,
  })
}
// entitlement per (studentAccount:product) untuk ditautkan ke attempt
const entitlementByStudentProduct = new Map<string, string>()
for (const c of oldCredits) {
  const id = entitlementIdByCredit.get(c.id)
  if (id) entitlementByStudentProduct.set(`${c.studentId}:${c.productId}`, id)
}

/* ------------------------------ bank soal ------------------------------ */

const sortedQuestions = [...oldQuestions].sort((a, b) => {
  const order = { LISTENING: 0, STRUCTURE: 1, READING: 2 } as Record<string, number>
  const d = (order[a.section] ?? 9) - (order[b.section] ?? 9)
  return d || a.questionNumber - b.questionNumber
})

const questionFamily = (q: any) => {
  if (q.section === 'LISTENING') return FAMILY.listening
  if (q.section === 'STRUCTURE') {
    return q.structureType === 'ERROR_IDENTIFICATION' ? FAMILY.written : FAMILY.completion
  }
  return FAMILY.reading
}

const questionPlanById = new Map<string, { id: string; familyCode: string; partKey: 'listening' | 'completion' | 'written' | 'reading'; correct: string; section: string }>()
for (const q of sortedQuestions) {
  const familyCode = questionFamily(q)
  const partKey =
    familyCode === FAMILY.listening ? 'listening'
      : familyCode === FAMILY.completion ? 'completion'
        : familyCode === FAMILY.written ? 'written'
          : 'reading'
  questionPlanById.set(q.id, {
    id: q.id,
    familyCode,
    partKey,
    correct: String(q.correctAnswer).trim().toUpperCase(),
    section: q.section,
  })
}

/* ------------------------------ attempt plan ------------------------------ */

const sessionsWithData = oldSessions.filter((session) => {
  const st = studentById.get(session.studentId)
  const product = oldProducts.find((p) => p.id === resultBySession.get(session.id)?.productId)
  const ok = Boolean(st && studentUserMap.get(st.id) && product && productPlanById.get(product.id))
  if (!ok) warnings.push(`Sesi ${session.id} dilewati: siswa/produk tidak termigrasi`)
  return ok
})

/* ------------------------------ cek konflik ------------------------------ */

const wantedSlugs = new Set(tenants.map((t) => t.slug))
const allExistingSlugs = await db.select({ slug: s.tenants.slug }).from(s.tenants)
const conflictSlugs = allExistingSlugs.map((r) => r.slug).filter((slug) => wantedSlugs.has(slug))
if (conflictSlugs.length) {
  console.error(`✗ Tenant dengan slug berikut sudah ada di database tujuan: ${conflictSlugs.join(', ')}`)
  console.error('  Gunakan database kosong (setelah migrate) atau hapus tenant lama terlebih dahulu.')
  await src.end()
  await targetSql.end()
  process.exit(1)
}

/* ------------------------------ tulis target ------------------------------ */

class DryRunRollback extends Error {}

let summary: Record<string, any> = {}

try {
  await db.transaction(async (tx) => {
    /* tenant + brand + langganan + website */
    await insertChunks(tx, s.users, userRows)
    await insertChunks(tx, s.tenantMembers, memberRows)

    const fontMap: Record<string, 'inter' | 'plus-jakarta' | 'manrope'> = {
      inter: 'inter',
      'plus jakarta sans': 'plus-jakarta',
      'plus-jakarta': 'plus-jakarta',
      manrope: 'manrope',
    }
    const tenantRows = tenants.map((t) => {
      const ms = t.microsite ?? {}
      const contact: Record<string, string> = {}
      const whatsapp = ms.contactPhone || t.profile?.whatsapp
      const email = ms.contactEmail || sellerUsers.find((u) => u.id === t.oldUserId)?.email
      if (whatsapp) contact.whatsapp = String(whatsapp)
      if (email) contact.email = String(email)
      if (ms.contactAddress) contact.address = String(ms.contactAddress)
      for (const key of ['instagram', 'facebook', 'twitter', 'youtube', 'tiktok', 'linkedin']) {
        const value = ms[`social${key.charAt(0).toUpperCase()}${key.slice(1)}`]
        if (value) contact[key] = String(value)
      }
      const brand: Record<string, any> = {
        primary: ms.primaryColor || '#1d4ed8',
        secondary: ms.secondaryColor || '#0f172a',
        accent: ms.accentColor || '#f59e0b',
        font: fontMap[String(ms.fontFamily ?? 'inter').toLowerCase()] ?? 'inter',
        radius: 16,
        mode: ms.themeMode === 'dark' ? 'dark' : 'light',
      }
      if (whatsapp) brand.whatsapp = String(whatsapp)
      if (ms.socialInstagram) brand.instagram = String(ms.socialInstagram)
      if (ms.contactAddress) brand.address = String(ms.contactAddress)

      const customDomain = t.profile?.customDomain
        ? String(t.profile.customDomain).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').trim()
        : null
      const verifiedAt = t.profile?.domainVerified
        ? t.profile?.domainVerifiedAt
          ? asDate(t.profile.domainVerifiedAt)
          : asDate(t.profile.updatedAt)
        : null

      return {
        id: t.tenantId,
        slug: t.slug,
        name: t.name,
        ownerUserId: t.oldUserId,
        status: 'active',
        commissionBps: 500,
        balanceIdr: Number(t.profile?.balance ?? 0),
        logoUrl: null,
        description: t.profile?.bio || null,
        defaultLocale: 'id',
        brandJson: brand,
        contactJson: Object.keys(contact).length ? contact : null,
        customDomain: customDomain || null,
        customDomainToken: null,
        customDomainVerifiedAt: verifiedAt,
        customDomainCheckedAt: null,
        customDomainCfId: verifiedAt ? t.profile?.cloudflareHostnameId ?? null : null,
        createdAt: asDate(t.profile?.createdAt ?? t.startedAt),
      }
    })
    await insertChunks(tx, s.tenants, tenantRows)

    await insertChunks(
      tx,
      s.tenantSubscriptions,
      tenants.map((t) => ({
        tenantId: t.tenantId,
        tier: t.tier,
        status: t.status,
        startedAt: t.startedAt,
        expiresAt: t.expiresAt,
      })),
    )

    await insertChunks(
      tx,
      s.siteDocuments,
      tenants.map((t) => ({
        id: newId('doc'),
        tenantId: t.tenantId,
        draftJson: defaultSiteDocument(t.name),
        publishedJson: defaultSiteDocument(t.name),
        version: 1,
        publishedAt: new Date(),
      })),
    )

    /* scoring TOEFL ITP */
    let [profile] = await tx
      .select()
      .from(s.scoringProfiles)
      .where(sql`${s.scoringProfiles.examType} = 'toefl_itp' and ${s.scoringProfiles.tenantId} is null`)
      .limit(1)
    if (!profile) {
      const profileId = newId('scp')
      await tx.insert(s.scoringProfiles).values({
        id: profileId,
        tenantId: null,
        examType: 'toefl_itp',
        name: 'TOEFL ITP (310–677)',
        version: 1,
        isActive: true,
        configJson: { total: 'average*10' },
      })
      const bandRows = [
        { skill: 'listening' as const, rawMax: 50 },
        { skill: 'structure' as const, rawMax: 40 },
        { skill: 'reading' as const, rawMax: 50 },
      ].map((b) => ({
        id: newId('sbd'),
        profileId,
        partKey: b.skill,
        level: 'section',
        rawMin: 0,
        rawMax: b.rawMax,
        outMin: 31,
        outMax: 68,
        mode: 'lookup',
        mapJson: itpMap(b.skill),
      }))
      await tx.insert(s.scoreBands).values(bandRows)
      profile = { id: profileId } as any
    }

    /* part families */
    const familyIdByCode = new Map<string, string>()
    const existingFamilies = await tx.select().from(s.partFamilies)
    for (const f of existingFamilies) {
      if (Object.values(FAMILY).includes(f.code as any)) familyIdByCode.set(f.code, f.id)
    }
    for (const code of Object.values(FAMILY)) {
      if (familyIdByCode.has(code)) continue
      const id = newId('fam')
      await tx.insert(s.partFamilies).values({
        id,
        examType: 'toefl_itp',
        skill: code === FAMILY.listening ? 'listening' : code === FAMILY.reading ? 'reading' : 'structure',
        code,
        name: FAMILY_NAME[code],
      })
      familyIdByCode.set(code, id)
    }

    /* reading passages -> question_groups */
    const passages = oldPassages
      .map((p, index) => ({ passage: p, index }))
      .sort((a, b) => {
        const minA = Math.min(
          ...oldQuestions.filter((q) => q.passageId === a.passage.id).map((q) => q.questionNumber),
          Number.MAX_SAFE_INTEGER,
        )
        const minB = Math.min(
          ...oldQuestions.filter((q) => q.passageId === b.passage.id).map((q) => q.questionNumber),
          Number.MAX_SAFE_INTEGER,
        )
        return minA - minB
      })
    const readingFamilyId = familyIdByCode.get(FAMILY.reading)!
    const passageBodyById = new Map<string, string>()
    const groupRows = passages.map(({ passage }, index) => {
      const body = htmlToText(String(passage.passageText ?? ''))
      passageBodyById.set(passage.id, body)
      return {
        id: passage.id,
        familyId: readingFamilyId,
        title: inlineText(String(passage.title ?? `Passage ${index + 1}`)),
        body,
        audioUrl: null,
        imageUrl: null,
        position: index,
        createdAt: asDate(passage.createdAt),
      }
    })
    await insertChunks(tx, s.questionGroups, groupRows)

    /* question bank */
    const questionRows = sortedQuestions.map((q) => {
      const plan = questionPlanById.get(q.id)!
      const opts = (optionsByQuestion.get(q.id) ?? [])
        .slice()
        .sort((a, b) => String(a.optionKey).localeCompare(String(b.optionKey)))
        .map((o) => ({ key: String(o.optionKey), text: inlineText(String(o.optionText ?? '')) }))
      return {
        id: q.id,
        familyId: familyIdByCode.get(plan.familyCode)!,
        groupId: q.section === 'READING' ? q.passageId ?? null : null,
        type: 'mc',
        stem: htmlToText(String(q.questionText ?? '')),
        optionsJson: opts,
        correctJson: [plan.correct],
        extraJson: null,
        audioUrl: q.audioUrl || null,
        imageUrl: null,
        difficulty: 'medium',
        explanation: q.explanation ? htmlToText(String(q.explanation)) : null,
        tags: ['legacy'],
        status: 'active',
        supersededBy: null,
        createdAt: asDate(q.createdAt),
      }
    })
    await insertChunks(tx, s.questionBank, questionRows)

    /* template 50/40/50 */
    const [maxVersion] = await tx
      .select({ v: sql<number>`coalesce(max(${s.examTemplates.version}), 0)::int` })
      .from(s.examTemplates)
      .where(eq(s.examTemplates.examType, 'toefl_itp'))
    const templateId = newId('tpl')
    const templateCreatedAt = new Date()
    await tx.insert(s.examTemplates).values({
      id: templateId,
      examType: 'toefl_itp',
      name: TEMPLATE_NAME,
      version: (maxVersion?.v ?? 0) + 1,
      status: 'active',
      scoringProfileId: profile!.id,
      settingsJson: {
        shuffleQuestions: true,
        shuffleOptions: true,
        allowBack: false,
        maxViolations: 5,
        showResult: true,
        excludeLastAttempts: 0,
      },
      publishedAt: templateCreatedAt,
      createdAt: templateCreatedAt,
    })

    interface PartPlan {
      id: string
      familyId: string
      code: string
      name: string
      skill: string
      position: number
      questionCount: number
      groupMode: 'single' | 'passage'
      groupCount: number
      questionsPerGroup: number
      audioMode: string
    }
    interface SectionPlan {
      id: string
      skill: string
      position: number
      durationMin: number
      parts: PartPlan[]
    }
    const sectionPlans: SectionPlan[] = [
      {
        id: newId('sec'),
        skill: 'listening',
        position: 0,
        durationMin: 35,
        parts: [{
          id: newId('prt'), familyId: familyIdByCode.get(FAMILY.listening)!, code: FAMILY.listening,
          name: FAMILY_NAME[FAMILY.listening], skill: 'listening', position: 0,
          questionCount: 50, groupMode: 'single', groupCount: 0, questionsPerGroup: 0, audioMode: 'per_question',
        }],
      },
      {
        id: newId('sec'),
        skill: 'structure',
        position: 1,
        durationMin: 25,
        parts: [
          {
            id: newId('prt'), familyId: familyIdByCode.get(FAMILY.completion)!, code: FAMILY.completion,
            name: FAMILY_NAME[FAMILY.completion], skill: 'structure', position: 0,
            questionCount: 15, groupMode: 'single', groupCount: 0, questionsPerGroup: 0, audioMode: 'per_question',
          },
          {
            id: newId('prt'), familyId: familyIdByCode.get(FAMILY.written)!, code: FAMILY.written,
            name: FAMILY_NAME[FAMILY.written], skill: 'structure', position: 1,
            questionCount: 25, groupMode: 'single', groupCount: 0, questionsPerGroup: 0, audioMode: 'per_question',
          },
        ],
      },
      {
        id: newId('sec'),
        skill: 'reading',
        position: 2,
        durationMin: 55,
        parts: [{
          // questionsPerGroup 0 = ambil semua soal dalam grup. Bank lama tidak
          // membagi rata 10/10/10/10/10 (10, 9, 10, 10, 11), jadi angka tetap
          // akan memotong/menambah soal dan total reading tidak lagi 50.
          id: newId('prt'), familyId: readingFamilyId, code: FAMILY.reading,
          name: FAMILY_NAME[FAMILY.reading], skill: 'reading', position: 0,
          questionCount: 0, groupMode: 'passage', groupCount: 5, questionsPerGroup: 0, audioMode: 'section',
        }],
      },
    ]

    for (const section of sectionPlans) {
      await tx.insert(s.templateSections).values({
        id: section.id,
        templateId,
        skill: section.skill as any,
        position: section.position,
        durationMin: section.durationMin,
        instructions: null,
      })
      for (const part of section.parts) {
        await tx.insert(s.templateParts).values({
          id: part.id,
          sectionId: section.id,
          familyId: part.familyId,
          position: part.position,
          instructions: null,
          questionCount: part.questionCount,
          groupMode: part.groupMode,
          groupCount: part.groupCount,
          questionsPerGroup: part.questionsPerGroup,
          audioMode: part.audioMode,
          difficultyMixJson: null,
          poolMin: 0,
          onShortfall: 'fail',
        })
      }
    }

    const blueprint = {
      templateId,
      examType: 'toefl_itp',
      sections: sectionPlans.map((section) => ({
        id: section.id,
        skill: section.skill,
        position: section.position,
        durationMin: section.durationMin,
        instructions: null,
        parts: section.parts.map((part) => ({
          id: part.id,
          familyId: part.familyId,
          code: part.code,
          name: part.name,
          skill: part.skill,
          position: part.position,
          instructions: null,
          questionCount: part.questionCount,
          groupMode: part.groupMode,
          groupCount: part.groupCount,
          questionsPerGroup: part.questionsPerGroup,
          audioMode: part.audioMode,
          difficultyMix: null,
          onShortfall: 'fail',
        })),
      })),
    }
    const partIdByKey: Record<'listening' | 'completion' | 'written' | 'reading', string> = {
      listening: sectionPlans[0].parts[0].id,
      completion: sectionPlans[1].parts[0].id,
      written: sectionPlans[1].parts[1].id,
      reading: sectionPlans[2].parts[0].id,
    }
    const partCodeByKey: Record<string, string> = {
      listening: FAMILY.listening,
      completion: FAMILY.completion,
      written: FAMILY.written,
      reading: FAMILY.reading,
    }

    /* exams + packages */
    const examRows = [...examByTenant.entries()].map(([tenantId, exam]) => ({
      id: exam.id,
      tenantId,
      templateVersionId: templateId,
      examType: 'toefl_itp',
      title: exam.title,
      description: examDescriptionByTenant.get(tenantId) ?? null,
      isActive: true,
      settingsJson: null,
      createdAt: exam.createdAt,
    }))
    await insertChunks(tx, s.exams, examRows)

    const packageRows = productPlans.map((p, index) => ({
      id: p.packageId,
      tenantId: p.tenantId,
      examId: p.examId,
      name: p.title,
      examType: 'toefl_itp',
      description: p.description,
      priceIdr: p.priceIdr,
      durationDays: PACKAGE_DURATION_DAYS,
      attemptLimit: p.attemptLimit,
      featuresJson: [
        `${p.attemptLimit} percobaan`,
        'Skor otomatis',
        ...(p.certificateIncluded ? ['Sertifikat digital'] : []),
      ],
      isActive: p.isActive,
      sort: index,
      createdAt: p.createdAt,
    }))
    await insertChunks(tx, s.packages, packageRows)

    /* orders, payments, entitlements */
    await insertChunks(tx, s.orders, orderRows)
    await insertChunks(tx, s.payments, paymentRows)
    await insertChunks(tx, s.entitlements, entitlementRows)

    /* attempts */
    const attemptRows: any[] = []
    const attemptGroupRows: any[] = []
    const attemptItemRows: any[] = []
    const answerRows: any[] = []
    const violationRows: any[] = []
    const eventRows: any[] = []
    const certificateRows: any[] = []
    // peta /verify/<ExamResult.id> lama -> sertifikat/attempt baru
    const legacyLinkRows: any[] = []

    // nomor sertifikat berurutan per tahun, melanjutkan yang sudah ada di target
    const existingCerts = await tx
      .select({ serial: s.certificates.serial, issuedAt: s.certificates.issuedAt })
      .from(s.certificates)
    const certSeqByYear = new Map<number, number>()
    for (const cert of existingCerts) {
      const year = asDate(cert.issuedAt).getFullYear()
      certSeqByYear.set(year, Math.max(certSeqByYear.get(year) ?? 0, Number(String(cert.serial).split('-').pop()) || 0))
    }

    for (const session of sessionsWithData) {
      const result = resultBySession.get(session.id)
      if (!result) {
        warnings.push(`Sesi ${session.id} tanpa ExamResult — dilewati`)
        continue
      }
      const st = studentById.get(session.studentId)!
      const userId = studentUserMap.get(st.id)!
      const productOldId = result.productId
      const product = productPlanById.get(productOldId)!
      const exam = examByTenant.get(product.tenantId)!
      const user = userRows.find((u) => u.id === userId)!
      const createdAt = asDate(session.createdAt)
      const startedAt = session.startedAt ? asDate(session.startedAt) : createdAt
      const submittedAt = session.completedAt ? asDate(session.completedAt) : startedAt
      const lastSeenAt = session.lastActivity ? asDate(session.lastActivity) : submittedAt
      const completed = session.status === 'COMPLETED'
      const attemptId = String(session.id)
      const attemptSuffix = attemptId.slice(-10)
      let issuedVerifyCode: string | null = null

      const sessionAnswers = answersBySession.get(session.id) ?? []
      const answerByQuestion = new Map(sessionAnswers.map((a) => [a.questionId, a]))

      // hitung benar per bagian dari jawaban lama (sudah diverifikasi sama dengan ExamResult)
      let listeningCorrect = 0
      let completionCorrect = 0
      let writtenCorrect = 0
      let readingCorrect = 0
      for (const q of sortedQuestions) {
        const plan = questionPlanById.get(q.id)!
        const ans = answerByQuestion.get(q.id)
        const selected = ans ? String(ans.selectedKey ?? '').trim().toUpperCase() : ''
        const ok = selected !== '' && selected === plan.correct
        if (!ok) continue
        if (plan.partKey === 'listening') listeningCorrect += 1
        else if (plan.partKey === 'completion') completionCorrect += 1
        else if (plan.partKey === 'written') writtenCorrect += 1
        else readingCorrect += 1
      }
      if (
        listeningCorrect !== result.listeningCorrect ||
        completionCorrect + writtenCorrect !== result.structureCorrect ||
        readingCorrect !== result.readingCorrect
      ) {
        warnings.push(
          `Sesi ${session.id}: hitungan benar dari jawaban (${listeningCorrect}/${completionCorrect + writtenCorrect}/${readingCorrect}) berbeda dari ExamResult (${result.listeningCorrect}/${result.structureCorrect}/${result.readingCorrect}) — memakai ExamResult`,
        )
      }

      // pelanggaran dari log aktivitas lama
      const sessionLogs = logsBySession.get(session.id) ?? []
      let majors = 0
      for (const log of sessionLogs) {
        const type = log.activityType === 'FULLSCREEN_EXIT'
          ? 'fullscreen_exit'
          : log.activityType === 'TAB_SWITCH'
            ? 'tab_blur'
            : null
        if (!type) continue
        majors += 1
        violationRows.push({
          id: newId('vio'),
          attemptId,
          type,
          severity: 'major',
          metaJson: log.details ?? null,
          ip: null,
          userAgent: null,
          at: asDate(log.createdAt),
        })
        eventRows.push({
          id: newId('aev'),
          attemptId,
          type: `violation:${type}`,
          payloadJson: { severity: 'major', meta: log.details ?? null, legacy: true },
          at: asDate(log.createdAt),
        })
      }
      const integrity = Math.max(0, 100 - majors * 8)
      const flagged = majors >= 5

      attemptRows.push({
        id: attemptId,
        tenantId: product.tenantId,
        userId,
        examId: exam.id,
        templateVersionId: templateId,
        entitlementId: entitlementByStudentProduct.get(`${session.studentId}:${productOldId}`) ?? null,
        status: completed ? 'graded' : 'expired',
        attemptToken: newCode(),
        randomSeed: sha256(attemptId),
        algorithmVersion: 1,
        blueprintJson: blueprint,
        sectionStatesJson: null,
        startedAt,
        deadlineAt: new Date(startedAt.getTime() + EXAM_DURATION_MIN * 60000),
        submittedAt,
        lastSeenAt,
        rawJson: {
          [partCodeByKey.listening]: listeningCorrect,
          [partCodeByKey.completion]: completionCorrect,
          [partCodeByKey.written]: writtenCorrect,
          [partCodeByKey.reading]: readingCorrect,
        },
        scaledJson: {
          sections: [
            { skill: 'listening', raw: result.listeningCorrect, maxRaw: 50, score: result.listeningScore, label: String(result.listeningScore) },
            { skill: 'structure', raw: result.structureCorrect, maxRaw: 40, score: result.structureScore, label: String(result.structureScore) },
            { skill: 'reading', raw: result.readingCorrect, maxRaw: 50, score: result.readingScore, label: String(result.readingScore) },
          ],
          parts: [
            { partId: partIdByKey.listening, code: partCodeByKey.listening, name: FAMILY_NAME[FAMILY.listening], correct: listeningCorrect, total: 50 },
            { partId: partIdByKey.completion, code: partCodeByKey.completion, name: FAMILY_NAME[FAMILY.completion], correct: completionCorrect, total: 15 },
            { partId: partIdByKey.written, code: partCodeByKey.written, name: FAMILY_NAME[FAMILY.written], correct: writtenCorrect, total: 25 },
            { partId: partIdByKey.reading, code: partCodeByKey.reading, name: FAMILY_NAME[FAMILY.reading], correct: readingCorrect, total: 50 },
          ],
          level: levelFor('toefl_itp', result.totalScore, null),
        },
        band: null,
        totalScore: result.totalScore,
        integrityScore: integrity,
        flagged,
        flagReasons: flagged ? ['violation_threshold'] : [],
        ip: null,
        userAgent: null,
        deviceFingerprint: null,
        gradedBy: null,
        gradedAt: completed ? submittedAt : null,
        createdAt,
      })

      eventRows.push({
        id: newId('aev'),
        attemptId,
        type: 'started',
        payloadJson: { legacy: true },
        at: startedAt,
      })
      eventRows.push({
        id: newId('aev'),
        attemptId,
        type: completed ? 'submitted' : 'expired',
        payloadJson: { legacy: true },
        at: submittedAt,
      })

      // grup reading (5 passage) untuk attempt ini
      const attemptGroupIdByPassage = new Map<string, string>()
      passages.forEach(({ passage }, index) => {
        const agId = `ag_${attemptSuffix}_${index}`
        attemptGroupIdByPassage.set(passage.id, agId)
        attemptGroupRows.push({
          id: agId,
          attemptId,
          templatePartId: partIdByKey.reading,
          groupId: passage.id,
          position: index,
          title: inlineText(String(passage.title ?? `Passage ${index + 1}`)),
          body: passageBodyById.get(passage.id) ?? '',
          audioUrl: null,
          imageUrl: null,
        })
      })

      let position = 0
      const groupPosCounter = new Map<string, number>()
      for (const q of sortedQuestions) {
        const plan = questionPlanById.get(q.id)!
        const itemId = `ai_${attemptSuffix}_${position}`
        const isReading = plan.partKey === 'reading'
        const agId = isReading && q.passageId ? attemptGroupIdByPassage.get(q.passageId) ?? null : null
        let groupPosition = 0
        if (agId) {
          groupPosition = groupPosCounter.get(agId) ?? 0
          groupPosCounter.set(agId, groupPosition + 1)
        }
        const optionKeys = (optionsByQuestion.get(q.id) ?? [])
          .map((o) => String(o.optionKey))
          .sort()
        attemptItemRows.push({
          id: itemId,
          attemptId,
          templatePartId: partIdByKey[plan.partKey],
          groupId: agId,
          questionId: q.id,
          position,
          groupPosition,
          optionOrderJson: optionKeys,
          pointsSnapshot: 1,
        })

        const ans = answerByQuestion.get(q.id)
        const selected = ans ? String(ans.selectedKey ?? '').trim().toUpperCase() : ''
        const hasAnswer = selected !== ''
        const isCorrect = hasAnswer && selected === plan.correct
        answerRows.push({
          id: newId('ans'),
          attemptId,
          attemptItemId: itemId,
          questionId: q.id,
          responseJson: hasAnswer ? { selected: [selected] } : { selected: [] },
          isCorrect,
          scoreRaw: isCorrect ? 10 : 0,
          maxPoints: 10,
          gradedBy: null,
          gradedAt: submittedAt,
          rubricJson: null,
          flagged: Boolean(ans?.isFlagged),
          rev: 1,
          updatedAt: ans?.updatedAt ? asDate(ans.updatedAt) : submittedAt,
        })
        position += 1
      }

      // sertifikat untuk attempt yang selesai & produk mengizinkan
      if (completed && product.certificateIncluded && result.totalScore != null) {
        const issuedAt = submittedAt
        const year = issuedAt.getFullYear()
        const seq = (certSeqByYear.get(year) ?? 0) + 1
        certSeqByYear.set(year, seq)
        const serial = `TLK-${year}-${String(seq).padStart(6, '0')}`
        const verifyCode = newCode()
        issuedVerifyCode = verifyCode
        const scoreLabel = String(result.totalScore)
        const payload = signPayload({
          serial,
          holderName: user.name,
          examTitle: exam.title,
          scoreLabel,
          issuedAt: issuedAt.toISOString(),
        })
        certificateRows.push({
          id: newId('crt'),
          attemptId,
          tenantId: product.tenantId,
          serial,
          verifyCode,
          holderName: user.name,
          examTitle: exam.title,
          examType: 'toefl_itp',
          scoreLabel,
          issuedAt,
          payloadHash: payload.payloadHash,
          signature: payload.signature,
          status: 'valid',
          revokedAt: null,
          revokedReason: null,
        })
      }

      // tautan verifikasi lama (/verify/<ExamResult.id>) tetap bisa dibuka setelah cutover
      legacyLinkRows.push({
        oldResultId: String(result.id),
        tenantId: product.tenantId,
        attemptId,
        verifyCode: issuedVerifyCode,
        holderName: user.name,
        examTitle: exam.title,
        totalScore: result.totalScore != null ? Number(result.totalScore) : null,
        takenAt: submittedAt,
      })
    }

    await insertChunks(tx, s.attempts, attemptRows)
    await insertChunks(tx, s.attemptGroups, attemptGroupRows)
    await insertChunks(tx, s.attemptItems, attemptItemRows, 300)
    await insertChunks(tx, s.answers, answerRows, 300)
    await insertChunks(tx, s.attemptViolations, violationRows)
    await insertChunks(tx, s.attemptEvents, eventRows)
    await insertChunks(tx, s.certificates, certificateRows)
    await insertChunks(tx, s.legacyVerifyLinks, legacyLinkRows)

    summary = {
      tenants: tenants.map((t) => `${t.slug} (${t.tier}${t.status === 'expired' ? ', expired' : ''})`),
      users: userRows.length,
      tenantMembers: memberRows.length,
      families: Object.values(FAMILY).length,
      questionGroups: groupRows.length,
      questions: questionRows.length,
      template: TEMPLATE_NAME,
      exams: examRows.length,
      packages: packageRows.length,
      orders: orderRows.length,
      payments: paymentRows.length,
      entitlements: entitlementRows.length,
      attempts: attemptRows.length,
      attemptItems: attemptItemRows.length,
      answers: answerRows.length,
      violations: violationRows.length,
      certificates: certificateRows.length,
      legacyVerifyLinks: legacyLinkRows.length,
    }

    await tx.insert(s.auditLog).values({
      id: newId('aud'),
      tenantId: null,
      actorId: null,
      action: 'legacy.migrate',
      entity: 'platform',
      entityId: null,
      beforeJson: null,
      afterJson: summary,
      ip: null,
      createdAt: new Date(),
    })

    if (dryRun) throw new DryRunRollback('dry-run')
  })
  console.log('✓ migrasi selesai')
  console.log(JSON.stringify(summary, null, 2))
} catch (err) {
  if (err instanceof DryRunRollback) {
    console.log('✓ dry-run: semua validasi lolos, transaksi dibatalkan (tidak ada yang ditulis)')
    console.log(JSON.stringify(summary, null, 2))
  } else {
    console.error('✗ migrasi gagal (transaksi di-rollback):', err)
    process.exitCode = 1
  }
} finally {
  if (warnings.length) {
    console.log(`\nCatatan (${warnings.length}):`)
    for (const w of warnings) console.log(`  - ${w}`)
  }
  await src.end().catch(() => {})
  await targetSql.end().catch(() => {})
}
