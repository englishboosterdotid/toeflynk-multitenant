/**
 * Cabut akses dan sertifikat dari pesanan yang sudah direfund. Dipakai baik
 * oleh webhook pembayaran maupun oleh alur persetujuan pengajuan refund.
 */
import { and, eq, inArray, ne } from 'drizzle-orm'
import { db } from '../db/client'
import { attempts, certificates, entitlements } from '../db/schema'

export interface RevokeAccessResult {
  revokedEntitlements: number
  revokedCertificates: number
}

export async function revokeOrderAccess(
  tenantId: string,
  orderId: string,
  reason: string,
): Promise<RevokeAccessResult> {
  const now = new Date()
  const ents = await db
    .select({ id: entitlements.id })
    .from(entitlements)
    .where(and(eq(entitlements.tenantId, tenantId), eq(entitlements.orderId, orderId)))

  if (!ents.length) return { revokedEntitlements: 0, revokedCertificates: 0 }

  const entIds = ents.map((row) => row.id)
  const updated = await db
    .update(entitlements)
    .set({ status: 'revoked' })
    .where(
      and(
        eq(entitlements.tenantId, tenantId),
        inArray(entitlements.id, entIds),
        ne(entitlements.status, 'revoked'),
      ),
    )
    .returning({ id: entitlements.id })

  const attemptRows = await db
    .select({ id: attempts.id })
    .from(attempts)
    .where(and(eq(attempts.tenantId, tenantId), inArray(attempts.entitlementId, entIds)))

  let revokedCertificates = 0
  if (attemptRows.length) {
    const certs = await db
      .update(certificates)
      .set({ status: 'revoked', revokedAt: now, revokedReason: reason })
      .where(
        and(
          eq(certificates.tenantId, tenantId),
          inArray(certificates.attemptId, attemptRows.map((row) => row.id)),
          eq(certificates.status, 'valid'),
        ),
      )
      .returning({ id: certificates.id })
    revokedCertificates = certs.length
  }

  return { revokedEntitlements: updated.length, revokedCertificates }
}
