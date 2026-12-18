/**
 * Pengiriman email transaksional lewat Resend.
 *
 * Provider dipilih lewat env MAIL_PROVIDER:
 * - `resend`  — HTTP API Resend (butuh RESEND_API_KEY). Dipakai di produksi.
 * - `console` — email hanya ditulis ke log server. Fallback otomatis bila
 *   RESEND_API_KEY belum diisi, supaya demo tetap jalan tanpa mengirim email.
 *
 * Semua pemanggilan dari route WAJIB non-blocking: kegagalan email tidak boleh
 * menggagalkan transaksi (order tetap lunas walau struk gagal terkirim).
 */
import { and, asc, desc, eq, lte, sql } from 'drizzle-orm'
import { config } from '../config'
import { db } from '../db/client'
import { mailLog } from '../db/schema'
import { newId } from '../lib/ids'
import { mailBackoffMs } from '../lib/mail-backoff'

export interface MailMessage {
  to: string
  subject: string
  html: string
  text: string
  replyTo?: string
}

export type MailProvider = 'console' | 'resend'

export function mailProvider(): MailProvider {
  return process.env.RESEND_API_KEY ? 'resend' : 'console'
}

export function mailReady() {
  return mailProvider() === 'resend'
}

/* ------------------------------ transport ------------------------------ */

async function sendViaResend(message: MailMessage) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: config.mail.from,
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
      reply_to: message.replyTo ?? config.mail.replyTo,
    }),
  })

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`Resend ${response.status}: ${detail.slice(0, 300)}`)
  }
}

/** Kirim email. Tidak pernah melempar error — hasil dikembalikan sebagai status. */
export async function sendMail(message: MailMessage): Promise<{ ok: boolean; provider: MailProvider; error?: string }> {
  const provider = mailProvider()

  try {
    if (provider === 'resend') {
      await sendViaResend(message)
    } else {
      console.log(`\n[mail:console] → ${message.to}\n  ${message.subject}\n  ${message.text}\n`)
    }
    return { ok: true, provider }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    console.error(`[mail:${provider}] gagal kirim ke ${message.to}:`, detail)
    return { ok: false, provider, error: detail }
  }
}

/* ------------------------------- outbox ------------------------------- */

const MAX_ATTEMPTS = 5

export interface MailMeta {
  tenantId?: string | null
}

/**
 * Antrikan email ke `mail_log`, lalu coba kirim segera.
 *
 * Selalu non-blocking: route tidak menunggu jaringan, dan kegagalan tidak
 * menggagalkan transaksi. Bedanya dengan versi lama (`void sendMail(...)`),
 * pesan yang gagal tidak hilang — worker `retryFailedMails` akan mengambilnya
 * lagi, dan superadmin bisa melihatnya.
 *
 * `nextAttemptAt` sengaja diundur 2 menit supaya worker tidak mengambil baris
 * yang sedang dikirim oleh panggilan ini.
 */
export function queueMail(message: MailMessage, meta: MailMeta = {}) {
  void (async () => {
    let id: string | undefined
    try {
      const [row] = await db
        .insert(mailLog)
        .values({
          id: newId('mail'),
          tenantId: meta.tenantId ?? null,
          to: message.to,
          subject: message.subject,
          payload: message as Record<string, any>,
        })
        .returning({ id: mailLog.id })
      id = row?.id
      if (!id) throw new Error('gagal menyimpan antrean email')
      await deliverMail(id)
    } catch (error) {
      // Jangan sampai rejected promise tak tertangani merusak proses.
      console.error('[mail:outbox] gagal mengantrekan email:', error)
      if (id) {
        await db
          .update(mailLog)
          .set({ status: 'failed', lastError: error instanceof Error ? error.message : String(error) })
          .where(eq(mailLog.id, id))
          .catch(() => {})
      }
    }
  })()
}

