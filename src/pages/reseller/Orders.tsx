import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Mail, RotateCcw, ShieldOff } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Button, EmptyState, Spinner, StatusBadge, Tabs } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime, idr } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface Order {
  id: string
  invoiceNo: string
  studentName: string
  studentEmail: string
  packageName: string
  amountIdr: number
  commissionIdr: number
  resellerNetIdr: number
  status: string
  provider: string
  reversedAt: string | null
  createdAt: string
}

export default function ResellerOrders() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<'all' | 'paid' | 'pending' | 'refunded'>('all')
  const [page, setPage] = useState(1)
  const [sentId, setSentId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['reseller-orders', slug, tab, page],
    queryFn: () => {
      const params = new URLSearchParams({ status: tab, page: String(page), limit: '50' })
      return api.get<{
        orders: Order[]
        total: number
        page: number
        limit: number
        counts: { all: number; paid: number; pending: number; refunded: number }
      }>(`/api/t/${slug}/admin/orders?${params.toString()}`)
    },
  })

  const resend = useMutation({
    mutationFn: (id: string) => api.post(`/api/t/${slug}/admin/orders/${id}/resend-access`),
    onSuccess: (_data, id) => setSentId(id),
  })

  const revokeAccess = useMutation({
    mutationFn: (id: string) =>
      api.post<{ revokedEntitlements: number; revokedCertificates: number }>(
        `/api/t/${slug}/admin/orders/${id}/revoke-access`,
        {},
      ),
    onSuccess: (result) => {
      setNotice(
        `Akses dicabut: ${result.revokedEntitlements} entitlement dinonaktifkan, ${result.revokedCertificates} sertifikat dicabut.`,
      )
      void queryClient.invalidateQueries({ queryKey: ['reseller-orders', slug] })
    },
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  const orders = data?.orders ?? []
  const counts = data?.counts ?? { all: 0, paid: 0, pending: 0, refunded: 0 }
  const total = data?.total ?? orders.length
  const totalPages = Math.max(1, Math.ceil(total / 50))
  const filtered = orders

  return (
    <ResellerLayout slug={slug} title={`${t('nav.orders')} · ${slug}`} subtitle={`${counts.all} transaksi`}>
      {counts.refunded ? (
        <div className="mb-4">
          <Alert tone="warn">
            <span className="flex items-center gap-1.5 font-semibold">
              <RotateCcw size={15} /> {counts.refunded} pesanan dibalik (refund/chargeback)
            </span>
            <p className="mt-1 text-xs">
              Tinjau pesanan berstatus <b>Dikembalikan</b>, lalu cabut akses peserta bila dana memang sudah dikembalikan.
            </p>
          </Alert>
        </div>
      ) : null}
      {notice ? (
        <div className="mb-4">
          <Alert tone="success">{notice}</Alert>
        </div>
      ) : null}

      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={(next) => {
            setTab(next)
            setPage(1)
          }}
          tabs={[
            { id: 'all', label: t('common.all'), count: counts.all },
            { id: 'paid', label: t('status.paid'), count: counts.paid },
            { id: 'pending', label: t('status.pending'), count: counts.pending },
            { id: 'refunded', label: t('status.refunded'), count: counts.refunded },
          ]}
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState title={t('common.empty')} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>{t('reseller.students')}</th>
                <th>{t('reseller.packageName')}</th>
                <th>{t('common.total')}</th>
                <th>Komisi</th>
                <th>Net</th>
                <th>{t('common.status')}</th>
                <th>{t('common.date')}</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((order) => (
                <tr key={order.id}>
                  <td className="font-mono text-[11px]">{order.invoiceNo}</td>
                  <td>
                    <p className="font-semibold">{order.studentName}</p>
                    <p className="text-[11px] text-ink-400">{order.studentEmail}</p>
                  </td>
                  <td className="text-sm">{order.packageName}</td>
                  <td className="font-semibold">{idr(order.amountIdr)}</td>
                  <td className="text-xs text-ink-500">−{idr(order.commissionIdr)}</td>
                  <td className="font-semibold text-emerald-700">{idr(order.resellerNetIdr)}</td>
                  <td>
                    <StatusBadge status={order.status} label={t(`status.${order.status}`)} />
                    {order.status === 'refunded' && order.reversedAt ? (
                      <span className="mt-1 block text-[10px] text-rose-600">Dibalik {dateTime(order.reversedAt)}</span>
                    ) : null}
                  </td>
                  <td className="text-xs text-ink-500">{dateTime(order.createdAt)}</td>
                  <td>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="ghost"
                        className="px-2 py-1 text-[11px]"
                        disabled={resend.isPending}
                        onClick={() => resend.mutate(order.id)}
                      >
                        {sentId === order.id ? <Check size={13} /> : <Mail size={13} />}
                        {sentId === order.id ? 'Terkirim' : 'Kirim akses'}
                      </Button>
                      {order.status === 'refunded' ? (
                        <Button
                          variant="danger"
                          className="px-2 py-1 text-[11px]"
                          disabled={revokeAccess.isPending}
                          onClick={() => revokeAccess.mutate(order.id)}
                        >
                          <ShieldOff size={13} /> Cabut akses
                        </Button>
                      ) : null}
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
            Menampilkan {(page - 1) * 50 + 1}–{Math.min(page * 50, total)} dari {total} transaksi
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
    </ResellerLayout>
  )
}
