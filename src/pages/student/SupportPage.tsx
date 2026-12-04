import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, CheckCircle2, Plus } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Badge, Button, EmptyState, Field, Input, Spinner, Textarea } from '../../components/ui'
import { api } from '../../lib/api'
import { StudentShell } from '../../layouts/StudentShell'

interface Ticket {
  id: string
  subject: string
  category: string
  status: string
  createdAt: string
  updatedAt: string
}
interface Message {
  id: string
  authorRole: string
  body: string
  createdAt: string
}
interface Notification {
  id: string
  type: string
  title: string
  body: string
  href: string | null
  readAt: string | null
  createdAt: string
}

export default function StudentSupport() {
  const { slug = '' } = useParams()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ subject: '', category: 'umum', message: '' })
  const [selected, setSelected] = useState<string | null>(null)
  const [reply, setReply] = useState('')

  const tickets = useQuery({ queryKey: ['student-support', slug], queryFn: () => api.get<{ tickets: Ticket[] }>(`/api/t/${slug}/student/support`) })
  const notes = useQuery({
    queryKey: ['student-notifications', slug],
    queryFn: () => api.get<{ notifications: Notification[]; unread: number }>(`/api/t/${slug}/student/notifications`),
  })
  const detail = useQuery({
    queryKey: ['student-support-detail', slug, selected],
    queryFn: () => api.get<{ ticket: Ticket; messages: Message[] }>(`/api/t/${slug}/student/support/${selected}`),
    enabled: Boolean(selected),
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['student-support', slug] })
    queryClient.invalidateQueries({ queryKey: ['student-support-detail', slug, selected] })
  }
  const create = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/student/support`, form),
    onSuccess: () => { setOpen(false); setForm({ subject: '', category: 'umum', message: '' }); refresh() },
  })
  const replyMutation = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/student/support/${selected}/reply`, { body: reply }),
    onSuccess: () => { setReply(''); refresh() },
  })
  const read = useMutation({
    mutationFn: (id: string) => api.post(`/api/t/${slug}/student/notifications/${id}/read`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['student-notifications', slug] }),
  })

  return (
    <StudentShell slug={slug} title="Bantuan">
      <section>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-ink-900">Pusat bantuan</h2>
            <p className="mt-1 text-sm text-ink-500">Kirim pertanyaan atau lihat notifikasi akun Anda.</p>
          </div>
          <Button onClick={() => setOpen(true)}><Plus size={16} /> Buat tiket</Button>
        </div>

        {notes.data?.notifications.length ? (
          <div className="mt-5">
            <h3 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-ink-500">
              <Bell size={14} /> Notifikasi {notes.data.unread ? <Badge tone="blue">{notes.data.unread} baru</Badge> : null}
            </h3>
            <ul className="space-y-2">
              {notes.data.notifications.slice(0, 5).map((note) => (
                <li key={note.id} className={`flex items-start gap-3 rounded-xl border p-3 text-xs ${note.readAt ? 'border-ink-200 bg-white' : 'border-brand-200 bg-brand-50'}`}>
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-brand-600" />
                  <div className="flex-1">
                    <p className="font-bold">{note.title}</p>
                    <p className="text-ink-600">{note.body}</p>
                  </div>
                  {!note.readAt ? (
                    <button className="text-[11px] font-semibold text-brand-600" onClick={() => read.mutate(note.id)}>Tandai dibaca</button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-6 grid gap-5 lg:grid-cols-[300px_1fr]">
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">Tiket saya</h3>
            {tickets.data?.tickets.length ? (
              <ul className="space-y-2">
                {tickets.data.tickets.map((ticket) => (
                  <li key={ticket.id}>
                    <button
                      className={`w-full rounded-xl border p-3 text-left ${selected === ticket.id ? 'border-brand-400 bg-brand-50' : 'border-ink-200 bg-white'}`}
                      onClick={() => setSelected(ticket.id)}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold">{ticket.subject}</span>
                        <Badge tone={ticket.status === 'closed' ? 'slate' : 'amber'}>{ticket.status}</Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-ink-400">{new Date(ticket.updatedAt).toLocaleDateString('id-ID')}</p>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <EmptyState title="Belum ada tiket" description="Buat tiket jika Anda butuh bantuan." />}
          </div>
          <div className="card p-5">
            {detail.data ? (
              <>
                <h3 className="text-sm font-bold">{detail.data.ticket.subject}</h3>
                <div className="max-h-80 space-y-3 overflow-y-auto py-4">
                  {detail.data.messages.map((message) => (
                    <div key={message.id} className={`max-w-[85%] rounded-xl px-3 py-2 text-xs ${message.authorRole === 'student' ? 'ml-auto bg-brand-50' : 'bg-ink-100'}`}>
                      <p className="mb-1 font-semibold text-ink-500">{message.authorRole === 'student' ? 'Anda' : 'Dukungan'}</p>
                      <p className="whitespace-pre-wrap">{message.body}</p>
                    </div>
                  ))}
                </div>
                {detail.data.ticket.status !== 'closed' ? (
                  <>
                    <Textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={3} placeholder="Tulis pesan…" />
                    <Button className="mt-2" disabled={!reply.trim() || replyMutation.isPending} onClick={() => replyMutation.mutate()}>Kirim</Button>
                  </>
                ) : <p className="text-xs text-ink-400">Tiket ini sudah ditutup.</p>}
              </>
            ) : <p className="text-sm text-ink-500">Pilih tiket untuk melihat percakapan.</p>}
          </div>
        </div>
      </section>

      {open ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink-900/40 px-4" onClick={() => setOpen(false)}>
          <div className="card w-full max-w-lg p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold">Buat tiket bantuan</h3>
            <div className="mt-4 space-y-3">
              <Field label="Subjek"><Input value={form.subject} onChange={(e) => setForm((p) => ({ ...p, subject: e.target.value }))} placeholder="Misal: belum bisa mengakses ujian" /></Field>
              <Field label="Kategori">
                <select className="input" value={form.category} onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}>
                  <option value="umum">Umum</option><option value="pembayaran">Pembayaran</option><option value="ujian">Ujian</option><option value="sertifikat">Sertifikat</option>
                </select>
              </Field>
              <Field label="Pesan"><Textarea value={form.message} onChange={(e) => setForm((p) => ({ ...p, message: e.target.value }))} rows={4} /></Field>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setOpen(false)}>Batal</Button>
                <Button disabled={create.isPending || !form.subject.trim() || !form.message.trim()} onClick={() => create.mutate()}>Kirim tiket</Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </StudentShell>
  )
}
