import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type {
  AttemptStatus,
  BrandConfig,
  ExamSettings,
  ExamType,
  Option,
  OrderStatus,
  PayoutStatus,
  QuestionExtra,
  QuestionType,
  SectionKind,
  SiteDocument,
  TenantRole,
  ViolationSeverity,
} from '../../shared/types'

const ts = (name: string) => timestamp(name, { withTimezone: true })
const created = ts('created_at').notNull().defaultNow()

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    locale: text('locale').notNull().default('id'),
    isSuperadmin: boolean('is_superadmin').notNull().default(false),
    status: text('status').notNull().default('active'),
    avatarUrl: text('avatar_url'),
    lastLoginAt: ts('last_login_at'),
    /** Rahasia TOTP (base32). Aktif hanya bila `twoFactorEnabled` true. */
    twoFactorSecret: text('two_factor_secret'),
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    /** Hash SHA256 kode pemulihan 2FA sekali pakai (plaintext hanya ditampilkan sekali). */
    twoFactorRecoveryCodes: jsonb('two_factor_recovery_codes').$type<string[]>(),
    createdAt: created,
  },
  (t) => ({
    emailIdx: uniqueIndex('users_email_idx').on(t.email),
  }),
)

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: created,
  },
  (t) => ({
    tokenIdx: uniqueIndex('sessions_token_idx').on(t.tokenHash),
    userIdx: index('sessions_user_idx').on(t.userId),
  }),
)

export const passwordResets = pgTable('password_resets', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: created,
})

export const tenants = pgTable(
  'tenants',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    ownerUserId: text('owner_user_id').notNull(),
    status: text('status').notNull().default('active'),
    commissionBps: integer('commission_bps').notNull().default(500),
    balanceIdr: integer('balance_idr').notNull().default(0),
    logoUrl: text('logo_url'),
    description: text('description'),
    defaultLocale: text('default_locale').notNull().default('id'),
    brandJson: jsonb('brand_json').$type<BrandConfig>(),
    contactJson: jsonb('contact_json').$type<Record<string, string>>(),
    /** Domain kustom tenant (mis. ujian.lpkcerdas.id), huruf kecil tanpa protokol. */
    customDomain: text('custom_domain'),
    /** Token verifikasi TXT `_toeflynk-verify.<domain>` = `toeflynk-verify=<token>`. */
    customDomainToken: text('custom_domain_token'),
    customDomainVerifiedAt: ts('custom_domain_verified_at'),
    customDomainCheckedAt: ts('custom_domain_checked_at'),
    /** ID custom hostname di Cloudflare for SaaS (bila integrasi aktif). */
    customDomainCfId: text('custom_domain_cf_id'),
    createdAt: created,
  },
  (t) => ({
    slugIdx: uniqueIndex('tenants_slug_idx').on(t.slug),
    customDomainIdx: uniqueIndex('tenants_custom_domain_idx').on(t.customDomain),
  }),
)

export const tenantMembers = pgTable(
  'tenant_members',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id').notNull(),
    role: text('role').$type<TenantRole>().notNull().default('student'),
    createdAt: created,
  },
  (t) => ({
    uniq: uniqueIndex('tenant_members_uniq').on(t.tenantId, t.userId),
    userIdx: index('tenant_members_user_idx').on(t.userId),
  }),
)

/* ------------------------------------------------------------------ */
/* Bank soal & blueprint ujian (milik platform, tanpa tenant_id)       */
/* ------------------------------------------------------------------ */

export const partFamilies = pgTable(
  'part_families',
  {
    id: text('id').primaryKey(),
    examType: text('exam_type').$type<ExamType>().notNull(),
    skill: text('skill').$type<SectionKind>().notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    createdAt: created,
  },
  (t) => ({
    codeIdx: uniqueIndex('part_families_code_idx').on(t.code),
    examIdx: index('part_families_exam_idx').on(t.examType, t.skill),
  }),
)

export const examTemplates = pgTable(
  'exam_templates',
  {
    id: text('id').primaryKey(),
    examType: text('exam_type').$type<ExamType>().notNull(),
    name: text('name').notNull(),
    version: integer('version').notNull().default(1),
    status: text('status').notNull().default('draft'),
    scoringProfileId: text('scoring_profile_id'),
    settingsJson: jsonb('settings_json').$type<{
      shuffleQuestions?: boolean
      shuffleOptions?: boolean
      allowBack?: boolean
      maxViolations?: number
      showResult?: boolean
      webcamCheck?: boolean
      excludeLastAttempts?: number
    }>(),
    publishedAt: ts('published_at'),
    createdAt: created,
  },
  (t) => ({
    versionIdx: uniqueIndex('exam_templates_version_idx').on(t.examType, t.version),
    statusIdx: index('exam_templates_status_idx').on(t.examType, t.status),
  }),
)

export const templateSections = pgTable(
  'template_sections',
  {
    id: text('id').primaryKey(),
    templateId: text('template_id').notNull(),
    skill: text('skill').$type<SectionKind>().notNull(),
    position: integer('position').notNull().default(0),
    durationMin: integer('duration_min').notNull().default(25),
    instructions: text('instructions'),
  },
  (t) => ({
    templateIdx: index('template_sections_idx').on(t.templateId, t.position),
  }),
)