/** Kirim satu baris antrean dan perbarui statusnya. */
export async function deliverMail(id: string) {
  const [row] = await db.select().from(mailLog).where(eq(mailLog.id, id)).limit(1)
  if (!row || row.status === 'sent') return

  const result = await sendMail(row.payload as unknown as MailMessage)
  if (result.ok) {
    await db
      .update(mailLog)
      .set({ status: 'sent', sentAt: new Date(), lastError: null })
      .where(eq(mailLog.id, id))
    return
  }

  const attempts = row.attempts + 1
  await db
    .update(mailLog)
    .set({
      status: attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
      attempts,
      lastError: result.error ?? 'kegagalan tidak diketahui',
      nextAttemptAt: new Date(Date.now() + mailBackoffMs(attempts)),
    })
    .where(eq(mailLog.id, id))
}

/**
 * Dipanggil worker berkala. Hanya mengambil yang jatuh tempo dan belum habis
 * percobaan, satu per satu supaya tidak membombardir provider email.
 */
export async function retryFailedMails(limit = 20) {
  const rows = await db
    .select({ id: mailLog.id })
    .from(mailLog)
    .where(and(eq(mailLog.status, 'pending'), lte(mailLog.nextAttemptAt, new Date())))
    .orderBy(asc(mailLog.createdAt))
    .limit(limit)

  let succeeded = 0
  for (const row of rows) {
    await deliverMail(row.id)
    succeeded++
  }
  return { processed: succeeded }
}

/** Ringkasan untuk panel superadmin. */
export async function mailStats() {
  const [row] = await db
    .select({
      pending: sql<number>`count(*) filter (where ${mailLog.status} = 'pending')::int`,
      failed: sql<number>`count(*) filter (where ${mailLog.status} = 'failed')::int`,
      sent: sql<number>`count(*) filter (where ${mailLog.status} = 'sent')::int`,
    })
    .from(mailLog)
  return { pending: row?.pending ?? 0, failed: row?.failed ?? 0, sent: row?.sent ?? 0 }
}

/** Daftar email bermasalah — payload sengaja tidak dikembalikan. */
export async function listProblemMails(limit = 30) {
  return db
    .select({
      id: mailLog.id,
      to: mailLog.to,
      subject: mailLog.subject,
      status: mailLog.status,
      attempts: mailLog.attempts,
      lastError: mailLog.lastError,
      createdAt: mailLog.createdAt,
    })
    .from(mailLog)
    .where(sql`${mailLog.status} <> 'sent'`)
    .orderBy(desc(mailLog.createdAt))
    .limit(limit)
}

/** Bersihkan payload yang mengandung tautan sensitif setelah email terkirim. */
export async function purgeSentMails(olderThanDays = 30) {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000)
  const rows = await db
    .delete(mailLog)
    .where(and(eq(mailLog.status, 'sent'), lte(mailLog.sentAt!, cutoff)))
    .returning({ id: mailLog.id })
  return rows.length
}

/* ------------------------------ template ------------------------------ */

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function layout(params: {
  brand: string
  brandColor?: string
  heading: string
  intro: string
  bodyHtml?: string
  ctaLabel?: string
  ctaHref?: string
  footnote?: string
}) {
  const color = params.brandColor ?? '#4338ca'
  return `<!doctype html>
<html lang="id"><body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,'Segoe UI',Roboto,sans-serif;color:#0f172a">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
    <div style="background:${color};padding:22px 26px;color:#fff">
      <p style="margin:0;font-size:15px;font-weight:700">${escapeHtml(params.brand)}</p>
    </div>
    <div style="padding:26px">
      <h1 style="margin:0 0 10px;font-size:20px;line-height:1.3">${escapeHtml(params.heading)}</h1>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#475569">${escapeHtml(params.intro)}</p>
      ${params.bodyHtml ?? ''}
      ${
        params.ctaHref && params.ctaLabel
          ? `<p style="margin:24px 0 8px"><a href="${escapeHtml(params.ctaHref)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-size:14px;font-weight:600">${escapeHtml(params.ctaLabel)}</a></p>
             <p style="margin:0;font-size:12px;color:#94a3b8;word-break:break-all">${escapeHtml(params.ctaHref)}</p>`
          : ''
      }
    </div>
    <div style="padding:16px 26px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8">
      ${escapeHtml(params.footnote ?? 'Email otomatis, mohon tidak membalas pesan ini.')}
    </div>
  </div>
</body></html>`
}

