import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Plus } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Spinner } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { idr } from '../../lib/format'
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
}

const emptyForm = { name: '', email: '', commissionPercent: '10', code: '' }

export default function ResellerAffiliates() {
  const { slug = '' } = useParams()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')

  const affiliates = useQuery({
    queryKey: ['reseller-affiliates', slug],
    queryFn: () => api.get<{ affiliates: Affiliate[] }>(`/api/t/${slug}/admin/affiliate`),
  })

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['reseller-affiliates', slug] })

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

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }))

  const copyLink = (code: string) => {
    void navigator.clipboard.writeText(`${window.location.origin}/${slug}?ref=${code}`)
    setCopied(code)
  }

  return (
    <ResellerLayout slug={slug} title="Afiliasi" subtitle="Pihak yang Anda undang untuk memasarkan paket.">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-500">
          Komisi diambil dari pendapatan bersih Anda, bukan dari harga pembeli.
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
                <th>Klik</th>
                <th>Konversi</th>
                <th>Pendapatan</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {affiliates.data.affiliates.map((row) => (
                <tr key={row.id}>
                  <td className="text-xs">
                    <span className="font-semibold">{row.name ?? row.email}</span>
                    <span className="block text-[11px] text-ink-400">{row.email}</span>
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
                  <td className="text-xs text-ink-500">{row.clicks}</td>
                  <td className="text-xs text-ink-500">{row.conversions}</td>
                  <td className="text-xs font-semibold">{idr(row.earningsIdr)}</td>
                  <td>
                    <Badge tone={row.status === 'active' ? 'green' : 'slate'}>
                      {row.status === 'active' ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </td>
                  <td>
                    <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => toggle.mutate(row)}>
                      {row.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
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
    </ResellerLayout>
  )
}