export const templateParts = pgTable(
  'template_parts',
  {
    id: text('id').primaryKey(),
    sectionId: text('section_id').notNull(),
    familyId: text('family_id').notNull(),
    position: integer('position').notNull().default(0),
    instructions: text('instructions'),
    questionCount: integer('question_count').notNull().default(0),
    groupMode: text('group_mode').notNull().default('single'),
    groupCount: integer('group_count').notNull().default(0),
    questionsPerGroup: integer('questions_per_group').notNull().default(0),
    audioMode: text('audio_mode').notNull().default('per_question'),
    difficultyMixJson: jsonb('difficulty_mix_json').$type<{
      easy?: number
      medium?: number
      hard?: number
    }>(),
    poolMin: integer('pool_min').notNull().default(0),
    onShortfall: text('on_shortfall').notNull().default('fail'),
  },
  (t) => ({
    sectionIdx: index('template_parts_section_idx').on(t.sectionId, t.position),
    familyIdx: index('template_parts_family_idx').on(t.familyId),
  }),
)

export const questionGroups = pgTable(
  'question_groups',
  {
    id: text('id').primaryKey(),
    familyId: text('family_id').notNull(),
    title: text('title'),
    body: text('body'),
    audioUrl: text('audio_url'),
    imageUrl: text('image_url'),
    position: integer('position').notNull().default(0),
    createdAt: created,
  },
  (t) => ({
    familyIdx: index('question_groups_family_idx').on(t.familyId, t.position),
  }),
)

export const questionBank = pgTable(
  'question_bank',
  {
    id: text('id').primaryKey(),
    familyId: text('family_id').notNull(),
    groupId: text('group_id'),
    type: text('type').$type<QuestionType>().notNull().default('mc'),
    stem: text('stem').notNull(),
    optionsJson: jsonb('options_json').$type<Option[]>().notNull().default([]),
    correctJson: jsonb('correct_json').$type<string[]>().notNull().default([]),
    /** Data khusus tipe soal (mis. kolom kanan matching). */
    extraJson: jsonb('extra_json').$type<QuestionExtra>(),
    audioUrl: text('audio_url'),
    imageUrl: text('image_url'),
    difficulty: text('difficulty').notNull().default('medium'),
    explanation: text('explanation'),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('active'),
    supersededBy: text('superseded_by'),
    createdAt: created,
  },
  (t) => ({
    familyIdx: index('question_bank_family_idx').on(t.familyId, t.status),
    groupIdx: index('question_bank_group_idx').on(t.groupId),
  }),
)

/* ------------------------------------------------------------------ */
/* Penawaran reseller                                                  */
/* ------------------------------------------------------------------ */

export const exams = pgTable(
  'exams',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    templateVersionId: text('template_version_id').notNull(),
    examType: text('exam_type').$type<ExamType>().notNull(),
    title: text('title').notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    /** Jendela waktu ujian (null = kapan saja). */
    scheduleStart: ts('schedule_start'),
    scheduleEnd: ts('schedule_end'),
    /** Token ujian opsional; dibandingkan tanpa membedakan huruf besar/kecil. */
    accessToken: text('access_token'),
    /** Kebijakan anti-cheat khusus ujian ini (menimpa default template). */
    settingsJson: jsonb('settings_json').$type<ExamSettings>(),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('exams_tenant_idx').on(t.tenantId, t.isActive),
    templateIdx: index('exams_template_idx').on(t.templateVersionId),
  }),
)

export const packages = pgTable(
  'packages',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    examId: text('exam_id').notNull(),
    name: text('name').notNull(),
    examType: text('exam_type').$type<ExamType>().notNull(),
    description: text('description'),
    priceIdr: integer('price_idr').notNull().default(0),
    durationDays: integer('duration_days').notNull().default(30),
    attemptLimit: integer('attempt_limit').notNull().default(1),
    featuresJson: jsonb('features_json').$type<string[]>().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
    sort: integer('sort').notNull().default(0),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('packages_tenant_idx').on(t.tenantId, t.isActive),
    examIdx: index('packages_exam_idx').on(t.examId),
  }),
)

export const entitlements = pgTable(
  'entitlements',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id').notNull(),
    packageId: text('package_id').notNull(),
    examId: text('exam_id').notNull(),
    orderId: text('order_id'),
    examType: text('exam_type').$type<ExamType>().notNull(),
    attemptsTotal: integer('attempts_total').notNull().default(1),
    attemptsUsed: integer('attempts_used').notNull().default(0),
    startsAt: ts('starts_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: created,
  },
  (t) => ({
    userIdx: index('entitlements_user_idx').on(t.userId, t.status),
    tenantIdx: index('entitlements_tenant_idx').on(t.tenantId, t.status),
  }),
)

/* ------------------------------------------------------------------ */
/* Attempt & jawaban                                                   */
/* ------------------------------------------------------------------ */

