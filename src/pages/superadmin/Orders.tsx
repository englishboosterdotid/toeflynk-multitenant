import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Input, Spinner, StatusBadge, Tabs } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime, idr } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

interface OrderRow {
  id: string
  tenantName: string
  tenantSlug: string
  packageName: string
  studentName: string
  amountIdr: number
  commissionIdr: number
  status: string
  createdAt: string
}

type Filter = 'all' | 'pending' | 'paid' | 'fulfilled' | 'failed'

export default function SuperOrders() {
  const { t } = useI18n()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['super-orders'],
    queryFn: () => api.get<{ orders: OrderRow[] }>('/api/admin/orders'),
  })

  const rows = useMemo(() => {
    const all = data?.orders ?? []
    const filtered = filter === 'all' ? all : all.filter((row) => row.status === filter)
    if (!query.trim()) return filtered
    const needle = query.toLowerCase()
    return filtered.filter(
      (row) =>
        row.tenantName.toLowerCase().includes(needle) ||
        row.studentName.toLowerCase().includes(needle) ||
        row.packageName.toLowerCase().includes(needle),
    )
  }, [data, filter, query])

  if (isLoading) return <Spinner label={t('common.loading')} />

  const all = data?.orders ?? []
  const gmv = all.filter((row) => row.status === 'paid' || row.status === 'fulfilled').reduce((sum, row) => sum + row.amountIdr, 0)
  const commission = all
    .filter((row) => row.status === 'paid' || row.status === 'fulfilled')
    .reduce((sum, row) => sum + row.commissionIdr, 0)

  return (
    <SuperLayout
      title={t('nav.orders')}
      subtitle={t('super.ordersSubtitle', { count: all.length, gmv: idr(gmv), commission: idr(commission) })}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          tabs={[
            { id: 'all' as const, label: t('common.all'), count: all.length },
            { id: 'pending' as const, label: t('status.pending'), count: all.filter((row) => row.status === 'pending').length },
            { id: 'paid' as const, label: t('status.paid'), count: all.filter((row) => row.status === 'paid').length },
            { id: 'fulfilled' as const, label: t('status.fulfilled'), count: all.filter((row) => row.status === 'fulfilled').length },
            { id: 'failed' as const, label: t('status.failed'), count: all.filter((row) => row.status === 'failed').length },
          ]}
          value={filter}
          onChange={setFilter}
        />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('super.ordersSearch')} className="w-full max-w-xs" />
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Reseller</th>
              <th>{t('super.students')}</th>
              <th>{t('super.package')}</th>
              <th>{t('common.total')}</th>
              <th>{t('super.commissionCol')}</th>
              <th>{t('common.status')}</th>
              <th>{t('common.date')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="font-semibold">{row.tenantName}</td>
                <td className="text-xs text-ink-600">{row.studentName}</td>
                <td className="text-xs text-ink-500">{row.packageName}</td>
                <td className="font-semibold">{idr(row.amountIdr)}</td>
                <td className="text-xs font-semibold text-violet-700">{idr(row.commissionIdr)}</td>
                <td>
                  <StatusBadge status={row.status} label={t(`status.${row.status}`)} />
                </td>
                <td className="whitespace-nowrap text-xs text-ink-500">{dateTime(row.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="py-10 text-center text-sm text-ink-400">{t('common.empty')}</p> : null}
      </div>
    </SuperLayout>
  )
}
