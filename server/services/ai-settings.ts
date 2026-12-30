/**
 * Pengaturan AI per tenant (BYOK) dengan env platform sebagai fallback.
 *
 * - `provider = 'inherit'` (default) → memakai konfigurasi env (`AI_PROVIDER` dkk).
 * - `provider = openai-compatible | anthropic | gemini` + API key → kunci sendiri.
 * - API key disimpan terenkripsi AES-256-GCM (kunci turunan SESSION_SECRET) dan
 *   tidak pernah dikembalikan ke klien; UI hanya menerima `hasKey` + 4 karakter akhir.
 * - `monthly_limit` (0 = tanpa batas) membatasi jumlah saran AI per bulan kalender
 *   berdasarkan event `attempt_events.type = 'ai_suggestion'`.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { and, eq, gte, sql } from 'drizzle-orm'
import { config } from '../config'
import { db } from '../db/client'
import { attemptEvents, attempts, tenantAiSettings } from '../db/schema'
import { recordAudit } from './audit'
import {
  gradeWithProvider,
  isAiConfigured,
  readAiConfig,
  type AiConfig,
  type AiProviderName,
  type EssayLanguage,
} from './ai-grader'

export const AI_PROVIDERS = ['openai-compatible', 'anthropic', 'gemini', 'ollama'] as const
export type AiSettingsProvider = 'inherit' | AiProviderName

export class AiSettingsError extends Error {
  status: 400

  constructor(message: string, status: 400 = 400) {
    super(message)
    this.name = 'AiSettingsError'
    this.status = status
  }
}

/* ------------------------------ enkripsi ------------------------------ */

function secretKey(secret = config.sessionSecret): Buffer {
  return createHash('sha256').update(`toeflynk:ai-key:${secret}`).digest()
}