export const attempts = pgTable(
  'attempts',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id').notNull(),
    examId: text('exam_id').notNull(),
    templateVersionId: text('template_version_id').notNull(),
    entitlementId: text('entitlement_id'),
    status: text('status').$type<AttemptStatus>().notNull().default('in_progress'),
    attemptToken: text('attempt_token').notNull(),
    randomSeed: text('random_seed').notNull(),
    algorithmVersion: integer('algorithm_version').notNull().default(1),
    blueprintJson: jsonb('blueprint_json').$type<any>(),
    sectionStatesJson: jsonb('section_states_json').$type<Record<string, any>>(),
    startedAt: ts('started_at').notNull().defaultNow(),
    deadlineAt: ts('deadline_at').notNull(),
    /** Terisi saat pengawas menjeda ujian; jam berhenti sampai dilanjutkan. */
    pausedAt: ts('paused_at'),
    submittedAt: ts('submitted_at'),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    rawJson: jsonb('raw_json').$type<Record<string, number>>(),
    scaledJson: jsonb('scaled_json').$type<Record<string, any>>(),
    band: integer('band'),
    totalScore: integer('total_score'),
    integrityScore: integer('integrity_score').notNull().default(100),
    flagged: boolean('flagged').notNull().default(false),
    flagReasons: jsonb('flag_reasons').$type<string[]>().notNull().default([]),
    ip: text('ip'),
    userAgent: text('user_agent'),
    deviceFingerprint: text('device_fingerprint'),
    gradedBy: text('graded_by'),
    gradedAt: ts('graded_at'),
    createdAt: created,
  },
  (t) => ({
    userIdx: index('attempts_user_idx').on(t.userId, t.status),
    examIdx: index('attempts_exam_idx').on(t.examId, t.status),
    tenantIdx: index('attempts_tenant_idx').on(t.tenantId, t.status),
  }),
)

export const attemptGroups = pgTable(
  'attempt_groups',
  {
    id: text('id').primaryKey(),
    attemptId: text('attempt_id').notNull(),
    templatePartId: text('template_part_id').notNull(),
    groupId: text('group_id'),
    position: integer('position').notNull().default(0),
    title: text('title'),
    body: text('body'),
    audioUrl: text('audio_url'),
    imageUrl: text('image_url'),
  },
  (t) => ({
    attemptIdx: index('attempt_groups_idx').on(t.attemptId, t.position),
  }),
)

export const attemptItems = pgTable(
  'attempt_items',
  {
    id: text('id').primaryKey(),
    attemptId: text('attempt_id').notNull(),
    templatePartId: text('template_part_id').notNull(),
    groupId: text('group_id'),
    questionId: text('question_id').notNull(),
    position: integer('position').notNull().default(0),
    groupPosition: integer('group_position').notNull().default(0),
    optionOrderJson: jsonb('option_order_json').$type<string[]>().notNull().default([]),
    pointsSnapshot: integer('points_snapshot').notNull().default(1),
  },
  (t) => ({
    attemptIdx: index('attempt_items_idx').on(t.attemptId, t.position),
    uniq: uniqueIndex('attempt_items_uniq').on(t.attemptId, t.questionId),
  }),
)

export const answers = pgTable(
  'answers',
  {
    id: text('id').primaryKey(),
    attemptId: text('attempt_id').notNull(),
    attemptItemId: text('attempt_item_id').notNull(),
    questionId: text('question_id').notNull(),
    responseJson: jsonb('response_json').$type<any>(),
    isCorrect: boolean('is_correct'),
    scoreRaw: integer('score_raw'),
    maxPoints: integer('max_points'),
    gradedBy: text('graded_by'),
    gradedAt: ts('graded_at'),
    rubricJson: jsonb('rubric_json').$type<Record<string, number>>(),
    flagged: boolean('flagged').notNull().default(false),
    rev: integer('rev').notNull().default(1),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex('answers_item_uniq').on(t.attemptItemId),
    attemptIdx: index('answers_attempt_idx').on(t.attemptId),
  }),
)

