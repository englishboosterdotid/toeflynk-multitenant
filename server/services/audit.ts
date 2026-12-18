/**
 * Pencatatan audit untuk aksi staf/reseller. Tidak pernah melempar error —
 * kegagalan audit tidak boleh menggagalkan aksi utama.
 */
import { db } from '../db/client'
import { auditLog } from '../db/schema'
import { newId } from '../lib/ids'

export interface AuditInput {
  tenantId?: string | null
  actorId?: string | null
  action: string
  entity: string
  entityId?: string | null
  before?: Record<string, any> | null
  after?: Record<string, any> | null
  ip?: string | null
}

export async function recordAudit(input: AuditInput) {
  try {
    await db.insert(auditLog).values({
      id: newId('aud'),
      tenantId: input.tenantId ?? null,
      actorId: input.actorId ?? null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      beforeJson: input.before ?? null,
      afterJson: input.after ?? null,
      ip: input.ip ?? null,
    })
  } catch (error) {
    console.error('[audit] gagal mencatat:', error)
  }
}
