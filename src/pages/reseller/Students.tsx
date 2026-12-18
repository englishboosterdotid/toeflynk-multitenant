import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  CheckCircle2,
  Download,
  FileDown,
  KeyRound,
  Loader2,
  Pencil,
  Search,
  Upload,
  UserPlus,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Select, Spinner, StatusBadge, Textarea } from '../../components/ui'
import { api } from '../../lib/api'
import { dateOnly, dateTime, idr, initials } from '../../lib/format'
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

interface PackageOption {
  id: string
  name: string
  examTitle: string
  durationDays: number
  attemptLimit: number
}

interface EntitlementRow {
  id: string
  packageName: string
  examType: string
  attemptsTotal: number
  attemptsUsed: number
  expiresAt: string
  status: string
}

interface ImportIssue {
  line: number
  message: string
}

interface ImportResult {
  ok: boolean
  dryRun: boolean
  total: number
  valid: number
  created: number
  existing: number
  grants: number
  errors: ImportIssue[]
  preview: {
    line: number
    name: string
    email: string
    packageName: string | null
    durationDays: number | null
    attemptLimit: number | null
    existing: boolean
  }[]
}

interface CrmForm {
  tags: string
  note: string
  source: string
}

const emptyAddForm = {
  name: '',
  email: '',
  phone: '',
  packageId: '',
  durationDays: '',
  attemptLimit: '',
  note: '',
}

const emptyAccessForm = {
  packageId: '',
  durationDays: '',
  attemptLimit: '',
  note: '',
}

const optionalNumber = (value: string) => (value.trim() ? Number(value) : null)

