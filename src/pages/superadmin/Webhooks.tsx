import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, EmptyState, Spinner, Stat } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime, idr } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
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

export default function SuperWebhooks() {
  const { t } = useI18n()
  const [filter, setFilter] = useState('all')

  const query = useQuery({
    queryKey: ['super-webhooks', filter],
    queryFn: () => api.get<Response>(`/api/admin/webhooks?filter=${filter}`),
    refetchInterval: 15_000,
  })

  const summary = query.data?.summary
  const rows = query.data?.events ?? []

  const resultBadge = (result: string | null) => {
    if (!result) return <Badge tone="slate">{t('super.whUnprocessed')}</Badge>
    if (result.startsWith('ignored')) return <Badge tone="amber">{t('super.whIgnoredPrefix')}{result.replace('ignored:', '')}</Badge>
    if (result === 'paid') return <Badge tone="green">{t('super.whPaid')}</Badge>
    if (result === 'pending') return <Badge tone="blue">{t('super.whPending')}</Badge>
    if (result === 'failed') return <Badge tone="red">{t('super.whFailed')}</Badge>
    if (result === 'reversed') return <Badge tone="purple">{t('super.whReversed')}</Badge>
    return <Badge tone="slate">{result}</Badge>
  }

  return (
    <SuperLayout title={t('nav.webhooks')} subtitle={t('super.webhooksSubtitle')}>
      <div className="mb-5 grid gap-4 sm:grid-cols-4">
        <Stat label={t('super.last24h')} value={summary?.total24h ?? 0} />
        <Stat label={t('super.processed')} value={summary?.processed ?? 0} />
        <Stat label={t('super.ignored')} value={summary?.ignored ?? 0} />
        <Stat label={t('super.unprocessed')} value={summary?.unprocessed ?? 0} />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="webhook-filter" className="text-xs font-semibold text-ink-600">
            {t('super.show')}
          </label>
          <select
            id="webhook-filter"
            className="input w-auto py-1.5 text-xs"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">{t('super.whAll')}</option>
            <option value="paid">{t('super.whPaid')}</option>
            <option value="pending">{t('super.whPending')}</option>
            <option value="failed">{t('super.whFailed')}</option>
            <option value="reversed">{t('super.reversedLabel')}</option>
            <option value="ignored">{t('super.whIgnored')}</option>
            <option value="unprocessed">{t('super.whUnprocessed')}</option>
          </select>
        </div>
        <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={query.isFetching} onClick={() => query.refetch()}>
          <RefreshCw size={14} className={query.isFetching ? 'animate-spin' : ''} /> {t('super.reload')}
        </Button>
      </div>

      {query.isLoading ? (
        <Spinner label={t('super.loadingWebhooks')} />
      ) : rows.length === 0 ? (
        <EmptyState title={t('super.noWebhooks')} description={t('super.noWebhooksHint')} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('super.time')}</th>
                <th>{t('super.provider')}</th>
                <th>{t('super.orderInvoice')}</th>
                <th>{t('super.txStatus')}</th>
                <th>{t('super.amount')}</th>
                <th>{t('super.result')}</th>
                <th>{t('super.processedAt')}</th>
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
        {t('super.webhooksNote')} <code>webhook_events</code>.
      </p>
    </SuperLayout>
  )
}
