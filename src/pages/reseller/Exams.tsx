import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, KeyRound, Plus, Settings2, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Select, Spinner, StatusBadge } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout, examLabel } from './ResellerLayout'

interface ExamSettings {
  maxViolations?: number
  blockCopy?: boolean
  blockPaste?: boolean
  blockContextMenu?: boolean
  maxConcurrent?: number
  passingScore?: number
  autoRetake?: boolean
  lockDevice?: boolean
}

interface Offering {
  id: string
  title: string
  description: string | null
  examType: string
  templateName: string
  templateVersion: number
  isActive: boolean
  scheduleStart: string | null
  scheduleEnd: string | null
  accessToken: string | null
  settingsJson: ExamSettings | null
  createdAt: string
}

interface Template {
  id: string
  examType: string
  name: string
  version: number
  status: string
}

interface EditForm {
  title: string
  description: string
  scheduleStart: string
  scheduleEnd: string
  accessToken: string
  maxViolations: string
  blockCopy: boolean
  blockPaste: boolean
  blockContextMenu: boolean
  maxConcurrent: string
  passingScore: string
  autoRetake: boolean
  lockDevice: boolean
}

function toLocalInput(value: string | null | undefined) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function fromLocalInput(value: string) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function scheduleLabel(exam: Offering) {
  const start = exam.scheduleStart ? dateTime(exam.scheduleStart) : null
  const end = exam.scheduleEnd ? dateTime(exam.scheduleEnd) : null
  if (start && end) return `${start} – ${end}`
  if (start) return `Mulai ${start}`
  if (end) return `Sampai ${end}`
  return 'Kapan saja'
}