export default function ResellerStudents() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<Student | null>(null)
  const [form, setForm] = useState<CrmForm>({ tags: '', note: '', source: '' })
  const [markContacted, setMarkContacted] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Tambah peserta manual
  const [addOpen, setAddOpen] = useState(false)
  const [addForm, setAddForm] = useState(emptyAddForm)
  const [addError, setAddError] = useState('')

  // Beri akses manual
  const [accessStudent, setAccessStudent] = useState<Student | null>(null)
  const [accessForm, setAccessForm] = useState(emptyAccessForm)
  const [accessError, setAccessError] = useState('')

  // Impor CSV
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importCsv, setImportCsv] = useState('')
  const [importFileName, setImportFileName] = useState('')
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [importError, setImportError] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [query])

  const { data, isLoading } = useQuery({
    queryKey: ['reseller-students', slug, debouncedQuery, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '50' })
      if (debouncedQuery) params.set('q', debouncedQuery)
      return api.get<{ students: Student[]; total: number; page: number; limit: number }>(
        `/api/t/${slug}/admin/students?${params.toString()}`,
      )
    },
  })

  const packages = useQuery({
    queryKey: ['reseller-packages', slug],
    queryFn: () => api.get<{ packages: PackageOption[] }>(`/api/t/${slug}/admin/packages`),
  })
  const packageList = packages.data?.packages ?? []

  const entitlements = useQuery({
    queryKey: ['student-entitlements', slug, accessStudent?.id],
    queryFn: () =>
      api.get<{ entitlements: EntitlementRow[] }>(`/api/t/${slug}/admin/students/${accessStudent?.id}/entitlements`),
    enabled: Boolean(accessStudent),
  })

  const invalidateStudents = () => queryClient.invalidateQueries({ queryKey: ['reseller-students', slug] })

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
      void invalidateStudents()
      setEditing(null)
      setError('')
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal menyimpan data peserta'),
  })

  const addStudent = useMutation({
    mutationFn: () =>
      api.post<{ created: boolean; student: { name: string } }>(`/api/t/${slug}/admin/students`, {
        name: addForm.name,
        email: addForm.email,
        phone: addForm.phone || undefined,
        packageId: addForm.packageId || undefined,
        durationDays: optionalNumber(addForm.durationDays),
        attemptLimit: optionalNumber(addForm.attemptLimit),
        note: addForm.note || undefined,
      }),
    onSuccess: (result) => {
      void invalidateStudents()
      setAddOpen(false)
      setAddForm(emptyAddForm)
      setAddError('')
      setNotice(
        result.created
          ? `Peserta ${result.student.name} ditambahkan. Tautan pembuatan kata sandi dikirim ke emailnya.`
          : `Email sudah terdaftar — peserta ${result.student.name} langsung ditambahkan ke tenant ini.`,
      )
    },
    onError: (err) => setAddError(err instanceof Error ? err.message : 'Gagal menambahkan peserta'),
  })

  const manageEntitlement = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'extend' | 'reset' | 'revoke' }) =>
      api.patch(`/api/t/${slug}/admin/entitlements/${id}`, { action, ...(action === 'extend' ? { days: 30 } : {}) }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['student-entitlements', slug, accessStudent?.id] })
      setNotice(
        variables.action === 'extend'
          ? `Masa berlaku paket diperpanjang 30 hari untuk ${accessStudent?.name ?? 'peserta'}.`
          : variables.action === 'reset'
            ? `Kuota percobaan direset untuk ${accessStudent?.name ?? 'peserta'}.`
            : `Akses paket dicabut dari ${accessStudent?.name ?? 'peserta'}.`,
      )
    },
    onError: (err) => setAccessError(err instanceof Error ? err.message : 'Gagal mengubah akses'),
  })

  const grantAccess = useMutation({
    mutationFn: () =>
      api.post(`/api/t/${slug}/admin/students/${accessStudent?.id}/entitlements`, {
        packageId: accessForm.packageId,
        durationDays: optionalNumber(accessForm.durationDays),
        attemptLimit: optionalNumber(accessForm.attemptLimit),
        note: accessForm.note || undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['student-entitlements', slug, accessStudent?.id] })
      void invalidateStudents()
      setAccessForm(emptyAccessForm)
      setAccessError('')
      setNotice(`Akses paket diberikan ke ${accessStudent?.name ?? 'peserta'}.`)
    },
    onError: (err) => setAccessError(err instanceof Error ? err.message : 'Gagal memberi akses'),
  })

  const previewImport = useMutation({
    mutationFn: () =>
      api.post<ImportResult>(`/api/t/${slug}/admin/students/import`, { csv: importCsv, dryRun: true }),
    onSuccess: (result) => {
      setImportResult(result)
      setImportError('')
    },
    onError: (err) => setImportError(err instanceof Error ? err.message : 'Gagal memvalidasi file'),
  })

  const applyImport = useMutation({
    mutationFn: () =>
      api.post<ImportResult>(`/api/t/${slug}/admin/students/import`, { csv: importCsv, dryRun: false }),
    onSuccess: (result) => {
      setImportResult(result)
      setImportError('')
      void invalidateStudents()
    },
    onError: (err) => setImportError(err instanceof Error ? err.message : 'Gagal mengimpor peserta'),
  })

  const students = useMemo(() => data?.students ?? [], [data])
  const total = data?.total ?? students.length
  const totalPages = Math.max(1, Math.ceil(total / 50))

  if (isLoading) return <Spinner label={t('common.loading')} />

  const openEditor = (student: Student) => {
    setEditing(student)
    setForm({ tags: student.tags.join(', '), note: student.note, source: student.source })
    setMarkContacted(false)
    setError('')
  }

  const openAccess = (student: Student) => {
    setAccessStudent(student)
    setAccessForm(emptyAccessForm)
    setAccessError('')
  }

  const openAdd = () => {
    setAddForm(emptyAddForm)
    setAddError('')
    setAddOpen(true)
  }

  const openImport = () => {
    setImportCsv('')
    setImportFileName('')
    setImportResult(null)
    setImportError('')
    setImportOpen(true)
  }

  const pickFile = async (file: File | undefined) => {
    if (!file) return
    const text = await file.text()
    setImportCsv(text)
    setImportFileName(file.name)
    setImportResult(null)
    setImportError('')
  }

  const selectedPackage = packageList.find((pkg) => pkg.id === addForm.packageId)

  return (
    <ResellerLayout slug={slug} title={`${t('nav.students')} · ${slug}`} subtitle={`${total} peserta · CRM & riwayat belanja`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari nama, email, atau tag…" className="pl-9" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={openAdd}>
            <UserPlus size={15} /> Tambah peserta
          </Button>
          <Button variant="soft" onClick={openImport}>
            <Upload size={15} /> Impor CSV
          </Button>
          <a
            href={`/api/t/${slug}/admin/students/export${debouncedQuery ? `?q=${encodeURIComponent(debouncedQuery)}` : ''}`}
            className="btn-ghost"
            download
          >
            <Download size={15} /> Ekspor CSV
          </a>
        </div>
      </div>

      {notice ? (
        <div className="mb-4">
          <Alert tone="success">{notice}</Alert>
        </div>
      ) : null}

      {students.length === 0 ? (
        <EmptyState
          title={t('reseller.noStudents')}
          description="Peserta akan muncul setelah mendaftar, ditambahkan manual, atau diimpor dari CSV."
          action={
            <Button onClick={openAdd}>
              <UserPlus size={15} /> Tambah peserta
            </Button>
          }
        />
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
                    <div className="flex items-center justify-end gap-3">
                      <button
                        onClick={() => openAccess(student)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                      >
                        <KeyRound size={13} /> Akses
                      </button>
                      <button
                        onClick={() => openEditor(student)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:underline"
                      >
                        <Pencil size={13} /> Catatan
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 50 ? (
        <div className="mt-4 flex items-center justify-between gap-3 text-xs text-ink-500">
          <span>
            Menampilkan {(page - 1) * 50 + 1}–{Math.min(page * 50, total)} dari {total} peserta
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              Sebelumnya
            </Button>
            <span className="font-semibold text-ink-600">
              {page} / {totalPages}
            </span>
            <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
              Berikutnya
            </Button>
          </div>
        </div>
      ) : null}

      {/* Tambah peserta */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Tambah peserta"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() => addStudent.mutate()}
              disabled={addStudent.isPending || addForm.name.trim().length < 2 || !addForm.email.trim()}
            >
              {addStudent.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {addError ? <Alert tone="error">{addError}</Alert> : null}
          <p className="text-xs text-ink-500">
            Akun baru akan menerima email untuk membuat kata sandi. Jika email sudah terdaftar, peserta langsung ditambahkan ke tenant ini.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nama lengkap">
              <Input value={addForm.name} onChange={(e) => setAddForm((prev) => ({ ...prev, name: e.target.value }))} placeholder="Budi Santoso" />
            </Field>
            <Field label="Email">
              <Input type="email" value={addForm.email} onChange={(e) => setAddForm((prev) => ({ ...prev, email: e.target.value }))} placeholder="budi@email.com" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Telepon / WhatsApp">
              <Input value={addForm.phone} onChange={(e) => setAddForm((prev) => ({ ...prev, phone: e.target.value }))} placeholder="0812…" />
            </Field>
            <Field label="Beri akses paket" hint="Opsional — bisa diberikan nanti.">
              <Select value={addForm.packageId} onChange={(e) => setAddForm((prev) => ({ ...prev, packageId: e.target.value }))}>
                <option value="">— Tanpa paket —</option>
                {packageList.map((pkg) => (
                  <option key={pkg.id} value={pkg.id}>
                    {pkg.name} · {pkg.examTitle}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {addForm.packageId ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Masa berlaku (hari)"
                hint={selectedPackage ? `Kosongkan = ikut paket (${selectedPackage.durationDays} hari)` : undefined}
              >
                <Input type="number" min={1} value={addForm.durationDays} onChange={(e) => setAddForm((prev) => ({ ...prev, durationDays: e.target.value }))} placeholder={selectedPackage ? String(selectedPackage.durationDays) : ''} />
              </Field>
              <Field
                label="Kuota percobaan"
                hint={selectedPackage ? `Kosongkan = ikut paket (${selectedPackage.attemptLimit}×)` : undefined}
              >
                <Input type="number" min={1} value={addForm.attemptLimit} onChange={(e) => setAddForm((prev) => ({ ...prev, attemptLimit: e.target.value }))} placeholder={selectedPackage ? String(selectedPackage.attemptLimit) : ''} />
              </Field>
            </div>
          ) : null}
          <Field label="Catatan internal" hint="Opsional, hanya terlihat staf.">
            <Input value={addForm.note} onChange={(e) => setAddForm((prev) => ({ ...prev, note: e.target.value }))} placeholder="Bayar transfer BCA, daftar lewat WA…" maxLength={500} />
          </Field>
        </div>
      </Modal>

      {/* Beri akses manual */}
      <Modal
        open={Boolean(accessStudent)}
        onClose={() => setAccessStudent(null)}
        title={`Akses paket · ${accessStudent?.name ?? ''}`}
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setAccessStudent(null)}>
              {t('common.close')}
            </Button>
            <Button
              onClick={() => grantAccess.mutate()}
              disabled={grantAccess.isPending || !accessForm.packageId}
            >
              {grantAccess.isPending ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
              Beri akses
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-ink-50 px-4 py-3 text-xs text-ink-600">
            <p><b>{accessStudent?.email}</b></p>
            <p className="mt-1">Akses manual tidak membuat tagihan atau komisi — cocok untuk pembayaran transfer/tunai.</p>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">Paket aktif saat ini</p>
            {entitlements.isLoading ? (
              <Spinner />
            ) : entitlements.data?.entitlements.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Paket</th>
                      <th>Percobaan</th>
                      <th>Berlaku sampai</th>
                      <th>Status</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entitlements.data.entitlements.map((ent) => {
                      const revoked = ent.status === 'revoked'
                      const expired = new Date(ent.expiresAt) <= new Date()
                      return (
                        <tr key={ent.id}>
                          <td className="text-xs font-semibold">{ent.packageName}</td>
                          <td className="text-xs">
                            {ent.attemptsUsed}/{ent.attemptsTotal}
                          </td>
                          <td className="text-xs text-ink-500">{dateOnly(ent.expiresAt)}</td>
                          <td>
                            <Badge tone={revoked ? 'red' : !expired && ent.status === 'active' ? 'green' : 'slate'}>
                              {revoked ? 'Dicabut' : !expired && ent.status === 'active' ? 'Aktif' : 'Kedaluwarsa'}
                            </Badge>
                          </td>
                          <td>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                className="text-[11px] font-semibold text-brand-600 hover:underline disabled:opacity-40"
                                disabled={manageEntitlement.isPending || revoked}
                                onClick={() => manageEntitlement.mutate({ id: ent.id, action: 'extend' })}
                              >
                                +30 hari
                              </button>
                              <button
                                type="button"
                                className="text-[11px] font-semibold text-ink-600 hover:underline disabled:opacity-40"
                                disabled={manageEntitlement.isPending || revoked}
                                onClick={() => manageEntitlement.mutate({ id: ent.id, action: 'reset' })}
                              >
                                Reset kuota
                              </button>
                              {!revoked ? (
                                <button
                                  type="button"
                                  className="text-[11px] font-semibold text-rose-600 hover:underline disabled:opacity-40"
                                  disabled={manageEntitlement.isPending}
                                  onClick={() => manageEntitlement.mutate({ id: ent.id, action: 'revoke' })}
                                >
                                  Cabut
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-ink-400">Belum ada paket aktif.</p>
            )}
          </div>

          <div className="border-t border-ink-100 pt-4">
            {accessError ? <Alert tone="error">{accessError}</Alert> : null}
            <div className="mt-2 space-y-3">
              <Field label="Paket yang diberikan">
                <Select value={accessForm.packageId} onChange={(e) => setAccessForm((prev) => ({ ...prev, packageId: e.target.value }))}>
                  <option value="">— Pilih paket —</option>
                  {packageList.map((pkg) => (
                    <option key={pkg.id} value={pkg.id}>
                      {pkg.name} · {pkg.examTitle} ({pkg.durationDays} hari, {pkg.attemptLimit}×)
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Masa berlaku (hari)" hint="Kosongkan = ikut paket.">
                  <Input type="number" min={1} value={accessForm.durationDays} onChange={(e) => setAccessForm((prev) => ({ ...prev, durationDays: e.target.value }))} placeholder="Ikut paket" />
                </Field>
                <Field label="Kuota percobaan" hint="Kosongkan = ikut paket.">
                  <Input type="number" min={1} value={accessForm.attemptLimit} onChange={(e) => setAccessForm((prev) => ({ ...prev, attemptLimit: e.target.value }))} placeholder="Ikut paket" />
                </Field>
              </div>
              <Field label="Catatan internal" hint="Opsional — misal nomor referensi transfer.">
                <Input value={accessForm.note} onChange={(e) => setAccessForm((prev) => ({ ...prev, note: e.target.value }))} maxLength={500} />
              </Field>
            </div>
          </div>
        </div>
      </Modal>

      {/* Impor CSV */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Impor peserta dari CSV"
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setImportOpen(false)}>
              {t('common.close')}
            </Button>
            <Button
              variant="soft"
              disabled={!importCsv.trim() || previewImport.isPending}
              onClick={() => previewImport.mutate()}
            >
              {previewImport.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              Validasi
            </Button>
            <Button
              disabled={!importResult?.ok || !importResult.dryRun || applyImport.isPending}
              onClick={() => applyImport.mutate()}
            >
              {applyImport.isPending ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
              Impor {importResult?.valid ? `${importResult.valid} peserta` : ''}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {importError ? <Alert tone="error">{importError}</Alert> : null}
          <p className="text-xs text-ink-500">
            Kolom: <code className="rounded bg-ink-100 px-1">nama</code>, <code className="rounded bg-ink-100 px-1">email</code>,{' '}
            <code className="rounded bg-ink-100 px-1">telepon</code>, <code className="rounded bg-ink-100 px-1">paket</code> (nama atau id, opsional),{' '}
            <code className="rounded bg-ink-100 px-1">durasi_hari</code>, <code className="rounded bg-ink-100 px-1">kuota_percobaan</code>,{' '}
            <code className="rounded bg-ink-100 px-1">tag</code>, <code className="rounded bg-ink-100 px-1">sumber</code>,{' '}
            <code className="rounded bg-ink-100 px-1">catatan</code>. Semua baris harus valid — kalau ada satu yang salah, tidak ada yang diimpor.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void pickFile(e.target.files?.[0])}
            />
            <Button variant="ghost" onClick={() => fileInputRef.current?.click()}>
              <Upload size={15} /> Pilih file CSV
            </Button>
            {importFileName ? <span className="text-xs text-ink-500">{importFileName}</span> : null}
            <a href={`/api/t/${slug}/admin/students/import/template`} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline" download>
              <FileDown size={14} /> Unduh template
            </a>
          </div>
          <Field label="Atau tempel isi CSV di sini">
            <Textarea
              value={importCsv}
              onChange={(e) => {
                setImportCsv(e.target.value)
                setImportResult(null)
              }}
              className="min-h-28 font-mono text-[11px]"
              placeholder="nama,email,telepon,paket,durasi_hari,kuota_percobaan,tag,sumber,catatan"
            />
          </Field>

          {importResult ? (
            importResult.ok ? (
              <div className="space-y-3">
                {importResult.dryRun ? (
                  <Alert tone="success">
                    Validasi lolos: {importResult.valid} peserta siap diimpor ({importResult.existing} sudah punya akun,{' '}
                    {importResult.grants} akan diberi paket).
                  </Alert>
                ) : (
                  <Alert tone="success">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 size={15} /> Impor selesai
                    </span>
                    {importResult.created} akun baru dibuat (email undangan dikirim), {importResult.existing} akun sudah ada,{' '}
                    {importResult.grants} akses paket diberikan.
                  </Alert>
                )}
                {importResult.preview.length ? (
                  <div className="table-wrap max-h-64 overflow-y-auto">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Baris</th>
                          <th>Nama</th>
                          <th>Email</th>
                          <th>Paket</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {importResult.preview.slice(0, 50).map((row) => (
                          <tr key={row.line}>
                            <td className="text-xs text-ink-400">{row.line}</td>
                            <td className="text-xs font-semibold">{row.name}</td>
                            <td className="text-xs text-ink-500">{row.email}</td>
                            <td className="text-xs">
                              {row.packageName ?? '—'}
                              {row.durationDays ? <span className="block text-[10px] text-ink-400">{row.durationDays} hari</span> : null}
                            </td>
                            <td>
                              <Badge tone={row.existing ? 'slate' : 'green'}>{row.existing ? 'Akun sudah ada' : 'Akun baru'}</Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="space-y-2">
                <Alert tone="error">Ditemukan {importResult.errors.length} masalah — tidak ada data yang diimpor.</Alert>
                <div className="max-h-48 overflow-y-auto rounded-xl border border-rose-100 bg-rose-50/50 p-3 text-xs text-rose-700">
                  <ul className="space-y-1">
                    {importResult.errors.slice(0, 60).map((issue, index) => (
                      <li key={index}>
                        Baris {issue.line}: {issue.message}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )
          ) : null}
        </div>
      </Modal>

      {/* CRM */}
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
