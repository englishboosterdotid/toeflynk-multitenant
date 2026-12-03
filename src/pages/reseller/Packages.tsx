import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Select, Spinner, Textarea } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { idr } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout, examLabel } from './ResellerLayout'

interface Pkg {
  id: string
  name: string
  examId: string
  examTitle: string
  examType: string
  description: string | null
  priceIdr: number
  durationDays: number
  attemptLimit: number
  featuresJson: string[]
  isActive: boolean
}

interface Offering {
  id: string
  title: string
  examType: string
  isActive: boolean
}

const empty = {
  name: '',
  examId: '',
  description: '',
  priceIdr: 75000,
  durationDays: 30,
  attemptLimit: 1,
  features: '1x simulasi penuh\nSkor otomatis\nSertifikat digital',
  isActive: true,
}

export default function ResellerPackages() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState(empty)

  const packages = useQuery({ queryKey: ['reseller-packages', slug], queryFn: () => api.get<{ packages: Pkg[] }>(`/api/t/${slug}/admin/packages`) })
  const exams = useQuery({ queryKey: ['reseller-exams', slug], queryFn: () => api.get<{ exams: Offering[] }>(`/api/t/${slug}/admin/exams`) })

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        name: form.name,
        examId: form.examId,
        description: form.description,
        priceIdr: Number(form.priceIdr),
        durationDays: Number(form.durationDays),
        attemptLimit: Number(form.attemptLimit),
        features: form.features.split('\n').map((f) => f.trim()).filter(Boolean),
        isActive: form.isActive,
      }
      return editing
        ? api.patch(`/api/t/${slug}/admin/packages/${editing}`, payload)
        : api.post(`/api/t/${slug}/admin/packages`, payload)
    },
    onSuccess: () => {
      setOpen(false)
      setEditing(null)
      setForm(empty)
      queryClient.invalidateQueries({ queryKey: ['reseller-packages', slug] })
    },
  })

  const toggle = useMutation({
    mutationFn: (pkg: Pkg) => api.patch(`/api/t/${slug}/admin/packages/${pkg.id}`, { isActive: !pkg.isActive }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reseller-packages', slug] }),
  })

  const list = packages.data?.packages ?? []
  const offerings = (exams.data?.exams ?? []).filter((e) => e.isActive)

  const openEdit = (pkg: Pkg) => {
    setEditing(pkg.id)
    setForm({
      name: pkg.name,
      examId: pkg.examId,
      description: pkg.description ?? '',
      priceIdr: pkg.priceIdr,
      durationDays: pkg.durationDays,
      attemptLimit: pkg.attemptLimit,
      features: pkg.featuresJson.join('\n'),
      isActive: pkg.isActive,
    })
    setOpen(true)
  }

  return (
    <ResellerLayout slug={slug} title={`${t('nav.packages')} · ${slug}`} subtitle={`${list.length} paket`}>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-ink-500">Harga dan masa aktif sepenuhnya Anda tentukan.</p>
        <Button onClick={() => { setEditing(null); setForm(empty); setOpen(true) }} disabled={!offerings.length}>
          <Plus size={16} /> {t('reseller.addPackage')}
        </Button>
      </div>

      {list.length === 0 ? (
        <EmptyState title={t('common.empty')} description="Buat program ujian terlebih dahulu, lalu tambahkan paket." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((pkg) => (
            <div key={pkg.id} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-brand-600">{examLabel(pkg.examType)}</p>
                  <p className="mt-1 text-sm font-bold">{pkg.name}</p>
                </div>
                <Badge tone={pkg.isActive ? 'green' : 'slate'}>{pkg.isActive ? t('common.active') : t('common.inactive')}</Badge>
              </div>
              <p className="mt-3 text-2xl font-extrabold">{idr(pkg.priceIdr)}</p>
              <p className="text-xs text-ink-500">{pkg.durationDays} hari · {pkg.attemptLimit} percobaan</p>
              <ul className="mt-3 flex-1 space-y-1 text-xs text-ink-600">
                {pkg.featuresJson.map((f, i) => <li key={i}>• {f}</li>)}
              </ul>
              <div className="mt-4 flex gap-2">
                <Button variant="ghost" className="flex-1 py-1.5 text-xs" onClick={() => openEdit(pkg)}>{t('common.edit')}</Button>
                <Button variant="ghost" className="flex-1 py-1.5 text-xs" onClick={() => toggle.mutate(pkg)}>
                  {pkg.isActive ? t('common.inactive') : t('common.activate')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? t('common.edit') : t('reseller.addPackage')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button disabled={!form.name || !form.examId || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? t('common.loading') : t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('reseller.packageName')}>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="TOEFL ITP — 3 Percobaan" />
          </Field>
          <Field label={t('reseller.exam')}>
            <Select value={form.examId} onChange={(e) => setForm({ ...form, examId: e.target.value })}>
              <option value="">—</option>
              {offerings.map((exam) => (
                <option key={exam.id} value={exam.id}>{exam.title} · {examLabel(exam.examType)}</option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('common.price')}>
              <Input type="number" value={form.priceIdr} onChange={(e) => setForm({ ...form, priceIdr: Number(e.target.value) })} />
            </Field>
            <Field label={t('reseller.durationDays')}>
              <Input type="number" value={form.durationDays} onChange={(e) => setForm({ ...form, durationDays: Number(e.target.value) })} />
            </Field>
            <Field label={t('reseller.attemptLimit')}>
              <Input type="number" value={form.attemptLimit} onChange={(e) => setForm({ ...form, attemptLimit: Number(e.target.value) })} />
            </Field>
          </div>
          <Field label={t('reseller.features')}>
            <Textarea value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} />
          </Field>
          <Field label="Deskripsi">
            <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
            {t('common.active')}
          </label>
          {save.error ? <Alert tone="error">{save.error instanceof ApiError ? save.error.message : 'Gagal menyimpan'}</Alert> : null}
        </div>
      </Modal>
    </ResellerLayout>
  )
}