function infoRow(label: string, value: string) {
  return `<tr><td style="padding:6px 0;font-size:13px;color:#64748b">${escapeHtml(label)}</td><td style="padding:6px 0;font-size:13px;font-weight:600;text-align:right">${escapeHtml(value)}</td></tr>`
}

/* ---------------------------- template jadi ---------------------------- */

export function resetPasswordMail(params: {
  to: string
  name: string
  url: string
  brand: string
  brandColor?: string
  statusUrl?: string
}) {
  return {
    to: params.to,
    subject: `Atur ulang kata sandi — ${params.brand}`,
    html: layout({
      brand: params.brand,
      brandColor: params.brandColor,
      heading: 'Atur ulang kata sandi',
      intro: `Halo ${params.name}, kami menerima permintaan untuk mengatur ulang kata sandi akun Anda. Tautan ini berlaku 60 menit.`,
      bodyHtml: `<p style="margin:0;font-size:13px;color:#64748b">Jika Anda tidak meminta ini, abaikan email ini — kata sandi Anda tidak berubah.</p>${
        params.statusUrl
          ? `<p style="margin:14px 0 0;font-size:12px;color:#64748b">Cek status pesanan kapan saja: <a href="${escapeHtml(params.statusUrl)}" style="color:${escapeHtml(params.brandColor ?? '#4338ca')}">${escapeHtml(params.statusUrl)}</a></p>`
          : ''
      }`,
      ctaLabel: 'Buat kata sandi baru',
      ctaHref: params.url,
      footnote: 'Demi keamanan, jangan bagikan tautan ini ke siapa pun.',
    }),
    text: `Halo ${params.name},\n\nAtur ulang kata sandi Anda (berlaku 60 menit):\n${params.url}\n\nAbaikan email ini jika Anda tidak memintanya.${
      params.statusUrl ? `\n\nCek status pesanan: ${params.statusUrl}` : ''
    }`,
  }
}

/** Balasan tiket dukungan: dikirim ke siswa, tidak ke seluruh staf. */
export function supportReplyMail(params: {
  to: string
  name: string
  brand: string
  brandColor?: string
  ticketSubject: string
  body: string
  url: string
}) {
  const safeBody = escapeHtml(params.body.trim()).replace(/\n/g, '<br />')
  return {
    to: params.to,
    subject: `Balasan dukungan — ${params.ticketSubject} — ${params.brand}`,
    html: layout({
      brand: params.brand,
      brandColor: params.brandColor,
      heading: 'Tiket Anda dibalas',
      intro: `Halo ${params.name}, tim dukungan ${params.brand} mengirim balasan untuk tiket “${params.ticketSubject}”.`,
      bodyHtml: `<div style="margin-top:12px;padding:14px 16px;border-left:3px solid ${escapeHtml(params.brandColor ?? '#4338ca')};background:#f8fafc;border-radius:0 10px 10px 0;font-size:13px;line-height:1.6;color:#334155">${safeBody}</div>`,
      ctaLabel: 'Lihat percakapan',
      ctaHref: params.url,
      footnote: 'Anda membalas email ini lewat halaman bantuan akun Anda.',
    }),
    text: `Halo ${params.name},\n\nBalasan untuk tiket "${params.ticketSubject}":\n\n${params.body.trim()}\n\nLihat percakapan: ${params.url}`,
  }
}

/**
 * Dikirim saat akun dibuat otomatis dari guest checkout. Pengguna belum pernah
 * memilih kata sandi, jadi nadanya "buat", bukan "atur ulang".
 */
