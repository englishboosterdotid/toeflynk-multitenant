import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Plus, Wallet } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  Spinner,
  StatusBadge,
} from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateOnly, idr } from '../../lib/format'
import { ResellerLayout } from './ResellerLayout'

interface Affiliate {
  id: string
  name: string | null
  email: string
  code: string
  commissionBps: number
  status: 'active' | 'disabled'
  clicks: number
  conversions: number
  earningsIdr: number
  reservedIdr: number
  paidIdr: number
  availableIdr: number
}

interface AffiliatePayout {
  id: string
  affiliateCode: string
  affiliateName: string | null
  affiliateEmail: string
  amountIdr: number
  bank: string
  accountNumber: string
  accountHolder: string
  status: 'pending' | 'paid' | 'rejected'
  note: string | null
  proofUrl: string | null
  createdAt: string
  reviewedAt: string | null
  availableIdr: number
}

const emptyForm = { name: '', email: '', commissionPercent: '10', code: '' }
const emptyPayoutForm = {
  amountIdr: '',
  bank: '',
  accountNumber: '',
  accountHolder: '',
  note: '',
  requestKey: '',
}

const payoutStatusLabel = (status: AffiliatePayout['status']) =>
  status === 'paid' ? 'Dibayar' : status === 'rejected' ? 'Ditolak' : 'Menunggu review'

