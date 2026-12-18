/**
 * Pengumuman tenant ke seluruh siswa: selalu in-app (tabel notifications),
 * opsional juga lewat email (outbox mail_log, jadi kegagalan kirim tidak
 * menggagalkan pembuatan pengumuman).
 */
import { and, desc, eq } from 'drizzle-orm'
import { config } from '../config'
import { db } from '../db/client'
import { announcements, notifications, tenantMembers, tenants, users } from '../db/schema'
import { newId } from '../lib/ids'
import { announcementMail, queueMail } from './mail'
import { sendPushToUsers } from './push'

const CHUNK = 500

export async function listAnnouncements(tenantId: string) {
  return db
    .select()
    .from(announcements)
    .where(eq(announcements.tenantId, tenantId))
    .orderBy(desc(announcements.createdAt))
    .limit(100)
}

export async function createAnnouncement(params: {
  tenantId: string
  title: string
  body: string
  sendEmail?: boolean
  actorId?: string | null
}) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, params.tenantId)).limit(1)
  if (!tenant) throw new Error('Tenant tidak ditemukan')

  const students = await db
    .select({ userId: tenantMembers.userId, name: users.name, email: users.email })
    .from(tenantMembers)
    .innerJoin(users, eq(users.id, tenantMembers.userId))
    .where(
      and(
        eq(tenantMembers.tenantId, params.tenantId),
        eq(tenantMembers.role, 'student'),
        eq(users.status, 'active'),
      ),
    )
    .limit(5000)

  const sendEmail = Boolean(params.sendEmail)
  const [created] = await db
    .insert(announcements)
    .values({
      id: newId('ann'),
      tenantId: params.tenantId,
      title: params.title.trim(),
      body: params.body.trim(),
      recipients: students.length,
      emailsQueued: sendEmail ? students.length : 0,
      createdBy: params.actorId ?? null,
    })
    .returning()

  for (let i = 0; i < students.length; i += CHUNK) {
    const batch = students.slice(i, i + CHUNK)
    if (!batch.length) continue
    await db.insert(notifications).values(
      batch.map((student) => ({
        id: newId('ntf'),
        tenantId: params.tenantId,
        userId: student.userId,
        type: 'announcement',
        title: created.title,
        body: created.body,
        href: null,
      })),
    )
  }

  if (sendEmail && students.length) {
    const url = `${config.publicBaseUrl}/${tenant.slug}/app`
    for (const student of students) {
      queueMail(
        announcementMail({
          to: student.email,
          name: student.name,
          brand: tenant.name,
          brandColor: (tenant.brandJson as any)?.primary,
          title: created.title,
          body: created.body,
          url,
        }),
        { tenantId: params.tenantId },
      )
    }
  }

  // Web Push ke perangkat yang sudah berlangganan (diamkan bila VAPID belum diisi).
  if (students.length) {
    void sendPushToUsers(
      students.map((student) => student.userId),
      {
        title: created.title,
        body: created.body.length > 180 ? `${created.body.slice(0, 177)}…` : created.body,
        url: `/${tenant.slug}/app`,
        tag: `announcement-${created.id}`,
      },
    ).catch(() => {})
  }

  return { announcement: created, recipients: students.length, emailsQueued: sendEmail ? students.length : 0 }
}