export function encryptSecret(plain: string, secret?: string): string | null {
  const value = plain.trim()
  if (!value) return null
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secretKey(secret), iv)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`
}

export function decryptSecret(enc: string | null | undefined, secret?: string): string {
  if (!enc) return ''
  // Nilai lama / manual tanpa prefix dianggap plaintext.
  if (!enc.startsWith('v1:')) return enc
  try {
    const [, ivB64, tagB64, dataB64] = enc.split(':')
    if (!ivB64 || !tagB64 || !dataB64) return ''
    const decipher = createDecipheriv('aes-256-gcm', secretKey(secret), Buffer.from(ivB64, 'base64'))
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8')
  } catch {
    return ''
  }
}

export function maskKey(key: string): string {
  const trimmed = key.trim()
  if (!trimmed) return ''
  if (trimmed.length <= 4) return '…'
  return `…${trimmed.slice(-4)}`
}

/* --------------------------- resolusi konfigurasi --------------------------- */

export interface TenantConfigRow {
  provider: string
  apiKey: string
  model: string | null
  baseUrl: string | null
}

/** Konfigurasi BYOK tenant dari baris DB; null bila tidak lengkap / inherit. */
export function tenantConfigFromRow(row: TenantConfigRow | null): AiConfig | null {
  if (!row || row.provider === 'inherit') return null
  // Ollama lokal tidak membutuhkan API key; provider lain wajib.
  if (row.provider !== 'ollama' && !row.apiKey.trim()) return null
  const cfg = readAiConfig({
    AI_PROVIDER: row.provider,
    AI_API_KEY: row.apiKey,
    AI_MODEL: row.model ?? '',
    AI_BASE_URL: row.baseUrl ?? '',
  })
  return isAiConfigured(cfg) ? cfg : null
}

/** Pilih konfigurasi tenant bila ada, kalau tidak pakai env (fallback). */
export function resolveConfig(
  tenantConfig: AiConfig | null,
  env: Record<string, string | undefined> = process.env,
): { config: AiConfig; source: 'tenant' | 'env' | 'off' } {
  if (tenantConfig && isAiConfigured(tenantConfig)) return { config: tenantConfig, source: 'tenant' }
  const envConfig = readAiConfig(env)
  return isAiConfigured(envConfig) ? { config: envConfig, source: 'env' } : { config: envConfig, source: 'off' }
}

/* ------------------------------ validasi input ------------------------------ */

export interface TenantAiSettingsInput {
  provider: AiSettingsProvider
  apiKey?: string
  model?: string
  baseUrl?: string
  monthlyLimit?: number
  autoGrade?: boolean
}

export interface NormalizedAiSettings {
  provider: AiSettingsProvider
  /** Plaintext key baru, atau null saat inherit / ollama tanpa key. */
  apiKey: string | null
  model: string | null
  baseUrl: string | null
  monthlyLimit: number
  autoGrade: boolean
}

export function normalizeAiSettingsInput(input: TenantAiSettingsInput, existingKey = ''): NormalizedAiSettings {
  const provider = input.provider
  if (provider !== 'inherit' && !AI_PROVIDERS.includes(provider)) {
    throw new AiSettingsError('Provider AI tidak dikenal.', 400)
  }
  const monthlyLimit = Math.min(1_000_000, Math.max(0, Math.trunc(input.monthlyLimit ?? 0)))
  const autoGrade = Boolean(input.autoGrade)

  if (provider === 'inherit') {
    return { provider, apiKey: null, model: null, baseUrl: null, monthlyLimit, autoGrade }
  }

  const apiKey = (input.apiKey ?? '').trim() || existingKey.trim()
  if (provider !== 'ollama' && apiKey.length < 4) {
    throw new AiSettingsError('API key wajib diisi (minimal 4 karakter).', 400)
  }
  if (apiKey.length > 500) throw new AiSettingsError('API key terlalu panjang.', 400)

  const model = (input.model ?? '').trim() || null
  if (model && model.length > 120) throw new AiSettingsError('Nama model terlalu panjang (maksimal 120 karakter).', 400)

  let baseUrl = (input.baseUrl ?? '').trim().replace(/\/+$/, '') || null
  if (baseUrl) {
    if (baseUrl.length > 300) throw new AiSettingsError('Base URL terlalu panjang (maksimal 300 karakter).', 400)
    if (!/^https?:\/\//i.test(baseUrl)) throw new AiSettingsError('Base URL harus diawali http:// atau https://', 400)
  }

  return { provider, apiKey, model, baseUrl, monthlyLimit, autoGrade }
}

/* --------------------------------- DB akses --------------------------------- */

export async function getTenantAiRow(tenantId: string) {
  const [row] = await db.select().from(tenantAiSettings).where(eq(tenantAiSettings.tenantId, tenantId)).limit(1)
  return row ?? null
}

export async function resolveTenantAiConfig(
  tenantId: string,
  env: Record<string, string | undefined> = process.env,
): Promise<{ config: AiConfig; source: 'tenant' | 'env' | 'off' }> {
  const row = await getTenantAiRow(tenantId)
  const key = decryptSecret(row?.apiKeyEnc ?? null)
  const tenantConfig = row
    ? tenantConfigFromRow({ provider: row.provider, apiKey: key, model: row.model, baseUrl: row.baseUrl })
    : null
  return resolveConfig(tenantConfig, env)
}

export async function tenantAiUsage(tenantId: string): Promise<{ month: string; count: number }> {
  const now = new Date()
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(attemptEvents)
    .innerJoin(attempts, eq(attemptEvents.attemptId, attempts.id))
    .where(
      and(
        eq(attempts.tenantId, tenantId),
        eq(attemptEvents.type, 'ai_suggestion'),
        gte(attemptEvents.at, start),
      ),
    )
  return {
    month: `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`,
    count: row?.n ?? 0,
  }
}

export async function tenantAiQuota(tenantId: string): Promise<{ limit: number; used: number; exceeded: boolean }> {
  const row = await getTenantAiRow(tenantId)
  const limit = row?.monthlyLimit ?? 0
  const { count } = await tenantAiUsage(tenantId)
  return { limit, used: count, exceeded: limit > 0 && count >= limit }
}

export async function aiSettingsView(tenantId: string, env: Record<string, string | undefined> = process.env) {
  const row = await getTenantAiRow(tenantId)
  const key = decryptSecret(row?.apiKeyEnc ?? null)
  const tenantConfig = row
    ? tenantConfigFromRow({ provider: row.provider, apiKey: key, model: row.model, baseUrl: row.baseUrl })
    : null
  const resolved = resolveConfig(tenantConfig, env)
  const envConfig = readAiConfig(env)
  const usage = await tenantAiUsage(tenantId)
  const limit = row?.monthlyLimit ?? 0

  return {
    settings: {
      provider: (row?.provider ?? 'inherit') as AiSettingsProvider,
      hasKey: Boolean(key),
      keyHint: key ? maskKey(key) : null,
      model: row?.model ?? '',
      baseUrl: row?.baseUrl ?? '',
      monthlyLimit: limit,
      autoGrade: row?.autoGrade ?? false,
    },
    effective: {
      source: resolved.source,
      configured: isAiConfigured(resolved.config),
      provider: resolved.config.provider === 'off' ? null : resolved.config.provider,
      model: resolved.config.model || null,
      baseUrl: resolved.config.baseUrl || null,
    },
    platform: {
      configured: isAiConfigured(envConfig),
      provider: envConfig.provider === 'off' ? null : envConfig.provider,
      model: envConfig.model || null,
    },
    usage: {
      month: usage.month,
      count: usage.count,
      limit,
      remaining: limit > 0 ? Math.max(0, limit - usage.count) : null,
    },
  }
}

export async function saveTenantAiSettings(tenantId: string, input: TenantAiSettingsInput, actorId?: string | null) {
  const existing = await getTenantAiRow(tenantId)
  const existingKey = existing?.provider === 'inherit' ? '' : decryptSecret(existing?.apiKeyEnc ?? null)
  const normalized = normalizeAiSettingsInput(
    {
      ...input,
      monthlyLimit: input.monthlyLimit ?? existing?.monthlyLimit ?? 0,
      autoGrade: input.autoGrade ?? existing?.autoGrade ?? false,
    },
    existingKey,
  )
  const encrypted = normalized.apiKey ? encryptSecret(normalized.apiKey) : null
  const now = new Date()

  const values = {
    tenantId,
    provider: normalized.provider,
    apiKeyEnc: encrypted,
    model: normalized.model,
    baseUrl: normalized.baseUrl,
    monthlyLimit: normalized.monthlyLimit,
    autoGrade: normalized.autoGrade,
    updatedBy: actorId ?? null,
    updatedAt: now,
  }
  await db
    .insert(tenantAiSettings)
    .values(values)
    .onConflictDoUpdate({
      target: tenantAiSettings.tenantId,
      set: {
        provider: values.provider,
        apiKeyEnc: values.apiKeyEnc,
        model: values.model,
        baseUrl: values.baseUrl,
        monthlyLimit: values.monthlyLimit,
        autoGrade: values.autoGrade,
        updatedBy: values.updatedBy,
        updatedAt: values.updatedAt,
      },
    })

  await recordAudit({
    tenantId,
    actorId: actorId ?? null,
    action: 'tenant.ai_settings_update',
    entity: 'tenant',
    entityId: tenantId,
    after: {
      provider: normalized.provider,
      model: normalized.model,
      baseUrl: normalized.baseUrl,
      monthlyLimit: normalized.monthlyLimit,
      autoGrade: normalized.autoGrade,
      keyChanged: Boolean(input.apiKey?.trim()),
      hasKey: Boolean(normalized.apiKey),
    },
  })

  return aiSettingsView(tenantId)
}

/** Uji kredensial AI dengan satu contoh esai pendek (tidak mencatat pemakaian). */
export async function testTenantAiConnection(tenantId: string, language: EssayLanguage = 'id') {
  const { config: aiConfig, source } = await resolveTenantAiConfig(tenantId)
  const suggestion = await gradeWithProvider(
    {
      stem: 'Some people prefer to study alone, while others prefer studying in groups. Which do you prefer? Give reasons and examples.',
      answer:
        'I prefer studying in groups because discussion helps me understand difficult topics. When I explain an idea to a friend, I often notice gaps in my own understanding. However, I also study alone before exams to focus and review my notes quietly.',
      language,
    },
    aiConfig,
  )
  return {
    ok: true,
    source,
    provider: suggestion.provider,
    model: suggestion.model,
    band: suggestion.band,
    rationale: suggestion.rationale,
  }
}