export default function ResellerAffiliates() {
  const { slug = '' } = useParams()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const [payoutFor, setPayoutFor] = useState<Affiliate | null>(null)
  const [payoutForm, setPayoutForm] = useState(emptyPayoutForm)
  const [payoutError, setPayoutError] = useState('')

  const affiliates = useQuery({
    queryKey: ['reseller-affiliates', slug],
    queryFn: () => api.get<{ affiliates: Affiliate[] }>(`/api/t/${slug}/admin/affiliate`),
  })

  const payouts = useQuery({
    queryKey: ['reseller-affiliate-payouts', slug],
    queryFn: () => api.get<{ payouts: AffiliatePayout[] }>(`/api/t/${slug}/admin/affiliate-payouts`),
  })

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['reseller-affiliates', slug] })
    void queryClient.invalidateQueries({ queryKey: ['reseller-affiliate-payouts', slug] })
  }

  const create = useMutation({
    mutationFn: () =>
      api.post(`/api/t/${slug}/admin/affiliate`, {
        name: form.name,
        email: form.email,
        code: form.code || undefined,
        commissionBps: Math.round(Number(form.commissionPercent) * 100),
      }),
    onSuccess: () => {
      setOpen(false)
      setForm(emptyForm)
      setError('')
      invalidate()
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal menambah afiliasi'),
  })

  const toggle = useMutation({
    mutationFn: (row: Affiliate) =>
      api.patch(`/api/t/${slug}/admin/affiliate/${row.id}`, {
        status: row.status === 'active' ? 'disabled' : 'active',
      }),
    onSuccess: invalidate,
  })

  const requestPayout = useMutation({
    mutationFn: () =>
      api.post(`/api/t/${slug}/admin/affiliate-payouts`, {
        affiliateId: payoutFor?.id,
        amountIdr: Number(payoutForm.amountIdr),
        bank: payoutForm.bank,
        accountNumber: payoutForm.accountNumber,
        accountHolder: payoutForm.accountHolder,
        note: payoutForm.note || undefined,
        requestKey: payoutForm.requestKey,
      }),
    onSuccess: () => {
      setPayoutFor(null)
      setPayoutForm(emptyPayoutForm)
      setPayoutError('')
      invalidate()
    },
    onError: (err) => setPayoutError(err instanceof ApiError ? err.message : 'Gagal mengajukan pencairan'),
  })

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }))

  const setPayout = (key: keyof typeof payoutForm) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setPayoutForm((prev) => ({ ...prev, [key]: event.target.value }))

  const copyLink = (code: string) => {
    void navigator.clipboard.writeText(`${window.location.origin}/${slug}?ref=${code}`)
    setCopied(code)
  }

  const openPayout = (row: Affiliate) => {
    const requestKey =
      globalThis.crypto?.randomUUID?.() ??
      `payout-${Date.now()}-${Math.random().toString(36).slice(2)}`
    setPayoutFor(row)
    setPayoutForm({
      amountIdr: String(row.availableIdr),
      bank: '',
      accountNumber: '',
      accountHolder: row.name ?? '',
      note: '',
      requestKey,
    })
    setPayoutError('')
  }

  return (
    <ResellerLayout slug={slug} title="Afiliasi" subtitle="Pihak yang Anda undang untuk memasarkan paket.">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-500">
          Komisi diambil dari pendapatan bersih Anda, bukan dari harga pembeli. Pencairan tidak memotong saldo dua kali.
        </p>
        <Button onClick={() => { setError(''); setOpen(true) }}>
          <Plus size={16} /> Tambah afiliasi
        </Button>
      </div>

      {affiliates.isLoading ? <Spinner label="Memuat afiliasi…" /> : null}

      {affiliates.data?.affiliates.length ? (
        <div className="table-wrap mt-5">
          <table className="table">
            <thead>
              <tr>
                <th>Afiliasi</th>
                <th>Tautan</th>
                <th>Komisi</th>
                <th>Performa</th>
                <th>Pendapatan</th>
                <th>Tersedia</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {affiliates.data.affiliates.map((row) => (
                <tr key={row.id}>
                  <td className="text-xs">
                    <span className="font-semibold">{row.name ?? row.email}</span>
                    <span className="block text-[11px] text-ink-400">{row.email}</span>
                    <Badge tone={row.status === 'active' ? 'green' : 'slate'}>
                      {row.status === 'active' ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="flex items-center gap-1 font-mono text-[11px] text-brand-600 hover:underline"
                      onClick={() => copyLink(row.code)}
                    >
                      {copied === row.code ? 'Tersalin' : `?ref=${row.code}`} <Copy size={12} />
                    </button>
                  </td>
                  <td className="text-xs">{row.commissionBps / 100}%</td>
                  <td className="text-xs text-ink-500">
                    {row.clicks} klik
                    <span className="block text-[11px] text-ink-400">{row.conversions} konversi</span>
                  </td>
                  <td className="text-xs font-semibold">{idr(row.earningsIdr)}</td>
                  <td className="text-xs font-semibold text-emerald-700">{idr(row.availableIdr)}</td>
                  <td>
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        variant="soft"
                        className="px-2 py-1 text-[11px]"
                        disabled={row.availableIdr < 1_000}
                        onClick={() => openPayout(row)}
                      >
                        <Wallet size={12} /> Cairkan
                      </Button>
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => toggle.mutate(row)}>
                        {row.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : affiliates.isLoading ? null : (
        <div className="mt-5">
          <EmptyState title="Belum ada afiliasi" description="Tambahkan afiliasi pertama untuk mendapatkan tautan referral." />
        </div>
      )}

      <div className="mt-8">
        <h2 className="text-sm font-semibold text-ink-800">Riwayat pencairan komisi</h2>
        <p className="mt-1 text-xs text-ink-500">Pengajuan menunggu konfirmasi superadmin sebelum ditandai dibayar.</p>
        {payouts.isLoading ? (
          <div className="mt-3"><Spinner label="Memuat riwayat…" /></div>
        ) : payouts.data?.payouts.length ? (
          <div className="table-wrap mt-3">
            <table className="table">
              <thead>
                <tr>
                  <th>Afiliasi</th>
                  <th>Jumlah</th>
                  <th>Rekening</th>
                  <th>Tanggal</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {payouts.data.payouts.map((row) => (
                  <tr key={row.id}>
                    <td className="text-xs font-semibold">{row.affiliateName ?? row.affiliateEmail}</td>
                    <td className="text-xs font-bold">{idr(row.amountIdr)}</td>
                    <td className="text-xs text-ink-500">
                      {row.bank} · {row.accountNumber}
                      <span className="block text-[11px] text-ink-400">{row.accountHolder}</span>
                    </td>
                    <td className="whitespace-nowrap text-xs text-ink-500">{dateOnly(row.createdAt)}</td>
                    <td>
                      <StatusBadge status={row.status} label={payoutStatusLabel(row.status)} />
                      {row.note ? <p className="mt-1 text-[11px] text-rose-500">{row.note}</p> : null}
                      {row.proofUrl ? (
                        <a href={row.proofUrl} target="_blank" rel="noreferrer" className="mt-1 block text-[11px] font-semibold text-brand-600 hover:underline">
                          Bukti transfer
                        </a>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-3">
            <EmptyState title="Belum ada pencairan" description="Komisi yang tersedia bisa diajukan lewat tombol Cairkan." />
          </div>
        )}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Tambah afiliasi"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Batal</Button>
            <Button disabled={create.isPending || !form.email.trim()} onClick={() => create.mutate()}>
              {create.isPending ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label="Nama" hint="Opsional — agar mudah dikenali.">
            <Input value={form.name} onChange={set('name')} placeholder="Nama afiliasi" />
          </Field>
          <Field label="Email">
            <Input type="email" value={form.email} onChange={set('email')} placeholder="afiliasi@email.com" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Komisi (%)" hint="Dari pendapatan bersih Anda.">
              <Input type="number" min={0} max={50} step={0.5} value={form.commissionPercent} onChange={set('commissionPercent')} />
            </Field>
            <Field label="Kode" hint="Kosongkan untuk membuat otomatis.">
              <Input value={form.code} onChange={set('code')} placeholder="REF-ABC123" maxLength={24} />
            </Field>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(payoutFor)}
        onClose={() => setPayoutFor(null)}
        title="Ajukan pencairan komisi"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPayoutFor(null)}>Batal</Button>
            <Button
              disabled={
                requestPayout.isPending ||
                Number(payoutForm.amountIdr) < 1_000 ||
                Number(payoutForm.amountIdr) > (payoutFor?.availableIdr ?? 0) ||
                !payoutForm.bank.trim() ||
                !payoutForm.accountNumber.trim() ||
                !payoutForm.accountHolder.trim()
              }
              onClick={() => requestPayout.mutate()}
            >
              {requestPayout.isPending ? 'Mengajukan…' : 'Ajukan'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {payoutError ? <Alert tone="error">{payoutError}</Alert> : null}
          <div className="rounded-xl bg-brand-50 px-3 py-2.5 text-xs text-brand-700">
            Komisi tersedia untuk <span className="font-semibold">{payoutFor?.name ?? payoutFor?.email}</span>:{' '}
            <span className="font-bold">{idr(payoutFor?.availableIdr ?? 0)}</span>
          </div>
          <Field label="Jumlah pencairan">
            <Input
              type="number"
              min={1_000}
              max={payoutFor?.availableIdr ?? 0}
              value={payoutForm.amountIdr}
              onChange={setPayout('amountIdr')}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Bank">
              <Input value={payoutForm.bank} onChange={setPayout('bank')} placeholder="BCA" />
            </Field>
            <Field label="Nomor rekening">
              <Input value={payoutForm.accountNumber} onChange={setPayout('accountNumber')} placeholder="1234567890" />
            </Field>
          </div>
          <Field label="Nama pemilik rekening">
            <Input value={payoutForm.accountHolder} onChange={setPayout('accountHolder')} placeholder="Nama sesuai rekening" />
          </Field>
          <Field label="Catatan" hint="Opsional — misalnya nomor invoice internal.">
            <Input value={payoutForm.note} onChange={setPayout('note')} placeholder="Catatan untuk review" />
          </Field>
        </div>
      </Modal>
    </ResellerLayout>
  )
}
