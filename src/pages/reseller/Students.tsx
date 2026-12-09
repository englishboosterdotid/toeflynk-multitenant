import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Download, Loader2, Pencil, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Spinner, StatusBadge, Textarea } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime, idr, initials } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface Student {
  id: string
  name: string
  email: string
  phone: string | null
  status: string
  joinedAt: string
  attempts: number
  lastAttemptAt: string | null
  lifetimeSpendIdr: number
  paidOrders: number
  tags: string[]
  note: string
  source: string
  lastContactedAt: string | null
}

interface CrmForm {
  tags: string
  note: string
  source: string
}

export default function ResellerStudents() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Student | null>(null)
  const [form, setForm] = useState<CrmForm>({ tags: '', note: '', source: '' })
  const [markContacted, setMarkContacted] = useState(false)
  const [error, setError] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['reseller-students', slug],
    queryFn: () => api.get<{ students: Student[] }>(`/api/t/${slug}/admin/students`),
  })

  const save = useMutation({
    mutationFn: () =>
      api.patch(`/api/t/${slug}/admin/students/${editing?.id}/crm`, {
        tags: form.tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean)
          .slice(0, 12),
        note: form.note,
        source: form.source,
        ...(markContacted ? { lastContactedAt: new Date().toISOString() } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['reseller-students', slug] })
      setEditing(null)
      setError('')
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal menyimpan data peserta'),
  })

  const students = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const rows = data?.students ?? []
    if (!needle) return rows
    return rows.filter(
      (student) =>
        student.name.toLowerCase().includes(needle) ||
        student.email.toLowerCase().includes(needle) ||
        student.tags.some((tag) => tag.toLowerCase().includes(needle)),
    )
  }, [data, query])

  if (isLoading) return <Spinner label={t('common.loading')} />

  const openEditor = (student: Student) => {
    setEditing(student)
    setForm({ tags: student.tags.join(', '), note: student.note, source: student.source })
    setMarkContacted(false)
    setError('')
  }

  return (
    <ResellerLayout slug={slug} title={`${t('nav.students')} · ${slug}`} subtitle={`${students.length} peserta · CRM & riwayat belanja`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari nama, email, atau tag…" className="pl-9" />
        </div>
        <a href={`/api/t/${slug}/admin/students/export`} className="btn-ghost" download>
          <Download size={15} /> Ekspor CSV
        </a>
      </div>

      {students.length === 0 ? (
        <EmptyState title={t('reseller.noStudents')} description="Peserta akan muncul setelah mendaftar melalui halaman publik Anda." />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('common.name')}</th>
                <th>{t('reseller.attempts')}</th>
                <th>Total belanja</th>
                <th>Tag</th>
                <th>{t('common.status')}</th>
                <th>Terakhir</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {students.map((student) => (
                <tr key={student.id}>
                  <td>
                    <div className="flex items-center gap-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink-100 text-[11px] font-bold text-ink-600">
                        {initials(student.name)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{student.name}</span>
                        <span className="block truncate text-[11px] text-ink-500">{student.email}</span>
                      </span>
                    </div>
                  </td>
                  <td className="text-xs font-semibold">
                    {student.attempts}
                    <span className="block text-[10px] font-normal text-ink-400">{student.paidOrders} pesanan</span>
                  </td>
                  <td className="text-xs font-bold text-emerald-700">{idr(student.lifetimeSpendIdr)}</td>
                  <td>
                    <div className="flex max-w-40 flex-wrap gap-1">
                      {student.tags.slice(0, 2).map((tag) => (
                        <Badge key={tag} tone="blue">{tag}</Badge>
                      ))}
                      {student.tags.length > 2 ? <Badge tone="slate">+{student.tags.length - 2}</Badge> : null}
                      {student.tags.length === 0 ? <span className="text-[11px] text-ink-400">—</span> : null}
                    </div>
                  </td>
                  <td>
                    <StatusBadge status={student.status} label={student.status === 'active' ? t('common.active') : student.status} />
                  </td>
                  <td className="whitespace-nowrap text-xs text-ink-500">
                    {student.lastAttemptAt ? dateTime(student.lastAttemptAt) : '—'}
                  </td>
                  <td className="text-right">
                    <button
                      onClick={() => openEditor(student)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                    >
                      <Pencil size={13} /> Catatan
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`CRM · ${editing?.name ?? ''}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-ink-50 px-4 py-3 text-xs text-ink-600">
            <p><b>{editing?.email}</b></p>
            <p className="mt-1">
              Bergabung {editing?.joinedAt ? dateTime(editing.joinedAt) : '—'} · Total belanja{' '}
              <b>{idr(editing?.lifetimeSpendIdr ?? 0)}</b>
            </p>
            {editing?.lastContactedAt ? <p className="mt-1">Terakhir dihubungi {dateTime(editing.lastContactedAt)}</p> : null}
          </div>

          <Field label="Tag" hint="Pisahkan dengan koma. Maksimal 12 tag.">
            <Input value={form.tags} onChange={(e) => setForm((prev) => ({ ...prev, tags: e.target.value }))} placeholder=" alumni, prioritas, whatsapp" />
          </Field>
          <Field label="Sumber peserta">
            <Input value={form.source} onChange={(e) => setForm((prev) => ({ ...prev, source: e.target.value }))} placeholder="Instagram, referensi, iklan…" />
          </Field>
          <Field label="Catatan internal" hint="Hanya staf tenant yang melihat catatan ini.">
            <Textarea value={form.note} onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))} className="min-h-32" />
          </Field>
          <label className="flex items-center gap-2 text-xs font-semibold text-ink-600">
            <input type="checkbox" checked={markContacted} onChange={(e) => setMarkContacted(e.target.checked)} />
            Tandai sudah dihubungi hari ini
          </label>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>
    </ResellerLayout>
  )
}
