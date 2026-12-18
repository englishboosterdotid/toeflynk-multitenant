import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Megaphone, Send } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Spinner, Textarea } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface Announcement {
  id: string
  title: string
  body: string
  recipients: number
  emailsQueued: number
  createdAt: string
}

export default function ResellerAnnouncements() {
  const { slug = '' } = useParams()
  const { lang } = useI18n()
  const tr = (id: string, en: string) => (lang === 'en' ? en : id)
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [email, setEmail] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const list = useQuery({
    queryKey: ['reseller-announcements', slug],
    queryFn: () => api.get<{ announcements: Announcement[] }>(`/api/t/${slug}/admin/announcements`),
  })

  const create = useMutation({
    mutationFn: () =>
      api.post<{ recipients: number; emailsQueued: number }>(`/api/t/${slug}/admin/announcements`, {
        title: title.trim(),
        body: body.trim(),
        email,
      }),
    onSuccess: (result) => {
      setTitle('')
      setBody('')
      setEmail(false)
      setError('')
      setNotice(
        tr(
          `Pengumuman terkirim ke ${result.recipients} siswa lewat notifikasi in-app${
            result.emailsQueued ? ` dan ${result.emailsQueued} email sedang diantrekan` : ''
          }.`,
          `Announcement sent to ${result.recipients} students via in-app notification${
            result.emailsQueued ? ` and ${result.emailsQueued} emails queued` : ''
          }.`,
        ),
      )
      void queryClient.invalidateQueries({ queryKey: ['reseller-announcements', slug] })
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : tr('Gagal mengirim pengumuman', 'Failed to send announcement')),
  })

  const rows = list.data?.announcements ?? []

  return (
    <ResellerLayout
      slug={slug}
      title={tr('Pengumuman', 'Announcements')}
      subtitle={tr('Kirim informasi ke seluruh siswa tenant ini.', 'Broadcast information to all students of this tenant.')}
    >
      <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
        <section className="card h-fit p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Megaphone size={16} className="text-brand-600" /> {tr('Buat pengumuman', 'New announcement')}
          </h2>
          <p className="mt-1 text-xs text-ink-500">
            {tr(
              'Pesan muncul di lonceng notifikasi setiap siswa. Centang email bila ingin juga dikirim ke kotak masuk.',
              'The message appears in every student’s notification bell. Tick email to also send it to their inbox.',
            )}
          </p>
          <div className="mt-4 space-y-3">
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Field label={tr('Judul', 'Title')}>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('Jadwal tryout nasional', 'National tryout schedule')} maxLength={120} />
            </Field>
            <Field label={tr('Isi pengumuman', 'Message')} hint={`${body.length}/5000`}>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="min-h-40"
                placeholder={tr('Tulis informasi yang ingin disampaikan ke siswa…', 'Write the information you want to share with students…')}
                maxLength={5000}
              />
            </Field>
            <label className="flex items-start gap-2 text-xs font-medium text-ink-600">
              <input type="checkbox" className="mt-0.5" checked={email} onChange={(e) => setEmail(e.target.checked)} />
              <span>
                {tr('Kirim juga lewat email', 'Also send by email')}
                <span className="block text-[11px] font-normal text-ink-400">
                  {tr('Email dikirim lewat antrean yang sama dengan struk & undangan.', 'Emails use the same outbox as receipts & invitations.')}
                </span>
              </span>
            </label>
            <Button
              className="w-full"
              disabled={create.isPending || title.trim().length < 2 || body.trim().length < 2}
              onClick={() => create.mutate()}
            >
              {create.isPending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              {tr('Kirim pengumuman', 'Send announcement')}
            </Button>
            {notice ? <Alert tone="success">{notice}</Alert> : null}
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">{tr('Riwayat pengumuman', 'Announcement history')}</h2>
          {list.isLoading ? (
            <Spinner label={tr('Memuat pengumuman…', 'Loading announcements…')} />
          ) : rows.length === 0 ? (
            <EmptyState
              title={tr('Belum ada pengumuman', 'No announcements yet')}
              description={tr('Pengumuman yang Anda kirim akan tercatat di sini.', 'Announcements you send will be listed here.')}
            />
          ) : (
            <div className="space-y-3">
              {rows.map((row) => (
                <article key={row.id} className="card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="text-sm font-bold">{row.title}</h3>
                    <span className="text-[11px] text-ink-400">{dateTime(row.createdAt)}</span>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-ink-600">{row.body}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Badge tone="blue">{row.recipients} {tr('penerima', 'recipients')}</Badge>
                    <Badge tone={row.emailsQueued ? 'green' : 'slate'}>
                      {row.emailsQueued ? `${row.emailsQueued} ${tr('email', 'emails')}` : tr('tanpa email', 'no email')}
                    </Badge>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </ResellerLayout>
  )
}