export const attemptViolations = pgTable(
  'attempt_violations',
  {
    id: text('id').primaryKey(),
    attemptId: text('attempt_id').notNull(),
    type: text('type').notNull(),
    severity: text('severity').$type<ViolationSeverity>().notNull().default('minor'),
    metaJson: jsonb('meta_json').$type<Record<string, any>>(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    at: ts('at').notNull().defaultNow(),
  },
  (t) => ({
    attemptIdx: index('violations_attempt_idx').on(t.attemptId, t.at),
  }),
)

export const attemptEvents = pgTable(
  'attempt_events',
  {
    id: text('id').primaryKey(),
    attemptId: text('attempt_id').notNull(),
    type: text('type').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, any>>(),
    at: ts('at').notNull().defaultNow(),
  },
  (t) => ({
    attemptIdx: index('attempt_events_attempt_idx').on(t.attemptId, t.at),
  }),
)

/* ------------------------------------------------------------------ */
/* Langganan platform                                                  */
/* ------------------------------------------------------------------ */

export const subscriptionPlans = pgTable('subscription_plans', {
  id: text('id').primaryKey(),
  tier: text('tier').$type<'free' | 'starter' | 'pro' | 'business'>().notNull(),
  name: text('name').notNull(),
  priceIdr: integer('price_idr').notNull().default(0),
  periodDays: integer('period_days').notNull().default(30),
  featuresJson: jsonb('features_json').$type<string[]>().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
}, (t) => ({
  tierIdx: uniqueIndex('subscription_plans_tier_idx').on(t.tier),
}))

export const tenantSubscriptions = pgTable('tenant_subscriptions', {
  tenantId: text('tenant_id').primaryKey(),
  tier: text('tier').$type<'free' | 'starter' | 'pro' | 'business'>().notNull().default('free'),
  status: text('status').$type<'active' | 'expired' | 'canceled'>().notNull().default('active'),
  startedAt: ts('started_at').notNull().defaultNow(),
  expiresAt: ts('expires_at'),
})

/** Transaksi langganan tenant — dipisah dari orders paket ujian. */
export const subscriptionOrders = pgTable(
  'subscription_orders',
  {
    id: text('id').primaryKey(),
    invoiceNo: text('invoice_no').notNull(),
    tenantId: text('tenant_id').notNull(),
    requestedBy: text('requested_by').notNull(),
    planId: text('plan_id').notNull(),
    tier: text('tier').$type<'free' | 'starter' | 'pro' | 'business'>().notNull(),
    amountIdr: integer('amount_idr').notNull(),
    periodDays: integer('period_days').notNull(),
    status: text('status').$type<'pending' | 'paid' | 'failed' | 'expired'>().notNull().default('pending'),
    provider: text('provider').notNull().default('mock'),
    providerRef: text('provider_ref'),
    instructions: jsonb('instructions').$type<Record<string, any>>(),
    paidAt: ts('paid_at'),
    expiresAt: ts('expires_at').notNull(),
    createdAt: created,
  },
  (t) => ({
    invoiceIdx: uniqueIndex('subscription_orders_invoice_idx').on(t.invoiceNo),
    tenantIdx: index('subscription_orders_tenant_idx').on(t.tenantId, t.status),
  }),
)

/* ------------------------------------------------------------------ */
/* Komersial                                                           */
/* ------------------------------------------------------------------ */

export const orders = pgTable(
  'orders',
  {
    id: text('id').primaryKey(),
    invoiceNo: text('invoice_no').notNull(),
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id').notNull(),
    packageId: text('package_id').notNull(),
    amountIdr: integer('amount_idr').notNull(),
    /** Potongan kode promo. Komisi dihitung dari amountIdr - discountIdr. */
    discountIdr: integer('discount_idr').notNull().default(0),
    promoCode: text('promo_code'),
    affiliateId: text('affiliate_id'),
    commissionBps: integer('commission_bps').notNull().default(500),
    commissionIdr: integer('commission_idr').notNull().default(0),
    resellerNetIdr: integer('reseller_net_idr').notNull().default(0),
    status: text('status').$type<OrderStatus>().notNull().default('pending'),
    provider: text('provider').notNull().default('mock'),
    providerRef: text('provider_ref'),
    redirectUrl: text('redirect_url'),
    /** Instruksi Core API (VA/QRIS/e-wallet) supaya bisa dilanjutkan setelah modal ditutup. */
    instructions: jsonb('instructions').$type<Record<string, any>>(),
    paidAt: ts('paid_at'),
    expiresAt: ts('expires_at').notNull(),
    /** Kapan email pengingat pembayaran terakhir dikirim (null = belum). */
    reminderSentAt: ts('reminder_sent_at'),
    /** Diisi saat refund/chargeback diterima dari provider (status jadi refunded). */
    reversedAt: ts('reversed_at'),
    createdAt: created,
  },
  (t) => ({
    invoiceIdx: uniqueIndex('orders_invoice_idx').on(t.invoiceNo),
    tenantIdx: index('orders_tenant_idx').on(t.tenantId, t.status),
    userIdx: index('orders_user_idx').on(t.userId, t.status),
    providerIdx: index('orders_provider_idx').on(t.provider, t.providerRef),
  }),
)

/** Permintaan refund yang diajukan peserta; diproses oleh staf tenant. */
export const refundRequests = pgTable(
  'refund_requests',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    orderId: text('order_id').notNull(),
    userId: text('user_id').notNull(),
    reason: text('reason').notNull(),
    status: text('status').$type<'pending' | 'approved' | 'rejected'>().notNull().default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: text('reviewed_by'),
    reviewedAt: ts('reviewed_at'),
    createdAt: created,
  },
  (t) => ({
    orderUniq: uniqueIndex('refund_requests_order_uniq').on(t.orderId),
    tenantIdx: index('refund_requests_tenant_idx').on(t.tenantId, t.status, t.createdAt),
    userIdx: index('refund_requests_user_idx').on(t.userId, t.createdAt),
  }),
)

/**
 * Kode promo milik tenant. `value` = basis poin untuk tipe percent
 * (1500 = 15%), atau rupiah untuk tipe fixed.
 */
export const promoCodes = pgTable(
  'promo_codes',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    code: text('code').notNull(),
    type: text('type').$type<'percent' | 'fixed'>().notNull().default('percent'),
    value: integer('value').notNull(),
    minPurchaseIdr: integer('min_purchase_idr').notNull().default(0),
    maxDiscountIdr: integer('max_discount_idr'),
    usageLimit: integer('usage_limit'),
    usageCount: integer('usage_count').notNull().default(0),
    startsAt: ts('starts_at'),
    expiresAt: ts('expires_at'),
    status: text('status').$type<'active' | 'disabled'>().notNull().default('active'),
    note: text('note'),
    createdAt: created,
  },
  (t) => ({
    codeIdx: uniqueIndex('promo_codes_code_idx').on(t.tenantId, t.code),
    tenantIdx: index('promo_codes_tenant_idx').on(t.tenantId, t.status),
  }),
)

