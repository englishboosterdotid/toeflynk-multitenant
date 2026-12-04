import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Badge, Button, EmptyState, Field, Spinner, Textarea } from '../../components/ui'
import { api } from '../../lib/api'
import { ResellerLayout } from './ResellerLayout'

interface Ticket {
  id: string
  subject: string
  category: string
  status: string
  studentName: string
  studentEmail: string
  messageCount: number
  updatedAt: string
}
interface Message {
  id: string
  authorRole: string
  authorId: string
  body: string
  createdAt: string
}

export default function ResellerSupport() {
  const { slug = '' } = useParams()
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<string | null>(null)
  const [reply, setReply] = useState('')

  const tickets = useQuery({ queryKey: ['reseller-support', slug], queryFn: () => api.get<{ tickets: Ticket[] }>(`/api/t/${slug}/admin/support`) })
  const detail = useQuery({
    queryKey: ['reseller-support-detail', slug, selected],
    queryFn: () => api.get<{ ticket: Ticket; messages: Message[] }>(`/api/t/${slug}/admin/support/${selected}`),
    enabled: Boolean(selected),
  })

  const send = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/admin/support/${selected}/reply`, { body: reply }),
    onSuccess: () => {
      setReply('')
      queryClient.invalidateQueries({ queryKey: ['reseller-support-detail', slug, selected] })
      queryClient.invalidateQueries({ queryKey: ['reseller-support', slug] })
    },
  })
  const close = useMutation({
    mutationFn: (id: string) => api.patch(`/api/t/${slug}/admin/support/${id}`, { status: 'closed' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reseller-support', slug] }),
  })

  return (
    <ResellerLayout slug={slug} title="Dukungan" subtitle="Pertanyaan dan masalah dari siswa Anda.">
      {tickets.isLoading ? <Spinner label="Memuat tiket…" /> : null}
      {tickets.data?.tickets.length ? (
        <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
          <ul className="space-y-2">
            {tickets.data.tickets.map((ticket) => (
              <li key={ticket.id}>
                <button
                  className={`w-full rounded-xl border p-3 text-left ${selected === ticket.id ? 'border-brand-400 bg-brand-50' : 'border-ink-200 bg-white'}`}
                  onClick={() => setSelected(ticket.id)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold">{ticket.subject}</span>
                    <Badge tone={ticket.status === 'closed' ? 'slate' : ticket.status === 'answered' ? 'blue' : 'amber'}>{ticket.status}</Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-ink-500">{ticket.studentName} · {ticket.messageCount} pesan</p>
                </button>
              </li>
            ))}
          </ul>
          <div className="card p-5">
            {detail.isLoading ? <Spinner label="Memuat percakapan…" /> : null}
            {detail.data ? (
              <>
                <div className="flex items-center justify-between gap-3 border-b border-ink-100 pb-3">
                  <div>
                    <h2 className="text-sm font-bold">{detail.data.ticket.subject}</h2>
                    <p className="text-[11px] text-ink-400">{detail.data.ticket.studentEmail} · {detail.data.ticket.category}</p>
                  </div>
                  <Button variant="ghost" className="text-xs" onClick={() => close.mutate(detail.data.ticket.id)}>Tutup tiket</Button>
                </div>
                <div className="max-h-96 space-y-3 overflow-y-auto py-4">
                  {detail.data.messages.map((message) => (
                    <div key={message.id} className={`max-w-[85%] rounded-xl px-3 py-2 text-xs ${message.authorRole === 'student' ? 'bg-ink-100' : 'ml-auto bg-brand-50'}`}>
                      <p className="mb-1 font-semibold text-ink-500">{message.authorRole === 'student' ? 'Siswa' : 'Dukungan'}</p>
                      <p className="whitespace-pre-wrap">{message.body}</p>
                    </div>
                  ))}
                </div>
                <Field label="Balasan">
                  <Textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={4} placeholder="Tulis balasan…" />
                </Field>
                <Button className="mt-3" disabled={!reply.trim() || send.isPending} onClick={() => send.mutate()}>
                  {send.isPending ? 'Mengirim…' : 'Kirim balasan'}
                </Button>
              </>
            ) : <p className="text-sm text-ink-500">Pilih tiket untuk melihat percakapan.</p>}
          </div>
        </div>
      ) : tickets.isLoading ? null : (
        <EmptyState title="Belum ada tiket" description="Pertanyaan siswa akan muncul di sini." />
      )}
    </ResellerLayout>
  )
}
