import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, EmptyState, Spinner, Stat } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime, idr } from '../../lib/format'
import { SuperLayout } from './SuperLayout'

interface WebhookRow {
  id: string
  provider: string
  eventId: string
  orderRef: string | null
  transactionStatus: string | null
  statusCode: string | null
  grossAmount: string | number | null
  result: string | null
  processedAt: string | null
  createdAt: string
}

interface Response {
  events: WebhookRow[]
  summary: { total24h: number; processed: number; ignored: number; unprocessed: number }
}

function resultBadge(result: string | null) {
  if (!result) return <Badge tone="slate">Belum diproses</Badge>
  if (result.startsWith('ignored')) return <Badge tone="amber">{result.replace('ignored:', 'Diabaikan: ')}</Badge>
  if (result === 'paid') return <Badge tone="green">Lunas</Badge>
  if (result === 'pending') return <Badge tone="blue">Menunggu</Badge>
  if (result === 'failed') return <Badge tone="red">Gagal</Badge>
  if (result === 'reversed') return <Badge tone="purple">Dibalik</Badge>
  return <Badge tone="slate">{result}</Badge>
}

export default function SuperWebhooks() {
  const [filter, setFilter] = useState('all')

  const query = useQuery({
    queryKey: ['super-webhooks', filter],
    queryFn: () => api.get<Response>(`/api/admin/webhooks?filter=${filter}`),
    refetchInterval: 15_000,
  })

  const summary = query.data?.summary
  const rows = query.data?.events ?? []

  return (
    <SuperLayout title="Webhook pembayaran" subtitle="Notifikasi Midtrans/Xendit yang masuk dan hasil pemrosesannya">
      <div className="mb-5 grid gap-4 sm:grid-cols-4">
        <Stat label="24 jam terakhir" value={summary?.total24h ?? 0} />
        <Stat label="Diproses" value={summary?.processed ?? 0} />
        <Stat label="Diabaikan" value={summary?.ignored ?? 0} />
        <Stat label="Belum diproses" value={summary?.unprocessed ?? 0} />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="webhook-filter" className="text-xs font-semibold text-ink-600">
            Tampilkan
          </label>
          <select
            id="webhook-filter"
            className="input w-auto py-1.5 text-xs"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">Semua</option>
            <option value="paid">Lunas</option>
            <option value="pending">Menunggu</option>
            <option value="failed">Gagal</option>
            <option value="reversed">Dibalik (refund/chargeback)</option>
            <option value="ignored">Diabaikan</option>
            <option value="unprocessed">Belum diproses</option>
          </select>
        </div>
        <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={query.isFetching} onClick={() => query.refetch()}>
          <RefreshCw size={14} className={query.isFetching ? 'animate-spin' : ''} /> Muat ulang
        </Button>
      </div>

      {query.isLoading ? (
        <Spinner label="Memuat webhook…" />
      ) : rows.length === 0 ? (
        <EmptyState title="Belum ada notifikasi webhook" description="Notifikasi pembayaran dari provider akan muncul di sini." />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Provider</th>
                <th>Order / Invoice</th>
                <th>Status transaksi</th>
                <th>Nominal</th>
                <th>Hasil</th>
                <th>Diproses</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="whitespace-nowrap text-xs text-ink-500">{dateTime(row.createdAt)}</td>
                  <td className="text-xs font-semibold capitalize">{row.provider}</td>
                  <td className="font-mono text-[11px]">{row.orderRef ?? '—'}</td>
                  <td className="text-xs">
                    {row.transactionStatus ?? '—'}
                    {row.statusCode ? <span className="block text-[10px] text-ink-400">code {row.statusCode}</span> : null}
                  </td>
                  <td className="whitespace-nowrap text-xs">
                    {row.grossAmount != null && Number.isFinite(Number(row.grossAmount)) ? idr(Math.round(Number(row.grossAmount))) : '—'}
                  </td>
                  <td>{resultBadge(row.result)}</td>
                  <td className="whitespace-nowrap text-xs text-ink-500">
                    {row.processedAt ? dateTime(row.processedAt) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-[11px] text-ink-400">
        &ldquo;Diabaikan&rdquo; berarti notifikasi bertanda tangan valid tetapi tidak diproses (order tidak ditemukan atau nominal tidak cocok).
        Detail lengkap payload tersimpan di tabel <code>webhook_events</code>.
      </p>
    </SuperLayout>
  )
}