/** Konfirmasi hasil pencairan komisi ke afiliasi (bukan ke staf tenant). */
export function affiliatePayoutMail(params: {
  to: string
  name: string
  brand: string
  brandColor?: string
  amountIdr: number
  decision: 'paid' | 'rejected'
  proofUrl?: string | null
  note?: string | null
  url: string
}) {
  const paid = params.decision === 'paid'
  const amount = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(params.amountIdr)
  const detail = paid
    ? `Komisi senilai ${amount} sudah dikonfirmasi dibayarkan oleh ${params.brand}.`
    : `Pengajuan pencairan komisi senilai ${amount} ditolak. ${params.note?.trim() || 'Hubungi pemilik tenant untuk informasi lebih lanjut.'}`
  const safeNote = escapeHtml(params.note?.trim() ?? '')
  const safeProof = escapeHtml(params.proofUrl?.trim() ?? '')

  return {
    to: params.to,
    subject: paid ? `Komisi afiliasi dibayar — ${params.brand}` : `Pengajuan komisi afiliasi ditolak — ${params.brand}`,
    html: layout({
      brand: params.brand,
      brandColor: params.brandColor,
      heading: paid ? 'Komisi dibayar' : 'Pengajuan ditolak',
      intro: `Halo ${params.name}, ${detail}`,
      bodyHtml: `${paid && safeProof ? `<p style="margin:12px 0 0;font-size:13px;color:#64748b">Bukti pembayaran: <a href="${safeProof}" style="color:${escapeHtml(params.brandColor ?? '#4338ca')}">${safeProof}</a></p>` : ''}${!paid && safeNote ? `<p style="margin:12px 0 0;font-size:13px;color:#64748b">Alasan: ${safeNote}</p>` : ''}`,
      ctaLabel: 'Lihat program afiliasi',
      ctaHref: params.url,
      footnote: 'Email ini dikirim otomatis. Jangan membalas langsung.',
    }),
    text: `Halo ${params.name},\n\n${detail}${paid && params.proofUrl ? `\n\nBukti pembayaran: ${params.proofUrl}` : ''}${!paid && params.note ? `\n\nAlasan: ${params.note}` : ''}\n\n${params.url}`,
  }
}

export function setPasswordMail(params: {
  to: string
  name: string
  url: string
  brand: string
  brandColor?: string
  packageName?: string
  statusUrl?: string
}) {
  const intro = params.packageName
    ? `Halo ${params.name}, pesanan ${params.packageName} sudah kami terima. Untuk membuka akses simulasi dan melihat hasil ujian, buat kata sandi akun Anda terlebih dahulu. Tautan ini berlaku 60 menit.`
    : `Halo ${params.name}, akun Anda sudah dibuat. Untuk mulai menggunakan layanan, buat kata sandi terlebih dahulu. Tautan ini berlaku 60 menit.`

  return {
    to: params.to,
    subject: `Buat kata sandi akun Anda — ${params.brand}`,
    html: layout({
      brand: params.brand,
      brandColor: params.brandColor,
      heading: 'Satu langkah lagi',
      intro,
      bodyHtml: `<p style="margin:0;font-size:13px;color:#64748b">Sudah punya kata sandi di ${escapeHtml(params.brand)}? Abaikan email ini dan masuk seperti biasa.</p>${
        params.statusUrl
          ? `<p style="margin:14px 0 0;font-size:12px;color:#64748b">Cek status pesanan kapan saja: <a href="${escapeHtml(params.statusUrl)}" style="color:${escapeHtml(params.brandColor ?? '#4338ca')}">${escapeHtml(params.statusUrl)}</a></p>`
          : ''
      }`,
      ctaLabel: 'Buat kata sandi',
      ctaHref: params.url,
      footnote: 'Demi keamanan, jangan bagikan tautan ini ke siapa pun.',
    }),
    text: `Halo ${params.name},\n\n${intro}\n\nBuat kata sandi: ${params.url}\n\nSudah punya kata sandi? Abaikan email ini.${
      params.statusUrl ? `\n\nCek status pesanan: ${params.statusUrl}` : ''
    }`,
  }
}