export const promoRedemptions = pgTable(
  'promo_redemptions',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    promoId: text('promo_id').notNull(),
    orderId: text('order_id').notNull(),
    userId: text('user_id').notNull(),
    discountIdr: integer('discount_idr').notNull(),
    createdAt: created,
  },
  (t) => ({
    orderIdx: uniqueIndex('promo_redemptions_order_idx').on(t.orderId),
    promoIdx: index('promo_redemptions_promo_idx').on(t.promoId),
  }),
)

/**
 * Voucher akses milik tenant: kode yang ditukar siswa menjadi entitlement tanpa
 * lewat payment gateway (pembelian offline/sekolah). `durationDays` dan
 * `attemptLimit` boleh null — artinya ikut nilai paket.
 */
export const accessVouchers = pgTable(
  'access_vouchers',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    packageId: text('package_id').notNull(),
    code: text('code').notNull(),
    batchId: text('batch_id'),
    durationDays: integer('duration_days'),
    attemptLimit: integer('attempt_limit'),
    maxUses: integer('max_uses').notNull().default(1),
    usedCount: integer('used_count').notNull().default(0),
    expiresAt: ts('expires_at'),
    status: text('status').$type<'active' | 'disabled'>().notNull().default('active'),
    note: text('note'),
    createdBy: text('created_by'),
    createdAt: created,
  },
  (t) => ({
    codeIdx: uniqueIndex('access_vouchers_code_idx').on(t.tenantId, t.code),
    tenantIdx: index('access_vouchers_tenant_idx').on(t.tenantId, t.status),
    batchIdx: index('access_vouchers_batch_idx').on(t.tenantId, t.batchId),
  }),
)

export const voucherRedemptions = pgTable(
  'voucher_redemptions',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    voucherId: text('voucher_id').notNull(),
    userId: text('user_id').notNull(),
    entitlementId: text('entitlement_id').notNull(),
    createdAt: created,
  },
  (t) => ({
    uniq: uniqueIndex('voucher_redemptions_uniq').on(t.voucherId, t.userId),
    voucherIdx: index('voucher_redemptions_voucher_idx').on(t.voucherId),
  }),
)

/** Afiliasi/referral milik tenant — komisi diambil dari net reseller. */
export const affiliates = pgTable(
  'affiliates',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id'),
    email: text('email').notNull(),
    name: text('name'),
    code: text('code').notNull(),
    commissionBps: integer('commission_bps').notNull().default(1000),
    status: text('status').$type<'active' | 'disabled'>().notNull().default('active'),
    createdAt: created,
  },
  (t) => ({
    codeIdx: uniqueIndex('affiliates_code_idx').on(t.tenantId, t.code),
    tenantIdx: index('affiliates_tenant_idx').on(t.tenantId, t.status),
  }),
)

export const affiliateClicks = pgTable(
  'affiliate_clicks',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    affiliateId: text('affiliate_id').notNull(),
    path: text('path'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: created,
  },
  (t) => ({
    affiliateIdx: index('affiliate_clicks_affiliate_idx').on(t.affiliateId, t.createdAt),
  }),
)

export const affiliateConversions = pgTable(
  'affiliate_conversions',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    affiliateId: text('affiliate_id').notNull(),
    orderId: text('order_id').notNull(),
    commissionIdr: integer('commission_idr').notNull(),
    status: text('status').$type<'pending' | 'paid'>().notNull().default('paid'),
    createdAt: created,
  },
  (t) => ({
    orderIdx: uniqueIndex('affiliate_conversions_order_idx').on(t.orderId),
    affiliateIdx: index('affiliate_conversions_affiliate_idx').on(t.affiliateId),
  }),
)

/** Pencairan komisi afiliasi. Komisi sudah dipotong dari saldo tenant saat konversi. */
export const affiliatePayouts = pgTable(
  'affiliate_payouts',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    affiliateId: text('affiliate_id').notNull(),
    amountIdr: integer('amount_idr').notNull(),
    bank: text('bank').notNull(),
    accountNumber: text('account_number').notNull(),
    accountHolder: text('account_holder').notNull(),
    status: text('status').$type<'pending' | 'paid' | 'rejected'>().notNull().default('pending'),
    requestedBy: text('requested_by').notNull(),
    requestKey: text('request_key').notNull(),
    reviewedBy: text('reviewed_by'),
    reviewedAt: ts('reviewed_at'),
    proofUrl: text('proof_url'),
    note: text('note'),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('affiliate_payouts_tenant_idx').on(t.tenantId, t.status),
    affiliateIdx: index('affiliate_payouts_affiliate_idx').on(t.affiliateId, t.createdAt),
    requestIdx: uniqueIndex('affiliate_payouts_request_idx').on(t.tenantId, t.requestKey),
  }),
)

export const payments = pgTable(
  'payments',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id').notNull(),
    provider: text('provider').notNull(),
    providerTxnId: text('provider_txn_id'),
    method: text('method'),
    amountIdr: integer('amount_idr').notNull(),
    status: text('status').notNull(),
    rawJson: jsonb('raw_json').$type<Record<string, any>>(),
    createdAt: created,
  },
  (t) => ({
    orderIdx: index('payments_order_idx').on(t.orderId),
  }),
)

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: text('id').primaryKey(),
    provider: text('provider').notNull(),
    eventId: text('event_id').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, any>>(),
    /** Hasil pemrosesan: paid/pending/failed/reversed atau ignored:<alasan>. */
    result: text('result'),
    processedAt: ts('processed_at'),
    createdAt: created,
  },
  (t) => ({
    uniq: uniqueIndex('webhook_events_uniq').on(t.provider, t.eventId),
  }),
)

