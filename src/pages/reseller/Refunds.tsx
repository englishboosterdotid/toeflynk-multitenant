import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Pager, Spinner, Textarea } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateTime, idr } from '../../lib/format'
import { ResellerLayout } from './ResellerLayout'

interface RefundRow {
  id: string
  invoiceNo: string
  amountIdr: number
  orderStatus: string
  name: string
  email: string
  reason: string
  status: 'pending' | 'approved' | 'rejected'
  reviewNote: string | null
  createdAt: string
  reviewedAt: string | null
}

type StatusFilter = 'all' | 'pending' | 'approved' | 'rejected'

export default function ResellerRefunds() {
  const { slug = '' } = useParams()
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<StatusFilter>('all')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [acting, setActing] = useState<RefundRow | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const refunds = useQuery({
    queryKey: ['reseller-refunds', slug, page, status, debouncedSearch],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '50', status })
      if (debouncedSearch) params.set('q', debouncedSearch)
      return api.get<{
        refunds: RefundRow[]
        total: number
        page: number
        limit: number
        counts: Record<StatusFilter, number>
      }>(`/api/t/${slug}/admin/refunds?${params}`)
    },
  })

  const decide = useMutation({
    mutationFn: ({ id, decision, reviewNote }: { id: string; decision: 'approve' | 'reject'; reviewNote: string }) =>
      api.post(`/api/t/${slug}/admin/refunds/${id}/${decision}`, { reviewNote }),
    onSuccess: () => {
      setActing(null)
      setNote('')
      setError('')
      queryClient.invalidateQueries({ queryKey: ['reseller-refunds', slug] })
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal memproses pengajuan'),
  })

  const counts = refunds.data?.counts ?? { all: 0, pending: 0, approved: 0, rejected: 0 }
  const rows = refunds.data?.refunds ?? []

  return (
    <ResellerLayout slug={slug} title="Pengajuan refund" subtitle="Tinjau permintaan pengembalian dana dari peserta.">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-xl bg-ink-100 p-1">
          {(['all', 'pending', 'approved', 'rejected'] as StatusFilter[]).map((id) => (
            <button
              key={id}
              onClick={() => { setStatus(id); setPage(1) }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${status === id ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'}`}
            >
              {id === 'all' ? 'Semua' : id === 'pending' ? 'Menunggu' : id === 'approved' ? 'Disetujui' : 'Ditolak'} ({counts[id]})
            </button>
          ))}
        </div>
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari invoice/email…" className="w-56" />
      </div>

      {error ? <div className="mt-4"><Alert tone="error">{error}</Alert></div> : null}

      <div className="card mt-4">
        {refunds.isLoading ? (
          <Spinner label="Memuat pengajuan…" />
        ) : rows.length === 0 ? (
          <EmptyState title="Belum ada pengajuan refund" description="Permintaan dari peserta akan muncul di sini." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Peserta</th>
                  <th>Alasan</th>
                  <th>Nominal</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="text-xs font-medium">{row.invoiceNo}<span className="mt-0.5 block text-[10px] text-ink-400">{dateTime(row.createdAt)}</span></td>
                    <td className="text-xs">{row.name}<span className="mt-0.5 block text-[10px] text-ink-400">{row.email}</span></td>
                    <td className="max-w-xs text-xs text-ink-600" title={row.reason}>{row.reason}</td>
                    <td className="whitespace-nowrap text-xs">{idr(row.amountIdr)}</td>
                    <td>
                      <Badge tone={row.status === 'approved' ? 'green' : row.status === 'rejected' ? 'red' : 'amber'}>
                        {row.status === 'approved' ? 'Disetujui' : row.status === 'rejected' ? 'Ditolak' : 'Menunggu'}
                      </Badge>
                    </td>
                    <td>
                      {row.status === 'pending' ? (
                        <div className="flex gap-1">
                          <Button
                            variant="soft"
                            className="px-2 py-1 text-xs"
                            onClick={() => {
                              setError('')
                              setNote('')
                              setActing(row)
                            }}
                          >
                            Tinjau
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-ink-400">{row.reviewNote ?? '—'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} total={refunds.data?.total ?? 0} limit={50} onPage={setPage} label="pengajuan" />
          </div>
        )}
      </div>

      {acting ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold">Tinjau pengajuan refund</h2>
            <p className="mt-1 text-xs text-ink-500">{acting.invoiceNo} · {acting.name} · {idr(acting.amountIdr)}</p>
            <p className="mt-3 rounded-xl bg-ink-50 p-3 text-xs text-ink-600">{acting.reason}</p>
            <div className="mt-4">
              <Field label="Catatan peninjauan" hint="Wajib untuk penolakan, opsional untuk persetujuan.">
                <Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={500} />
              </Field>
            </div>
            <p className="mt-3 text-[11px] text-ink-500">
              Menyetujui akan menandai pesanan sebagai refunded dan mencabut akses serta sertifikat terkait.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setActing(null)}>Batal</Button>
              <Button
                variant="danger"
                disabled={note.trim().length < 3 || decide.isPending}
                onClick={() => decide.mutate({ id: acting.id, decision: 'reject', reviewNote: note.trim() })}
              >
                <X size={14} /> Tolak
              </Button>
              <Button
                disabled={decide.isPending}
                onClick={() => decide.mutate({ id: acting.id, decision: 'approve', reviewNote: note.trim() })}
              >
                <Check size={14} /> Setujui
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </ResellerLayout>
  )
}