export function welcomeMail(params: { to: string; name: string; brand: string; url: string; brandColor?: string }) {  return {
    to: params.to,
    subject: `Selamat datang di ${params.brand}`,
    html: layout({
      brand: params.brand,
      brandColor: params.brandColor,
      heading: `Selamat datang, ${params.name}`,
      intro: `Akun Anda di ${params.brand} sudah aktif. Anda bisa mulai simulasi TOEFL, TOEIC, atau IELTS kapan saja.`,
      ctaLabel: 'Buka dasbor',
      ctaHref: params.url,
    }),
    text: `Halo ${params.name},\n\nAkun Anda di ${params.brand} sudah aktif.\n${params.url}`,
  }
}

export function orderReceiptMail(params: {
  to: string
  name: string
  brand: string
  brandColor?: string
  invoiceNo: string
  packageName: string
  amountLabel: string
  attempts: number
  expiresAt: string
  url: string
  statusUrl?: string
}) {
  const rows = [
    infoRow('Nomor invoice', params.invoiceNo),
    infoRow('Paket', params.packageName),
    infoRow('Jumlah percobaan', String(params.attempts)),
    infoRow('Berlaku sampai', params.expiresAt),
    infoRow('Total', params.amountLabel),
  ].join('')

  return {
    to: params.to,
    subject: `Pembayaran berhasil — ${params.packageName}`,
    html: layout({
      brand: params.brand,
      brandColor: params.brandColor,
      heading: 'Pembayaran diterima',
      intro: `Halo ${params.name}, pembayaran Anda sudah kami terima dan paket sudah aktif.`,
      bodyHtml: `<table style="width:100%;border-collapse:collapse;margin-top:8px">${rows}</table>${
        params.statusUrl
          ? `<p style="margin:14px 0 0;font-size:12px;color:#64748b">Cek status pesanan kapan saja: <a href="${escapeHtml(params.statusUrl)}" style="color:${escapeHtml(params.brandColor ?? '#4338ca')}">${escapeHtml(params.statusUrl)}</a></p>`
          : ''
      }`,
      ctaLabel: 'Mulai ujian',
      ctaHref: params.url,
    }),
    text: `Halo ${params.name},\n\nPembayaran diterima.\n${params.invoiceNo} — ${params.packageName}\nTotal: ${params.amountLabel}\nBerlaku sampai: ${params.expiresAt}\n\n${params.url}${
      params.statusUrl ? `\n\nCek status pesanan: ${params.statusUrl}` : ''
    }`,
  }
}

/**
 * Pengingat pesanan pending yang mendekati kedaluwarsa. Tautan mengarah ke
 * halaman status publik (invoice + email) yang menampilkan instruksi bayar.
 */
export function orderReminderMail(params: {
  to: string
  name: string
  brand: string
  brandColor?: string
  invoiceNo: string
  packageName: string
  amountLabel: string
  expiresAt: string
  url: string
}) {
  const rows = [
    infoRow('Nomor invoice', params.invoiceNo),
    infoRow('Paket', params.packageName),
    infoRow('Total', params.amountLabel),
    infoRow('Batas pembayaran', params.expiresAt),
  ].join('')

  return {
    to: params.to,
    subject: `Pesanan ${params.packageName} menunggu pembayaran — ${params.brand}`,
    html: layout({
      brand: params.brand,
      brandColor: params.brandColor,
      heading: 'Pesanan Anda belum dibayar',
      intro: `Halo ${params.name}, pesanan ${params.packageName} di ${params.brand} masih menunggu pembayaran. Selesaikan sebelum ${params.expiresAt} agar tidak perlu membuat pesanan baru.`,
      bodyHtml: `<table style="width:100%;border-collapse:collapse;margin-top:8px">${rows}</table>`,
      ctaLabel: 'Lanjutkan pembayaran',
      ctaHref: params.url,
      footnote: 'Jika Anda sudah membayar, abaikan email ini — status pesanan akan diperbarui otomatis.',
    }),
    text: `Halo ${params.name},\n\nPesanan ${params.packageName} (${params.invoiceNo}) belum dibayar.\nTotal: ${params.amountLabel}\nBatas pembayaran: ${params.expiresAt}\n\nLanjutkan pembayaran: ${params.url}`,
  }
}