export const ledger = pgTable(
  'ledger',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    type: text('type').notNull(),
    orderId: text('order_id'),
    payoutId: text('payout_id'),
    amountIdr: integer('amount_idr').notNull(),
    balanceAfter: integer('balance_after').notNull(),
    memo: text('memo'),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('ledger_tenant_idx').on(t.tenantId, t.createdAt),
  }),
)

export const payouts = pgTable(
  'payouts',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    amountIdr: integer('amount_idr').notNull(),
    method: text('method').notNull().default('bank_transfer'),
    accountJson: jsonb('account_json').$type<{ bank: string; number: string; holder: string }>(),
    status: text('status').$type<PayoutStatus>().notNull().default('pending'),
    requestedBy: text('requested_by').notNull(),
    reviewedBy: text('reviewed_by'),
    proofUrl: text('proof_url'),
    note: text('note'),
    reviewedAt: ts('reviewed_at'),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('payouts_tenant_idx').on(t.tenantId, t.status),
  }),
)

/* ------------------------------------------------------------------ */
/* Website builder & sertifikat                                        */
/* ------------------------------------------------------------------ */

export const siteDocuments = pgTable(
  'site_documents',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    draftJson: jsonb('draft_json').$type<SiteDocument>(),
    publishedJson: jsonb('published_json').$type<SiteDocument>(),
    version: integer('version').notNull().default(1),
    publishedAt: ts('published_at'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    updatedBy: text('updated_by'),
  },
  (t) => ({
    tenantIdx: uniqueIndex('site_documents_tenant_idx').on(t.tenantId),
  }),
)

export const siteRevisions = pgTable(
  'site_revisions',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    json: jsonb('json').$type<SiteDocument>(),
    createdBy: text('created_by'),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('site_revisions_tenant_idx').on(t.tenantId, t.createdAt),
  }),
)

export const certificates = pgTable(
  'certificates',
  {
    id: text('id').primaryKey(),
    attemptId: text('attempt_id').notNull(),
    tenantId: text('tenant_id').notNull(),
    serial: text('serial').notNull(),
    verifyCode: text('verify_code').notNull(),
    holderName: text('holder_name').notNull(),
    examTitle: text('exam_title').notNull(),
    examType: text('exam_type').$type<ExamType>().notNull(),
    scoreLabel: text('score_label').notNull(),
    issuedAt: ts('issued_at').notNull().defaultNow(),
    payloadHash: text('payload_hash').notNull(),
    signature: text('signature').notNull(),
    status: text('status').notNull().default('valid'),
    revokedAt: ts('revoked_at'),
    revokedReason: text('revoked_reason'),
  },
  (t) => ({
    attemptIdx: uniqueIndex('certificates_attempt_idx').on(t.attemptId),
    serialIdx: uniqueIndex('certificates_serial_idx').on(t.serial),
    codeIdx: uniqueIndex('certificates_code_idx').on(t.verifyCode),
  }),
)

/**
 * Peta tautan verifikasi lama (Toeflynk Next.js: `/verify/<ExamResult.id>`) ke
 * hasil migrasi, supaya QR dan tautan yang sudah tercetak tetap hidup setelah cutover.
 * `verify_code` terisi bila hasil lama punya sertifikat di aplikasi baru.
 */
export const legacyVerifyLinks = pgTable('legacy_verify_links', {
  oldResultId: text('old_result_id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  attemptId: text('attempt_id'),
  verifyCode: text('verify_code'),
  holderName: text('holder_name').notNull(),
  examTitle: text('exam_title').notNull(),
  totalScore: integer('total_score'),
  takenAt: ts('taken_at'),
  createdAt: created,
})

/** Artikel blog. `tenantId` null = blog platform (toeflynk.com/blog), terisi = blog tenant. */
export const blogPosts = pgTable(
  'blog_posts',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id'),
    locale: text('locale').$type<'id' | 'en'>().notNull().default('id'),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    excerpt: text('excerpt').notNull().default(''),
    content: text('content').notNull(),
    coverImageUrl: text('cover_image_url'),
    category: text('category').notNull().default(''),
    categorySlug: text('category_slug').notNull().default(''),
    tagsJson: jsonb('tags_json').$type<string[]>().notNull().default([]),
    authorName: text('author_name').notNull().default(''),
    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),
    ogImageUrl: text('og_image_url'),
    canonicalUrl: text('canonical_url'),
    status: text('status').$type<'draft' | 'published'>().notNull().default('draft'),
    publishedAt: ts('published_at'),
    readingMinutes: integer('reading_minutes').notNull().default(1),
    createdBy: text('created_by'),
    updatedBy: text('updated_by'),
    createdAt: created,
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => ({
    slugIdx: uniqueIndex('blog_posts_scope_slug_idx').on(t.tenantId, t.locale, t.slug),
    listIdx: index('blog_posts_scope_status_idx').on(t.tenantId, t.status, t.publishedAt),
  }),
)