export default function ResellerExams() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ templateVersionId: '', title: '', description: '' })
  const [editing, setEditing] = useState<Offering | null>(null)
  const [editForm, setEditForm] = useState<EditForm | null>(null)
  const [editError, setEditError] = useState('')

  const exams = useQuery({ queryKey: ['reseller-exams', slug], queryFn: () => api.get<{ exams: Offering[] }>(`/api/t/${slug}/admin/exams`) })
  const templates = useQuery({ queryKey: ['reseller-templates'], queryFn: () => api.get<{ templates: Template[] }>(`/api/t/${slug}/admin/templates`) })

  const create = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/admin/exams`, form),
    onSuccess: () => {
      setOpen(false)
      setForm({ templateVersionId: '', title: '', description: '' })
      queryClient.invalidateQueries({ queryKey: ['reseller-exams', slug] })
    },
  })

  const toggle = useMutation({
    mutationFn: (exam: Offering) => api.patch(`/api/t/${slug}/admin/exams/${exam.id}`, { isActive: !exam.isActive }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reseller-exams', slug] }),
  })

  const update = useMutation({
    mutationFn: () => {
      if (!editing || !editForm) throw new Error('Tidak ada ujian yang dipilih')
      return api.patch(`/api/t/${slug}/admin/exams/${editing.id}`, {
        title: editForm.title,
        description: editForm.description,
        scheduleStart: fromLocalInput(editForm.scheduleStart),
        scheduleEnd: fromLocalInput(editForm.scheduleEnd),
        accessToken: editForm.accessToken.trim() ? editForm.accessToken.trim().toUpperCase() : null,
        settings: {
          maxViolations: Number(editForm.maxViolations) || 5,
          blockCopy: editForm.blockCopy,
          blockPaste: editForm.blockPaste,
          blockContextMenu: editForm.blockContextMenu,
          maxConcurrent: Number(editForm.maxConcurrent) || 0,
          passingScore: Number(editForm.passingScore) || 0,
          autoRetake: editForm.autoRetake,
          lockDevice: editForm.lockDevice,
        },
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reseller-exams', slug] })
      setEditing(null)
      setEditForm(null)
      setEditError('')
    },
    onError: (err) => setEditError(err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan ujian'),
  })

  const openSettings = (exam: Offering) => {
    setEditing(exam)
    setEditError('')
    setEditForm({
      title: exam.title,
      description: exam.description ?? '',
      scheduleStart: toLocalInput(exam.scheduleStart),
      scheduleEnd: toLocalInput(exam.scheduleEnd),
      accessToken: exam.accessToken ?? '',
      maxViolations: String(exam.settingsJson?.maxViolations ?? 5),
      blockCopy: exam.settingsJson?.blockCopy ?? true,
      blockPaste: exam.settingsJson?.blockPaste ?? true,
      blockContextMenu: exam.settingsJson?.blockContextMenu ?? true,
      maxConcurrent: String(exam.settingsJson?.maxConcurrent ?? 0),
      passingScore: String(exam.settingsJson?.passingScore ?? 0),
      autoRetake: exam.settingsJson?.autoRetake ?? false,
      lockDevice: exam.settingsJson?.lockDevice ?? false,
    })
  }

  const list = exams.data?.exams ?? []

  return (
    <ResellerLayout slug={slug} title={`${t('nav.exams')} · ${slug}`} subtitle={t('reseller.offering')}>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-ink-500">Struktur ujian dikelola admin platform. Anda hanya memilih template resmi.</p>
        <Button onClick={() => setOpen(true)}><Plus size={16} /> {t('reseller.addOffering')}</Button>
      </div>

      {list.length === 0 ? (
        <EmptyState title={t('common.empty')} description="Aktifkan program ujian untuk mulai menjual paket." action={<Button onClick={() => setOpen(true)}>{t('reseller.addOffering')}</Button>} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('reseller.title')}</th>
                <th>{t('reseller.template')}</th>
                <th>Jadwal & token</th>
                <th>Anti-cheat</th>
                <th>{t('common.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((exam) => (
                <tr key={exam.id}>
                  <td>
                    <p className="font-semibold">{exam.title}</p>
                    <p className="text-xs text-ink-400">{examLabel(exam.examType)} · dibuat {dateTime(exam.createdAt)}</p>
                  </td>
                  <td className="text-sm">
                    {exam.templateName}
                    <span className="ml-1 text-xs text-ink-400">v{exam.templateVersion}</span>
                  </td>
                  <td className="text-xs text-ink-600">
                    <span className="flex items-center gap-1.5">
                      <CalendarClock size={13} className="shrink-0 text-ink-400" />
                      {scheduleLabel(exam)}
                    </span>
                    {exam.accessToken ? (
                      <span className="mt-1 inline-flex items-center gap-1.5">
                        <KeyRound size={12} className="text-amber-600" />
                        <span className="font-mono font-bold text-ink-800">{exam.accessToken}</span>
                      </span>
                    ) : (
                      <span className="mt-1 block text-[11px] text-ink-400">Tanpa token</span>
                    )}
                  </td>
                  <td className="text-xs text-ink-600">
                    <span className="flex items-center gap-1.5">
                      <ShieldAlert size={13} className="shrink-0 text-ink-400" />
                      Maks. {exam.settingsJson?.maxViolations ?? 5}× pelanggaran major
                    </span>
                    <span className="mt-1 block text-[11px] text-ink-400">
                      {[
                        exam.settingsJson?.blockCopy === false ? 'salin bebas' : 'salin diblokir',
                        exam.settingsJson?.blockPaste === false ? 'tempel bebas' : 'tempel diblokir',
                        exam.settingsJson?.blockContextMenu === false ? 'klik kanan bebas' : 'klik kanan diblokir',
                      ].join(' · ')}
                    </span>
                  </td>
                  <td>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={exam.isActive ? 'active' : 'inactive'} label={exam.isActive ? t('common.active') : t('common.inactive')} />
                      {exam.scheduleEnd && new Date(exam.scheduleEnd) < new Date() ? <Badge tone="slate">Berakhir</Badge> : null}
                    </div>
                  </td>
                  <td className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => openSettings(exam)}>
                        <Settings2 size={13} /> Atur
                      </Button>
                      <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => toggle.mutate(exam)}>
                        {exam.isActive ? t('common.inactive') : t('common.activate')}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('reseller.addOffering')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button disabled={!form.templateVersionId || !form.title || create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? t('common.loading') : t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('reseller.chooseTemplate')}>
            <Select value={form.templateVersionId} onChange={(e) => setForm({ ...form, templateVersionId: e.target.value })}>
              <option value="">—</option>
              {(templates.data?.templates ?? []).map((template) => (
                <option key={template.id} value={template.id}>
                  {examLabel(template.examType)} · {template.name} (v{template.version})
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('reseller.title')}>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="TOEFL ITP Simulation Test" />
          </Field>
          <Field label="Deskripsi">
            <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          {create.error ? <Alert tone="error">{create.error instanceof ApiError ? create.error.message : 'Gagal menyimpan'}</Alert> : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(editing && editForm)}
        onClose={() => { setEditing(null); setEditForm(null) }}
        title={`Pengaturan ujian · ${editing?.title ?? ''}`}
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => { setEditing(null); setEditForm(null) }}>{t('common.cancel')}</Button>
            <Button disabled={!editForm?.title || update.isPending} onClick={() => update.mutate()}>
              {update.isPending ? t('common.loading') : t('common.save')}
            </Button>
          </>
        }
      >
        {editForm ? (
          <div className="space-y-4">
            {editError ? <Alert tone="error">{editError}</Alert> : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('reseller.title')}>
                <Input value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} />
              </Field>
              <Field label="Deskripsi">
                <Input value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
              </Field>
            </div>

            <div className="rounded-xl border border-ink-100 p-4">
              <p className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-500">
                <CalendarClock size={14} /> Jadwal ujian
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Mulai dibuka" hint="Kosongkan bila tanpa batas awal.">
                  <Input type="datetime-local" value={editForm.scheduleStart} onChange={(e) => setEditForm({ ...editForm, scheduleStart: e.target.value })} />
                </Field>
                <Field label="Ditutup" hint="Kosongkan bila tanpa batas akhir.">
                  <Input type="datetime-local" value={editForm.scheduleEnd} onChange={(e) => setEditForm({ ...editForm, scheduleEnd: e.target.value })} />
                </Field>
              </div>
              <p className="mt-2 text-[11px] text-ink-400">
                Peserta hanya bisa memulai ujian baru di dalam jendela ini. Attempt yang sedang berjalan tetap bisa diselesaikan sampai waktunya habis.
              </p>
            </div>

            <div className="rounded-xl border border-ink-100 p-4">
              <p className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-500">
                <KeyRound size={14} /> Token ujian
              </p>
              <Field label="Token akses" hint="Opsional. Peserta wajib mengetik token ini sebelum mulai. Kosongkan untuk menonaktifkan.">
                <Input
                  value={editForm.accessToken}
                  onChange={(e) => setEditForm({ ...editForm, accessToken: e.target.value.toUpperCase() })}
                  placeholder="Misal: ITP-2026A"
                  maxLength={40}
                  className="font-mono uppercase"
                />
              </Field>
            </div>

            <div className="rounded-xl border border-ink-100 p-4">
              <p className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-500">
                <ShieldAlert size={14} /> Kebijakan anti-cheat
              </p>
              <Field label="Batas pelanggaran major" hint="1–20. Setelah mencapai batas, attempt ditandai dan dikumpulkan otomatis.">
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={editForm.maxViolations}
                  onChange={(e) => setEditForm({ ...editForm, maxViolations: e.target.value })}
                  className="w-28"
                />
              </Field>
              <div className="mt-3 space-y-2 text-xs font-medium text-ink-600">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editForm.blockCopy} onChange={(e) => setEditForm({ ...editForm, blockCopy: e.target.checked })} />
                  Blokir salin teks (copy)
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editForm.blockPaste} onChange={(e) => setEditForm({ ...editForm, blockPaste: e.target.checked })} />
                  Blokir tempel teks (paste)
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editForm.blockContextMenu} onChange={(e) => setEditForm({ ...editForm, blockContextMenu: e.target.checked })} />
                  Blokir klik kanan (context menu)
                </label>
              </div>
            </div>

            <div className="rounded-xl border border-ink-100 p-4">
              <p className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-500">
                <CalendarClock size={14} /> Ruang tunggu, KKM & perangkat
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Batas peserta bersamaan" hint="0 = tanpa batas. Bila penuh, peserta masuk ruang tunggu dan dicoba otomatis.">
                  <Input
                    type="number"
                    min={0}
                    max={10000}
                    value={editForm.maxConcurrent}
                    onChange={(e) => setEditForm({ ...editForm, maxConcurrent: e.target.value })}
                    className="w-28"
                  />
                </Field>
                <Field label="KKM (nilai lulus)" hint="0 = tanpa KKM. IELTS memakai skala band × 10 (mis. 60 = band 6.0).">
                  <Input
                    type="number"
                    min={0}
                    max={1000}
                    value={editForm.passingScore}
                    onChange={(e) => setEditForm({ ...editForm, passingScore: e.target.value })}
                    className="w-28"
                  />
                </Field>
              </div>
              <div className="mt-3 space-y-2 text-xs font-medium text-ink-600">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editForm.autoRetake} onChange={(e) => setEditForm({ ...editForm, autoRetake: e.target.checked })} />
                  Tawarkan ulangi ujian otomatis saat nilai di bawah KKM (selama kuota tersisa)
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editForm.lockDevice} onChange={(e) => setEditForm({ ...editForm, lockDevice: e.target.checked })} />
                  Kunci ujian ke perangkat pertama (pengawas dapat mereset perangkat)
                </label>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </ResellerLayout>
  )
}
