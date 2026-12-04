import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, Mail } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Button, EmptyState, Spinner, StatusBadge, Tabs } from '../../components/ui'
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
  createdAt: string
}

export default function ResellerOrders() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const [tab, setTab] = useState<'all' | 'paid' | 'pending'>('all')
  const [sentId, setSentId] = useState<string | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['reseller-orders', slug],
    queryFn: () => api.get<{ orders: Order[] }>(`/api/t/${slug}/admin/orders`),
  })

  const resend = useMutation({
    mutationFn: (id: string) => api.post(`/api/t/${slug}/admin/orders/${id}/resend-access`),
    onSuccess: (_data, id) => setSentId(id),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  const orders = data?.orders ?? []
  const filtered = tab === 'all' ? orders : orders.filter((o) => (tab === 'paid' ? o.status === 'fulfilled' || o.status === 'paid' : o.status === 'pending'))

  return (
    <ResellerLayout slug={slug} title={`${t('nav.orders')} · ${slug}`} subtitle={`${orders.length} transaksi`}>
      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'all', label: t('common.all'), count: orders.length },
            { id: 'paid', label: t('status.paid'), count: orders.filter((o) => o.status === 'fulfilled' || o.status === 'paid').length },
            { id: 'pending', label: t('status.pending'), count: orders.filter((o) => o.status === 'pending').length },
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
                  <td><StatusBadge status={order.status} label={t(`status.${order.status}`)} /></td>
                  <td className="text-xs text-ink-500">{dateTime(order.createdAt)}</td>
                  <td>
                    <Button
                      variant="ghost"
                      className="px-2 py-1 text-[11px]"
                      disabled={resend.isPending}
                      onClick={() => resend.mutate(order.id)}
                    >
                      {sentId === order.id ? <Check size={13} /> : <Mail size={13} />}
                      {sentId === order.id ? 'Terkirim' : 'Kirim akses'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ResellerLayout>
  )
}
