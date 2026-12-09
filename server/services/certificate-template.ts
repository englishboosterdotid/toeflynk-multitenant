import { and, eq } from 'drizzle-orm'
import { db } from '../db/client'
import { settings } from '../db/schema'
import { activeTier, tierRank } from './tiers'

const KEY = 'certificate_template'
/** Tenant Starter ke atas boleh mengubah template; Free memakai tampilan standar. */
const MIN_TIER = 'starter'

export interface CertificateTemplate {
  title: string
  subtitle: string
  awardLabel: string
  body: string
  footer: string
  validityLabel: string
  numberPrefix: string
  /** Brand induk/default dari repo lama, mis. "English Booster". */
  underTheAuspiecesOf: string | null
  logoUrl: string | null
  backgroundUrl: string | null
  fontFamily: 'sans' | 'serif'
  showQr: boolean
  showSerial: boolean
}

export const DEFAULT_CERTIFICATE_TEMPLATE: CertificateTemplate = {
  title: 'Certificate of Achievement',
  subtitle: 'Sertifikat Hasil Simulasi',
  awardLabel: 'Diberikan kepada',
  body: 'atas keberhasilan menyelesaikan simulasi',
  footer: 'Pindai QR atau kunjungi tautan berikut untuk memverifikasi keaslian sertifikat ini.',
  validityLabel: 'Berlaku sebagai bukti hasil simulasi',
  numberPrefix: 'TLK',
  underTheAuspiecesOf: 'English Booster',
  logoUrl: null,
  backgroundUrl: null,
  fontFamily: 'sans',
  showQr: true,
  showSerial: true,
}

const text = (value: unknown, fallback: string, max: number) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback

export function normalizeCertificateTemplate(input: unknown): CertificateTemplate {
  const value = (input ?? {}) as Record<string, unknown>
  return {
    title: text(value.title, DEFAULT_CERTIFICATE_TEMPLATE.title, 120),
    subtitle: text(value.subtitle, DEFAULT_CERTIFICATE_TEMPLATE.subtitle, 120),
    awardLabel: text(value.awardLabel, DEFAULT_CERTIFICATE_TEMPLATE.awardLabel, 120),
    body: text(value.body, DEFAULT_CERTIFICATE_TEMPLATE.body, 240),
    footer: text(value.footer, DEFAULT_CERTIFICATE_TEMPLATE.footer, 240),
    validityLabel: text(value.validityLabel, DEFAULT_CERTIFICATE_TEMPLATE.validityLabel, 160),
    numberPrefix: text(value.numberPrefix, DEFAULT_CERTIFICATE_TEMPLATE.numberPrefix, 12).toUpperCase(),
    underTheAuspiecesOf:
      value.underTheAuspiecesOf === undefined
        ? DEFAULT_CERTIFICATE_TEMPLATE.underTheAuspiecesOf
        : typeof value.underTheAuspiecesOf === 'string' && value.underTheAuspiecesOf.trim()
          ? value.underTheAuspiecesOf.trim().slice(0, 120)
          : null,
    logoUrl: typeof value.logoUrl === 'string' && value.logoUrl.trim() ? value.logoUrl.trim().slice(0, 500) : null,
    backgroundUrl:
      typeof value.backgroundUrl === 'string' && value.backgroundUrl.trim()
        ? value.backgroundUrl.trim().slice(0, 500)
        : null,
    fontFamily: value.fontFamily === 'serif' ? 'serif' : 'sans',
    showQr: value.showQr !== false,
    showSerial: value.showSerial !== false,
  }
}

export class CertificateTemplateError extends Error {
  status: 400 | 403
  constructor(message: string, status: 400 | 403 = 400) {
    super(message)
    this.status = status
  }
}

export async function getCertificateTemplate(tenantId: string) {
  const [row] = await db
    .select()
    .from(settings)
    .where(and(eq(settings.scope, 'tenant'), eq(settings.tenantId, tenantId), eq(settings.key, KEY)))
    .limit(1)
  const tier = await activeTier(tenantId)
  return {
    template: normalizeCertificateTemplate(row?.valueJson),
    tier,
    canCustomize: tierRank(tier) >= tierRank(MIN_TIER),
  }
}

export async function saveCertificateTemplate(tenantId: string, input: unknown) {
  const permission = await getCertificateTemplate(tenantId)
  if (!permission.canCustomize) {
    throw new CertificateTemplateError('Kustom template sertifikat tersedia mulai paket Starter', 403)
  }
  const template = normalizeCertificateTemplate(input)
  await db
    .insert(settings)
    .values({
      id: `set_cert_${tenantId}`,
      scope: 'tenant',
      tenantId,
      key: KEY,
      valueJson: template,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [settings.scope, settings.tenantId, settings.key],
      set: { valueJson: template, updatedAt: new Date() },
    })
  return { template, tier: permission.tier, canCustomize: true }
}