export const scoringProfiles = pgTable('scoring_profiles', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  examType: text('exam_type').$type<ExamType>().notNull(),
  name: text('name').notNull(),
  version: integer('version').notNull().default(1),
  isActive: boolean('is_active').notNull().default(true),
  configJson: jsonb('config_json').$type<Record<string, any>>(),
  createdAt: created,
})

export const scoreBands = pgTable(
  'score_bands',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id').notNull(),
    partKey: text('part_key').notNull(),
    level: text('level').notNull().default('section'),
    rawMin: integer('raw_min').notNull(),
    rawMax: integer('raw_max').notNull(),
    outMin: integer('out_min').notNull(),
    outMax: integer('out_max').notNull(),
    mode: text('mode').notNull().default('linear'),
    mapJson: jsonb('map_json').$type<Record<string, number>>(),
  },
  (t) => ({
    profileIdx: index('score_bands_profile_idx').on(t.profileId, t.partKey),
  }),
)

/* ------------------------------------------------------------------ */
/* Storage (Cloudflare R2) & operasional                               */
/* ------------------------------------------------------------------ */

export const uploads = pgTable(
  'uploads',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id'),
    provider: text('provider').notNull().default('r2'),
    bucket: text('bucket'),
    key: text('key').notNull(),
    url: text('url').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    uploadedBy: text('uploaded_by'),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('uploads_tenant_idx').on(t.tenantId, t.createdAt),
    keyIdx: uniqueIndex('uploads_key_idx').on(t.key),
  }),
)

export const auditLog = pgTable(
  'audit_log',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id'),
    actorId: text('actor_id'),
    action: text('action').notNull(),
    entity: text('entity'),
    entityId: text('entity_id'),
    beforeJson: jsonb('before_json').$type<Record<string, any>>(),
    afterJson: jsonb('after_json').$type<Record<string, any>>(),
    ip: text('ip'),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('audit_tenant_idx').on(t.tenantId, t.createdAt),
  }),
)

export const settings = pgTable(
  'settings',
  {
    id: text('id').primaryKey(),
    scope: text('scope').notNull().default('platform'),
    tenantId: text('tenant_id'),
    key: text('key').notNull(),
    valueJson: jsonb('value_json').$type<any>(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex('settings_scope_tenant_key_uniq').on(t.scope, t.tenantId, t.key),
  }),
)

/**
 * Outbox email. `queueMail` menyimpan pesan ke sini dulu sebelum mengirim,
 * supaya kegagalan Resend bisa dicoba ulang dan terlihat di panel superadmin.
 *
 * `payload` memang berisi isi email (termasuk tautan reset kata sandi), jadi
 * baris yang sudah `sent` sebaiknya dipurge berkala — lihat `purgeSentMails`.
 */
export const mailLog = pgTable(
  'mail_log',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id'),
    to: text('to').notNull(),
    subject: text('subject').notNull(),
    payload: jsonb('payload').$type<Record<string, any>>().notNull(),
    status: text('status').$type<'pending' | 'sent' | 'failed'>().notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
    sentAt: ts('sent_at'),
    createdAt: created,
  },
  (t) => ({
    retryIdx: index('mail_log_retry_idx').on(t.status, t.nextAttemptAt),
    tenantIdx: index('mail_log_tenant_idx').on(t.tenantId, t.createdAt),
  }),
)


/* ------------------------------------------------------------------ */
/* Integrasi & CRM                                                     */
/* ------------------------------------------------------------------ */

export const apiKeys = pgTable(
  'api_keys',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    name: text('name').notNull(),
    prefix: text('prefix').notNull(),
    keyHash: text('key_hash').notNull(),
    scopesJson: jsonb('scopes_json').$type<string[]>().notNull().default([]),
    lastUsedAt: ts('last_used_at'),
    revokedAt: ts('revoked_at'),
    createdAt: created,
  },
  (t) => ({
    hashIdx: uniqueIndex('api_keys_hash_idx').on(t.keyHash),
    tenantIdx: index('api_keys_tenant_idx').on(t.tenantId),
  }),
)

export const webhookEndpoints = pgTable(
  'webhook_endpoints',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    url: text('url').notNull(),
    secret: text('secret').notNull(),
    eventsJson: jsonb('events_json').$type<string[]>().notNull().default([]),
    status: text('status').$type<'active' | 'disabled'>().notNull().default('active'),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('webhook_endpoints_tenant_idx').on(t.tenantId, t.status),
  }),
)

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    endpointId: text('endpoint_id').notNull(),
    event: text('event').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, any>>().notNull(),
    success: boolean('success').notNull().default(false),
    responseStatus: integer('response_status'),
    attempts: integer('attempts').notNull().default(1),
    lastError: text('last_error'),
    deliveredAt: ts('delivered_at'),
    nextAttemptAt: ts('next_attempt_at'),
    createdAt: created,
  },
  (t) => ({
    retryIdx: index('webhook_deliveries_retry_idx').on(t.success, t.nextAttemptAt),
    endpointIdx: index('webhook_deliveries_endpoint_idx').on(t.endpointId, t.createdAt),
  }),
)

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id').notNull(),
    subject: text('subject').notNull(),
    category: text('category').notNull().default('umum'),
    status: text('status').$type<'open' | 'answered' | 'closed'>().notNull().default('open'),
    createdAt: created,
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => ({
    tenantIdx: index('support_tickets_tenant_idx').on(t.tenantId, t.status),
    userIdx: index('support_tickets_user_idx').on(t.userId),
  }),
)

