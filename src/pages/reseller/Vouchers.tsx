import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Download, Loader2, Plus, Ticket } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Select, Spinner } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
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
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState('')

  const vouchers = useQuery({
    queryKey: ['reseller-vouchers', slug],
    queryFn: () => api.get<{ vouchers: Voucher[] }>(`/api/t/${slug}/admin/vouchers`),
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
      setNotice(`${data.vouchers.length} kode voucher berhasil dibuat. Bagikan ke peserta untuk ditukai di dasbor mereka.`)
      void invalidate()
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal membuat voucher'),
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
    <ResellerLayout slug={slug} title="Voucher akses" subtitle="Kode sekali/banyak pakai untuk membuka paket tanpa payment gateway.">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-ink-500">
          Cocok untuk pembelian offline, sekolah, atau bagi-bagi hadiah. Peserta menukai kode di dasbor dan paket langsung aktif.
        </p>
        <div className="flex items-center gap-2">
          <a href={`/api/t/${slug}/admin/vouchers/export`} className="btn-ghost" download>
            <Download size={15} /> Ekspor CSV
          </a>
          <Button
            onClick={() => {
              setError('')
              setForm((prev) => ({ ...emptyForm, packageId: prev.packageId || packageList[0]?.id || '' }))
              setOpen(true)
            }}
          >
            <Plus size={16} /> Buat voucher
          </Button>
        </div>
      </div>

      {notice ? (
        <div className="mt-4">
          <Alert tone="success">{notice}</Alert>
        </div>
      ) : null}

      {vouchers.isLoading ? <Spinner label="Memuat voucher…" /> : null}

      {vouchers.data?.vouchers.length ? (
        <div className="table-wrap mt-5">
          <table className="table">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Paket</th>
                <th>Pemakaian</th>
                <th>Berlaku sampai</th>
                <th>Status</th>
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
                        title="Salin kode"
                        className="text-ink-400 hover:text-brand-600"
                        onClick={() => copy(voucher.code)}
                      >
                        {copied === voucher.code ? <span className="text-[10px] text-emerald-600">tersalin</span> : <Copy size={13} />}
                      </button>
                    </div>
                    {voucher.note ? <p className="mt-0.5 text-[11px] text-ink-400">{voucher.note}</p> : null}
                  </td>
                  <td className="text-xs">
                    {voucher.packageName}
                    {voucher.durationDays || voucher.attemptLimit ? (
                      <span className="block text-[11px] text-ink-400">
                        {voucher.durationDays ? `${voucher.durationDays} hari` : 'durasi paket'}
                        {' · '}
                        {voucher.attemptLimit ? `${voucher.attemptLimit}×` : 'kuota paket'}
                      </span>
                    ) : null}
                  </td>
                  <td className="text-xs">
                    {voucher.usedCount} / {voucher.maxUses}
                    <span className="block text-[10px] text-ink-400">{voucher.redemptionCount} peserta</span>
                  </td>
                  <td className="text-xs text-ink-500">
                    {voucher.expiresAt ? new Date(voucher.expiresAt).toLocaleDateString('id-ID') : 'Selamanya'}
                  </td>
                  <td>
                    <Badge tone={voucher.status === 'active' ? 'green' : 'slate'}>
                      {voucher.status === 'active' ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </td>
                  <td>
                    <Button
                      variant="ghost"
                      className="px-2 py-1 text-xs"
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate(voucher)}
                    >
                      {voucher.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : vouchers.isLoading ? null : (
        <div className="mt-5">
          <EmptyState
            title="Belum ada voucher akses"
            description="Buat batch kode pertama — misalnya 10 kode untuk peserta yang membayar transfer bank."
            action={
              <Button
                onClick={() => {
                  setForm((prev) => ({ ...emptyForm, packageId: prev.packageId || packageList[0]?.id || '' }))
                  setOpen(true)
                }}
              >
                <Ticket size={15} /> Buat voucher
              </Button>
            }
          />
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Buat voucher akses"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Batal</Button>
            <Button disabled={create.isPending || !form.packageId} onClick={() => create.mutate()}>
              {create.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              Buat {Number(form.count) > 1 ? `${Number(form.count)} kode` : 'kode'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label="Paket yang dibuka">
            <Select value={form.packageId} onChange={set('packageId')}>
              <option value="">— Pilih paket —</option>
              {packageList.map((pkg) => (
                <option key={pkg.id} value={pkg.id}>
                  {pkg.name} · {pkg.examTitle}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Jumlah kode" hint="Maks. 100 per batch.">
              <Input type="number" min={1} max={100} value={form.count} onChange={set('count')} />
            </Field>
            <Field label="Prefix kode" hint="Huruf/angka, maks. 10.">
              <Input value={form.prefix} onChange={set('prefix')} maxLength={10} placeholder="AKSES" />
            </Field>
            <Field label="Kuota per kode" hint="Berapa siswa bisa memakai kode yang sama.">
              <Input type="number" min={1} max={1000} value={form.maxUses} onChange={set('maxUses')} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Masa berlaku (hari)"
              hint={selectedPackage ? `Kosongkan = ikut paket (${selectedPackage.durationDays} hari)` : 'Kosongkan = ikut paket.'}
            >
              <Input type="number" min={1} value={form.durationDays} onChange={set('durationDays')} placeholder="Ikut paket" />
            </Field>
            <Field
              label="Kuota percobaan"
              hint={selectedPackage ? `Kosongkan = ikut paket (${selectedPackage.attemptLimit}×)` : 'Kosongkan = ikut paket.'}
            >
              <Input type="number" min={1} value={form.attemptLimit} onChange={set('attemptLimit')} placeholder="Ikut paket" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Kode berlaku sampai" hint="Kosongkan jika selamanya.">
              <Input type="date" value={form.expiresAt} onChange={set('expiresAt')} />
            </Field>
            <Field label="Catatan internal" hint="Opsional.">
              <Input value={form.note} onChange={set('note')} maxLength={160} placeholder="Misal: kelas Agustus" />
            </Field>
          </div>
        </div>
      </Modal>
    </ResellerLayout>
  )
}
