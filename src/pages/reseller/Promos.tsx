import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Pager, Select, Spinner } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { idr } from '../../lib/format'
import { useTr } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface Promo {
  id: string
  code: string
  type: 'percent' | 'fixed'
  value: number
  minPurchaseIdr: number
  maxDiscountIdr: number | null
  usageLimit: number | null
  usageCount: number
  expiresAt: string | null
  status: 'active' | 'disabled'
  note: string | null
  redemptionCount: number
}

const emptyForm = {
  code: '',
  type: 'percent' as 'percent' | 'fixed',
  value: '1500',
  minPurchaseIdr: '0',
  maxDiscountIdr: '',
  usageLimit: '',
  expiresAt: '',
  note: '',
}

export default function ResellerPromos() {
  const { slug = '' } = useParams()
  const tr = useTr()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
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

  const promos = useQuery({
    queryKey: ['reseller-promos', slug, page, debouncedSearch],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '50' })
      if (debouncedSearch) params.set('q', debouncedSearch)
      return api.get<{ promos: Promo[]; total: number; page: number; limit: number }>(
        `/api/t/${slug}/admin/promo?${params}`,
      )
    },
  })

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['reseller-promos', slug] })

  const create = useMutation({
    mutationFn: () =>
      api.post(`/api/t/${slug}/admin/promo`, {
        code: form.code,
        type: form.type,
        value: Number(form.value),
        minPurchaseIdr: Number(form.minPurchaseIdr) || 0,
        maxDiscountIdr: form.maxDiscountIdr ? Number(form.maxDiscountIdr) : null,
        usageLimit: form.usageLimit ? Number(form.usageLimit) : null,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        note: form.note,
      }),
    onSuccess: () => {
      setOpen(false)
      setForm(emptyForm)
      setError('')
      invalidate()
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal membuat kode promo'),
  })

  const toggle = useMutation({
    mutationFn: (promo: Promo) =>
      api.patch(`/api/t/${slug}/admin/promo/${promo.id}`, {
        status: promo.status === 'active' ? 'disabled' : 'active',
      }),
    onSuccess: invalidate,
  })

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }))

  return (
    <ResellerLayout slug={slug} title="Kode promo" subtitle="Diskon untuk paket yang Anda jual.">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-500">
          Kode berlaku untuk tenant ini saja. Komisi dihitung setelah diskon.
        </p>
        <div className="flex items-center gap-2">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={tr('Cari kode…', 'Search code…')}
            className="w-44"
          />
          <Button onClick={() => { setError(''); setOpen(true) }}>
            <Plus size={16} /> Buat kode
          </Button>
        </div>
      </div>

      {promos.isLoading ? <Spinner label="Memuat kode promo…" /> : null}

      {promos.data?.promos.length ? (
        <div className="table-wrap mt-5">
          <table className="table">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Diskon</th>
                <th>Syarat</th>
                <th>Pemakaian</th>
                <th>Berlaku sampai</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {promos.data.promos.map((promo) => (
                <tr key={promo.id}>
                  <td>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-ink-800">{promo.code}</span>
                      <button
                        type="button"
                        title="Salin kode"
                        className="text-ink-400 hover:text-brand-600"
                        onClick={() => {
                          void navigator.clipboard.writeText(promo.code)
                          setCopied(promo.code)
                        }}
                      >
                        {copied === promo.code ? <span className="text-[10px] text-emerald-600">tersalin</span> : <Copy size={13} />}
                      </button>
                    </div>
                    {promo.note ? <p className="mt-0.5 text-[11px] text-ink-400">{promo.note}</p> : null}
                  </td>
                  <td className="text-xs">
                    {promo.type === 'percent'
                      ? `${(promo.value / 100).toFixed(2).replace(/\.00$/, '')}%`
                      : idr(promo.value)}
                    {promo.maxDiscountIdr ? (
                      <span className="block text-[11px] text-ink-400">maks {idr(promo.maxDiscountIdr)}</span>
                    ) : null}
                  </td>
                  <td className="text-xs text-ink-500">
                    {promo.minPurchaseIdr ? `Min. ${idr(promo.minPurchaseIdr)}` : 'Tanpa minimum'}
                  </td>
                  <td className="text-xs">
                    {promo.usageCount}
                    {promo.usageLimit ? ` / ${promo.usageLimit}` : ' / ∞'}
                  </td>
                  <td className="text-xs text-ink-500">
                    {promo.expiresAt ? new Date(promo.expiresAt).toLocaleDateString('id-ID') : 'Selamanya'}
                  </td>
                  <td>
                    <Badge tone={promo.status === 'active' ? 'green' : 'slate'}>
                      {promo.status === 'active' ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </td>
                  <td>
                    <Button
                      variant="ghost"
                      className="px-2 py-1 text-xs"
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate(promo)}
                    >
                      {promo.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager page={page} total={promos.data?.total ?? 0} limit={50} onPage={setPage} label="kode promo" labelEn="promo codes" />
        </div>
      ) : promos.isLoading ? null : (
        <div className="mt-5">
          <EmptyState title="Belum ada kode promo" description="Buat kode pertama untuk memberikan diskon paket." />
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Buat kode promo"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Batal</Button>
            <Button disabled={create.isPending || !form.code.trim()} onClick={() => create.mutate()}>
              {create.isPending ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label="Kode" hint="Huruf, angka, dan tanda hubung. Akan diubah ke huruf kapital.">
            <Input value={form.code} onChange={set('code')} placeholder="HEMAT15" maxLength={24} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Jenis diskon">
              <Select value={form.type} onChange={set('type')}>
                <option value="percent">Persen</option>
                <option value="fixed">Nominal rupiah</option>
              </Select>
            </Field>
            <Field label={form.type === 'percent' ? 'Persen (basis poin)' : 'Nominal'} hint={form.type === 'percent' ? '1500 = 15%' : 'Contoh: 20000'}>
              <Input type="number" min={1} value={form.value} onChange={set('value')} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Minimal belanja">
              <Input type="number" min={0} value={form.minPurchaseIdr} onChange={set('minPurchaseIdr')} />
            </Field>
            <Field label="Maksimal potongan" hint="Kosongkan jika tidak ada batas.">
              <Input type="number" min={0} value={form.maxDiscountIdr} onChange={set('maxDiscountIdr')} placeholder="Tidak ada batas" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Kuota pemakaian" hint="Kosongkan jika tidak terbatas.">
              <Input type="number" min={1} value={form.usageLimit} onChange={set('usageLimit')} placeholder="Tanpa batas" />
            </Field>
            <Field label="Berlaku sampai" hint="Kosongkan jika tidak ada batas waktu.">
              <Input type="date" value={form.expiresAt} onChange={set('expiresAt')} />
            </Field>
          </div>
          <Field label="Catatan internal">
            <Input value={form.note} onChange={set('note')} placeholder="Misal: kampanye Agustus" maxLength={160} />
          </Field>
        </div>
      </Modal>
    </ResellerLayout>
  )
}
