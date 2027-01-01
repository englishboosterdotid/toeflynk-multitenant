import { and, eq, gte } from 'drizzle-orm'
import { config } from '../config'
import { db } from '../db/client'
import { attempts, certificates, exams, tenants, users } from '../db/schema'
import { hmac, sha256 } from '../lib/crypto'
import { newCode, newId } from '../lib/ids'
import { certificateMail, queueMail } from './mail'
import { triggerWebhooks } from './webhooks-out'
import type { ExamType } from '../../shared/types'

export interface CertificatePayload {
  serial: string
  holderName: string
  examTitle: string
  scoreLabel: string
  issuedAt: string
}

export function signPayload(payload: CertificatePayload) {
  const canonical = [
    payload.serial,
    payload.holderName,
    payload.examTitle,
    payload.scoreLabel,
    payload.issuedAt,
  ].join('|')
  return {
    payloadHash: sha256(canonical),
    signature: hmac(config.certHmacSecret, canonical),
  }
}

export async function issueCertificate(attemptId: string) {
  const existing = await db
    .select()
    .from(certificates)
    .where(eq(certificates.attemptId, attemptId))
    .limit(1)
  if (existing[0]) return existing[0]

  const [row] = await db
    .select({
      attempt: attempts,
      user: users,
      exam: exams,
      tenant: tenants,
    })
    .from(attempts)
    .innerJoin(users, eq(users.id, attempts.userId))
    .innerJoin(exams, eq(exams.id, attempts.examId))
    .innerJoin(tenants, eq(tenants.id, attempts.tenantId))
    .where(eq(attempts.id, attemptId))
    .limit(1)

  if (!row) throw new Error('Attempt tidak ditemukan')

  const year = new Date().getFullYear()
  const yearStart = new Date(Date.UTC(year, 0, 1))
  const yearRows = await db
    .select({ id: certificates.id })
    .from(certificates)
    .where(gte(certificates.issuedAt, yearStart))
  const count = yearRows.length

  const scoreLabel =
    row.exam.examType === 'ielts_academic'
      ? row.attempt.band != null
        ? `Band ${(row.attempt.band / 10).toFixed(1)}`
        : 'Belum dinilai'
      : row.exam.examType === 'marlins'
        ? row.attempt.totalScore != null
          ? `${row.attempt.totalScore}%`
          : 'Belum dinilai'
        : row.attempt.totalScore != null
          ? String(row.attempt.totalScore)
          : 'Belum dinilai'

  const serial = `TLK-${year}-${String(count + 1).padStart(6, '0')}`
  const verifyCode = newCode()
  const issuedAt = new Date()
  const { payloadHash, signature } = signPayload({
    serial,
    holderName: row.user.name,
    examTitle: row.exam.title,
    scoreLabel,
    issuedAt: issuedAt.toISOString(),
  })

  const [created] = await db
    .insert(certificates)
    .values({
      id: newId('crt'),
      attemptId,
      tenantId: row.attempt.tenantId,
      serial,
      verifyCode,
      holderName: row.user.name,
      examTitle: row.exam.title,
      examType: row.exam.examType as ExamType,
      scoreLabel,
      issuedAt,
      payloadHash,
      signature,
      status: 'valid',
    })
    .returning()

  queueMail(
    certificateMail({
      to: row.user.email,
      name: row.user.name,
      brand: row.tenant.name,
      brandColor: (row.tenant.brandJson as any)?.primary,
      examTitle: row.exam.title,
      scoreLabel,
      serial,
      verifyUrl: `${config.publicBaseUrl}/v/${verifyCode}`,
    }),
    { tenantId: row.tenant.id },
  )

  void triggerWebhooks(row.tenant.id, 'certificate.issued', {
    certificateId: created.id,
    serial: created.serial,
    attemptId,
    holderName: created.holderName,
    examTitle: created.examTitle,
    scoreLabel,
    verifyUrl: `${config.publicBaseUrl}/v/${verifyCode}`,
  }).catch(() => {})

  return created
}

export async function findCertificate(code: string) {
  const [row] = await db
    .select({ cert: certificates, tenant: tenants })
    .from(certificates)
    .innerJoin(tenants, eq(tenants.id, certificates.tenantId))
    .where(eq(certificates.verifyCode, code))
    .limit(1)
  if (!row) return null
  const valid = row.cert.status === 'valid'
  return {
    ...row,
    valid,
    signatureOk: valid
      ? signPayload({
          serial: row.cert.serial,
          holderName: row.cert.holderName,
          examTitle: row.cert.examTitle,
          scoreLabel: row.cert.scoreLabel,
          issuedAt: row.cert.issuedAt.toISOString(),
        }).signature === row.cert.signature
      : false,
  }
}

export async function revokeCertificate(params: {
  tenantId: string
  certificateId: string
  reason: string
}) {
  const [updated] = await db
    .update(certificates)
    .set({ status: 'revoked', revokedAt: new Date(), revokedReason: params.reason })
    .where(and(eq(certificates.id, params.certificateId), eq(certificates.tenantId, params.tenantId)))
    .returning()
  return updated ?? null
}