/** Dikirim saat staf mengaktifkan paket secara manual (transfer/tunai). */
export function accessGrantedMail(params: {
  to: string
  name: string
  brand: string
  brandColor?: string
  packageName: string
  attempts: number
  expiresAt: string
  url: string
}) {
  const rows = [
    infoRow('Paket', params.packageName),
    infoRow('Jumlah percobaan', String(params.attempts)),
    infoRow('Berlaku sampai', params.expiresAt),
  ].join('')

  return {
    to: params.to,
    subject: `Akses ${params.packageName} sudah aktif — ${params.brand}`,
    html: layout({
      brand: params.brand,
      brandColor: params.brandColor,
      heading: 'Akses paket sudah aktif',
      intro: `Halo ${params.name}, tim ${params.brand} sudah mengaktifkan paket ${params.packageName} untuk akun Anda.`,
      bodyHtml: `<table style="width:100%;border-collapse:collapse;margin-top:8px">${rows}</table>`,
      ctaLabel: 'Buka dasbor',
      ctaHref: params.url,
    }),
    text: `Halo ${params.name},\n\nPaket ${params.packageName} sudah aktif di ${params.brand}.\nJumlah percobaan: ${params.attempts}\nBerlaku sampai: ${params.expiresAt}\n\n${params.url}`,
  }
}

/** Pengumuman tenant ke siswa (opsional email saat membuat pengumuman). */
export function announcementMail(params: {
  to: string
  name: string
  brand: string
  brandColor?: string
  title: string
  body: string
  url: string
}) {
  const safeBody = escapeHtml(params.body.trim()).replace(/\n/g, '<br />')
  return {
    to: params.to,
    subject: `${params.title} — ${params.brand}`,
    html: layout({
      brand: params.brand,
      brandColor: params.brandColor,
      heading: params.title,
      intro: `Halo ${params.name},`,
      bodyHtml: `<div style="margin-top:4px;padding:14px 16px;border-left:3px solid ${escapeHtml(params.brandColor ?? '#4338ca')};background:#f8fafc;border-radius:0 10px 10px 0;font-size:13px;line-height:1.6;color:#334155">${safeBody}</div>`,
      ctaLabel: 'Buka dasbor',
      ctaHref: params.url,
      footnote: 'Pengumuman ini dikirim oleh pengelola layanan Anda.',
    }),
    text: `Halo ${params.name},\n\n${params.title}\n\n${params.body.trim()}\n\n${params.url}`,
  }
}

export function certificateMail(params: {
  to: string
  name: string
  brand: string
  brandColor?: string
  examTitle: string
  scoreLabel: string
  serial: string
  verifyUrl: string
}) {
  return {
    to: params.to,
    subject: `Sertifikat Anda terbit — ${params.examTitle}`,
    html: layout({
      brand: params.brand,
      brandColor: params.brandColor,
      heading: 'Sertifikat Anda sudah terbit',
      intro: `Halo ${params.name}, hasil ${params.examTitle} sudah final dan sertifikat dapat diverifikasi publik.`,
      bodyHtml: `<table style="width:100%;border-collapse:collapse;margin-top:8px">${[
        infoRow('Nomor sertifikat', params.serial),
        infoRow('Skor', params.scoreLabel),
      ].join('')}</table>`,
      ctaLabel: 'Verifikasi sertifikat',
      ctaHref: params.verifyUrl,
      footnote: 'Siapa pun dapat memverifikasi keaslian sertifikat melalui tautan di atas.',
    }),
    text: `Halo ${params.name},\n\nSertifikat ${params.examTitle} Anda sudah terbit.\nNomor: ${params.serial}\nSkor: ${params.scoreLabel}\nVerifikasi: ${params.verifyUrl}`,
  }
}