export const supportMessages = pgTable(
  'support_messages',
  {
    id: text('id').primaryKey(),
    ticketId: text('ticket_id').notNull(),
    authorId: text('author_id').notNull(),
    authorRole: text('author_role').$type<'student' | 'staff' | 'superadmin'>().notNull(),
    body: text('body').notNull(),
    createdAt: created,
  },
  (t) => ({
    ticketIdx: index('support_messages_ticket_idx').on(t.ticketId, t.createdAt),
  }),
)

/**
 * Kelas/kelompok peserta milik tenant. Anggota kelas bisa dibatasi ujiannya
 * lewat `class_exams`, dan laporan/ekspor bisa difilter per kelas.
 */
export const classes = pgTable(
  'classes',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('classes_tenant_idx').on(t.tenantId, t.createdAt),
  }),
)

export const classMembers = pgTable(
  'class_members',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    classId: text('class_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: created,
  },
  (t) => ({
    uniq: uniqueIndex('class_members_uniq').on(t.classId, t.userId),
    classIdx: index('class_members_class_idx').on(t.classId),
    userIdx: index('class_members_user_idx').on(t.userId),
  }),
)

export const classExams = pgTable(
  'class_exams',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    classId: text('class_id').notNull(),
    examId: text('exam_id').notNull(),
    createdAt: created,
  },
  (t) => ({
    uniq: uniqueIndex('class_exams_uniq').on(t.classId, t.examId),
    examIdx: index('class_exams_exam_idx').on(t.tenantId, t.examId),
  }),
)

/** Jejak pengingat "ujian akan dibuka" agar tidak dikirim dua kali per peserta. */
export const examReminders = pgTable(
  'exam_reminders',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    examId: text('exam_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: created,
  },
  (t) => ({
    uniq: uniqueIndex('exam_reminders_uniq').on(t.examId, t.userId),
    examIdx: index('exam_reminders_exam_idx').on(t.examId),
  }),
)

/** Langganan Web Push perangkat pengguna (PWA). */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    tenantId: text('tenant_id'),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    userAgent: text('user_agent'),
    createdAt: created,
  },
  (t) => ({
    endpointIdx: uniqueIndex('push_subscriptions_endpoint_idx').on(t.endpoint),
    userIdx: index('push_subscriptions_user_idx').on(t.userId),
  }),
)

/**
 * Pengumuman tenant ke seluruh siswa. Disimpan sebagai riwayat; pengiriman
 * in-app memakai tabel `notifications`, email opsional lewat outbox `mail_log`.
 */
export const announcements = pgTable(
  'announcements',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    recipients: integer('recipients').notNull().default(0),
    emailsQueued: integer('emails_queued').notNull().default(0),
    createdBy: text('created_by'),
    createdAt: created,
  },
  (t) => ({
    tenantIdx: index('announcements_tenant_idx').on(t.tenantId, t.createdAt),
  }),
)

export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id').notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    href: text('href'),
    readAt: ts('read_at'),
    createdAt: created,
  },
  (t) => ({
    userIdx: index('notifications_user_idx').on(t.userId, t.readAt, t.createdAt),
  }),
)

/**
 * Data CRM internal tenant untuk peserta. Dipisah dari `users` karena
 * catatan/tag tidak boleh terlihat oleh tenant lain walaupun orangnya sama.
 */
export const studentProfiles = pgTable(
  'student_profiles',
  {
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id').notNull(),
    tags: text('tags').array().notNull().default([]),
    note: text('note'),
    source: text('source'),
    lastContactedAt: ts('last_contacted_at'),
    updatedBy: text('updated_by'),
    createdAt: created,
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex('student_profiles_uniq').on(t.tenantId, t.userId),
    tenantIdx: index('student_profiles_tenant_idx').on(t.tenantId, t.updatedAt),
  }),
)

/**
 * Pengaturan AI per tenant (BYOK). `provider = 'inherit'` berarti memakai
 * konfigurasi platform dari env (fallback). API key disimpan terenkripsi.
 */
export const tenantAiSettings = pgTable('tenant_ai_settings', {
  tenantId: text('tenant_id').primaryKey(),
  provider: text('provider')
    .$type<'inherit' | 'openai-compatible' | 'anthropic' | 'gemini' | 'ollama'>()
    .notNull()
    .default('inherit'),
  apiKeyEnc: text('api_key_enc'),
  model: text('model'),
  baseUrl: text('base_url'),
  monthlyLimit: integer('monthly_limit').notNull().default(0),
  /** Nilai esai otomatis dengan AI saat peserta mengumpulkan (opsional). */
  autoGrade: boolean('auto_grade').notNull().default(false),
  updatedBy: text('updated_by'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

export type User = typeof users.$inferSelect
export type Tenant = typeof tenants.$inferSelect
export type Exam = typeof exams.$inferSelect
export type Attempt = typeof attempts.$inferSelect
export type TemplatePart = typeof templateParts.$inferSelect
export type BankQuestion = typeof questionBank.$inferSelect
export type AttemptItem = typeof attemptItems.$inferSelect
