import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../db/client'
import { notifications, tenantMembers } from '../db/schema'
import { newId } from '../lib/ids'

export interface StaffNotification {
  type: string
  title: string
  body: string
  href?: string | null
}

/**
 * Beri tahu semua owner/staff tenant. Dipakai untuk kejadian yang dibuat siswa
 * (tiket baru, balasan tiket) supaya meja bantuan tidak perlu terus memuat
 * ulang halaman. Tertulis ke `notifications`, bukan email — email dipakai hanya
 * untuk balasan ke siswa agar kotak masuk staf tidak dibanjiri.
 */
export async function notifyTenantStaff(
  tenantId: string,
  input: StaffNotification,
  executor: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0] = db,
) {
  const staff = await executor
    .select({ userId: tenantMembers.userId })
    .from(tenantMembers)
    .where(
      and(eq(tenantMembers.tenantId, tenantId), inArray(tenantMembers.role, ['owner', 'staff'])),
    )

  if (staff.length === 0) return 0

  await executor.insert(notifications).values(
    staff.map((member) => ({
      id: newId('ntf'),
      tenantId,
      userId: member.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href ?? null,
    })),
  )
  return staff.length
}
