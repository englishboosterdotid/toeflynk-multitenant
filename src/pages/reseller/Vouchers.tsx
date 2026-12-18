import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Download, Loader2, Plus, Ticket } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Pager, Select, Spinner } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface Voucher {
  id: string
  code: string
  packageName: string
  durationDays: number | null
  attemptLimit: number | null
  maxUses: number
  usedCount: number
  expiresAt: string | null
  status: 'active' | 'disabled'
  note: string | null
  redemptionCount: number
  createdAt: string
}

interface PackageOption {
  id: string
  name: string
  examTitle: string
  durationDays: number
  attemptLimit: number
}

const emptyForm = {
  packageId: '',
  count: '1',
  prefix: 'AKSES',
  maxUses: '1',
  durationDays: '',
  attemptLimit: '',
  expiresAt: '',
  note: '',
}

export default function ResellerVouchers() {
  const { slug = '' } = useParams()
  const { lang } = useI18n()
  const tr = (id: string, en: string) => (lang === 'en' ? en : id)
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState('')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const vouchers = useQuery({
    queryKey: ['reseller-vouchers', slug, page, debouncedSearch],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '50' })
      if (debouncedSearch) params.set('q', debouncedSearch)
      return api.get<{ vouchers: Voucher[]; total: number; page: number; limit: number }>(
        `/api/t/${slug}/admin/vouchers?${params}`,
      )
    },
  })

  const packages = useQuery({
    queryKey: ['reseller-packages', slug],
    queryFn: () => api.get<{ packages: PackageOption[] }>(`/api/t/${slug}/admin/packages`),
  })
  const packageList = packages.data?.packages ?? []

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['reseller-vouchers', slug] })

  const create = useMutation({
    mutationFn: () =>
      api.post<{ batchId: string; vouchers: Voucher[] }>(`/api/t/${slug}/admin/vouchers`, {
        packageId: form.packageId,
        count: Number(form.count) || 1,
        prefix: form.prefix || undefined,
        maxUses: Number(form.maxUses) || 1,
        durationDays: form.durationDays ? Number(form.durationDays) : null,
        attemptLimit: form.attemptLimit ? Number(form.attemptLimit) : null,
        expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59`).toISOString() : null,
        note: form.note || undefined,
      }),
    onSuccess: (data) => {
      setOpen(false)
      setForm(emptyForm)
      setError('')
      setNotice(
        tr(
          `${data.vouchers.length} kode voucher berhasil dibuat. Bagikan ke peserta untuk ditukai di dasbor mereka.`,
          `${data.vouchers.length} voucher codes created. Share them with students to redeem in their dashboard.`,
        ),
      )
      void invalidate()
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : tr('Gagal membuat voucher', 'Failed to create vouchers')),
  })

  const toggle = useMutation({
    mutationFn: (voucher: Voucher) =>
      api.patch(`/api/t/${slug}/admin/vouchers/${voucher.id}`, {
        status: voucher.status === 'active' ? 'disabled' : 'active',
      }),
    onSuccess: invalidate,
  })

  const copy = (code: string) => {
    void navigator.clipboard.writeText(code)
    setCopied(code)
    setTimeout(() => setCopied((current) => (current === code ? '' : current)), 1500)
  }

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }))

  const selectedPackage = packageList.find((pkg) => pkg.id === form.packageId)

  return (
    <ResellerLayout
      slug={slug}
      title={tr('Voucher akses', 'Access vouchers')}
      subtitle={tr(
        'Kode sekali/banyak pakai untuk membuka paket tanpa payment gateway.',
        'Single or multi-use codes to unlock packages without a payment gateway.',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-ink-500">
          {tr(
            'Cocok untuk pembelian offline, sekolah, atau bagi-bagi hadiah. Peserta menukai kode di dasbor dan paket langsung aktif.',
            'Great for offline purchases, schools, or giveaways. Students redeem a code in their dashboard and the package activates instantly.',
          )}
        </p>
        <div className="flex items-center gap-2">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={tr('Cari kode/paket…', 'Search code/package…')}
            className="w-48"
          />
          <a href={`/api/t/${slug}/admin/vouchers/export`} className="btn-ghost" download>
            <Download size={15} /> {tr('Ekspor CSV', 'Export CSV')}
          </a>
          <Button
            onClick={() => {
              setError('')
              setForm((prev) => ({ ...emptyForm, packageId: prev.packageId || packageList[0]?.id || '' }))
              setOpen(true)
            }}
          >
            <Plus size={16} /> {tr('Buat voucher', 'Create vouchers')}
          </Button>
        </div>
      </div>

      {notice ? (
        <div className="mt-4">
          <Alert tone="success">{notice}</Alert>
        </div>
      ) : null}

      {vouchers.isLoading ? <Spinner label={tr('Memuat voucher…', 'Loading vouchers…')} /> : null}

      {vouchers.data?.vouchers.length ? (
        <div className="table-wrap mt-5">
          <table className="table">
            <thead>
              <tr>
                <th>{tr('Kode', 'Code')}</th>
                <th>{tr('Paket', 'Package')}</th>
                <th>{tr('Pemakaian', 'Usage')}</th>
                <th>{tr('Berlaku sampai', 'Valid until')}</th>
                <th>{tr('Status', 'Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {vouchers.data.vouchers.map((voucher) => (
                <tr key={voucher.id}>
                  <td>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-ink-800">{voucher.code}</span>
                      <button
                        type="button"
                        title={tr('Salin kode', 'Copy code')}
                        className="text-ink-400 hover:text-brand-600"
                        onClick={() => copy(voucher.code)}
                      >
                        {copied === voucher.code ? <span className="text-[10px] text-emerald-600">{tr('tersalin', 'copied')}</span> : <Copy size={13} />}
                      </button>
                    </div>
                    {voucher.note ? <p className="mt-0.5 text-[11px] text-ink-400">{voucher.note}</p> : null}
                  </td>
                  <td className="text-xs">
                    {voucher.packageName}
                    {voucher.durationDays || voucher.attemptLimit ? (
                      <span className="block text-[11px] text-ink-400">
                        {voucher.durationDays ? tr(`${voucher.durationDays} hari`, `${voucher.durationDays} days`) : tr('durasi paket', 'package duration')}
                        {' · '}
                        {voucher.attemptLimit ? `${voucher.attemptLimit}×` : tr('kuota paket', 'package quota')}
                      </span>
                    ) : null}
                  </td>
                  <td className="text-xs">
                    {voucher.usedCount} / {voucher.maxUses}
                    <span className="block text-[10px] text-ink-400">{voucher.redemptionCount} {tr('peserta', 'students')}</span>
                  </td>
                  <td className="text-xs text-ink-500">
                    {voucher.expiresAt ? new Date(voucher.expiresAt).toLocaleDateString(lang === 'en' ? 'en-US' : 'id-ID') : tr('Selamanya', 'Never')}
                  </td>
                  <td>
                    <Badge tone={voucher.status === 'active' ? 'green' : 'slate'}>
                      {voucher.status === 'active' ? tr('Aktif', 'Active') : tr('Nonaktif', 'Disabled')}
                    </Badge>
                  </td>
                  <td>
                    <Button
                      variant="ghost"
                      className="px-2 py-1 text-xs"
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate(voucher)}
                    >
                      {voucher.status === 'active' ? tr('Nonaktifkan', 'Disable') : tr('Aktifkan', 'Enable')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager
            page={page}
            total={vouchers.data?.total ?? 0}
            limit={50}
            onPage={setPage}
            label="voucher"
            labelEn="vouchers"
          />
        </div>
      ) : vouchers.isLoading ? null : (
        <div className="mt-5">
          <EmptyState
            title={tr('Belum ada voucher akses', 'No access vouchers yet')}
            description={tr(
              'Buat batch kode pertama — misalnya 10 kode untuk peserta yang membayar transfer bank.',
              'Create your first batch — e.g. 10 codes for students paying by bank transfer.',
            )}
            action={
              <Button
                onClick={() => {
                  setForm((prev) => ({ ...emptyForm, packageId: prev.packageId || packageList[0]?.id || '' }))
                  setOpen(true)
                }}
              >
                <Ticket size={15} /> {tr('Buat voucher', 'Create vouchers')}
              </Button>
            }
          />
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={tr('Buat voucher akses', 'Create access vouchers')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>{tr('Batal', 'Cancel')}</Button>
            <Button disabled={create.isPending || !form.packageId} onClick={() => create.mutate()}>
              {create.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              {Number(form.count) > 1
                ? tr(`Buat ${Number(form.count)} kode`, `Create ${Number(form.count)} codes`)
                : tr('Buat kode', 'Create code')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label={tr('Paket yang dibuka', 'Package unlocked')}>
            <Select value={form.packageId} onChange={set('packageId')}>
              <option value="">{tr('— Pilih paket —', '— Select package —')}</option>
              {packageList.map((pkg) => (
                <option key={pkg.id} value={pkg.id}>
                  {pkg.name} · {pkg.examTitle}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={tr('Jumlah kode', 'Number of codes')} hint={tr('Maks. 100 per batch.', 'Max. 100 per batch.')}>
              <Input type="number" min={1} max={100} value={form.count} onChange={set('count')} />
            </Field>
            <Field label={tr('Prefix kode', 'Code prefix')} hint={tr('Huruf/angka, maks. 10.', 'Letters/digits, max 10.')}>
              <Input value={form.prefix} onChange={set('prefix')} maxLength={10} placeholder="AKSES" />
            </Field>
            <Field label={tr('Kuota per kode', 'Quota per code')} hint={tr('Berapa siswa bisa memakai kode yang sama.', 'How many students may use the same code.')}>
              <Input type="number" min={1} max={1000} value={form.maxUses} onChange={set('maxUses')} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={tr('Masa berlaku (hari)', 'Validity (days)')}
              hint={
                selectedPackage
                  ? tr(`Kosongkan = ikut paket (${selectedPackage.durationDays} hari)`, `Leave empty = use package (${selectedPackage.durationDays} days)`)
                  : tr('Kosongkan = ikut paket.', 'Leave empty = use package.')
              }
            >
              <Input type="number" min={1} value={form.durationDays} onChange={set('durationDays')} placeholder={tr('Ikut paket', 'Use package')} />
            </Field>
            <Field
              label={tr('Kuota percobaan', 'Attempt quota')}
              hint={
                selectedPackage
                  ? tr(`Kosongkan = ikut paket (${selectedPackage.attemptLimit}×)`, `Leave empty = use package (${selectedPackage.attemptLimit}×)`)
                  : tr('Kosongkan = ikut paket.', 'Leave empty = use package.')
              }
            >
              <Input type="number" min={1} value={form.attemptLimit} onChange={set('attemptLimit')} placeholder={tr('Ikut paket', 'Use package')} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr('Kode berlaku sampai', 'Code valid until')} hint={tr('Kosongkan jika selamanya.', 'Leave empty for never.')}>
              <Input type="date" value={form.expiresAt} onChange={set('expiresAt')} />
            </Field>
            <Field label={tr('Catatan internal', 'Internal note')} hint={tr('Opsional.', 'Optional.')}>
              <Input value={form.note} onChange={set('note')} maxLength={160} placeholder={tr('Misal: kelas Agustus', 'e.g. August class')} />
            </Field>
          </div>
        </div>
      </Modal>
    </ResellerLayout>
  )
}
