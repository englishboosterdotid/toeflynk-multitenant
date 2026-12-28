import { useQuery } from '@tanstack/react-query'
import { ScrollText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Input, Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

interface AuditRow {
  id: string
  tenantId: string | null
  actorId: string | null
  action: string
  entity: string | null
  entityId: string | null
  afterJson: Record<string, unknown> | null
  ip: string | null
  createdAt: string
}

const tone = (action: string): 'green' | 'red' | 'blue' | 'amber' | 'slate' | 'purple' => {
  if (action.includes('delete') || action.includes('reject') || action.includes('revoke')) return 'red'
  if (action.includes('approve') || action.includes('activate')) return 'green'
  if (action.includes('create')) return 'blue'
  if (action.includes('update') || action.includes('patch')) return 'amber'
  return 'slate'
}

export default function SuperAudit() {
  const { t } = useI18n()
  const [query, setQuery] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['super-audit'],
    queryFn: () => api.get<{ audit: AuditRow[] }>('/api/admin/audit'),
  })

  const rows = useMemo(() => {
    const all = data?.audit ?? []
    if (!query.trim()) return all
    const needle = query.toLowerCase()
    return all.filter(
      (row) => row.action.toLowerCase().includes(needle) || (row.entity ?? '').toLowerCase().includes(needle),
    )
  }, [data, query])

  if (isLoading) return <Spinner label={t('common.loading')} />

  return (
    <SuperLayout title={t('nav.audit')} subtitle={t('super.auditSubtitle')}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-ink-500">
          <ScrollText size={14} /> {rows.length} {t('super.auditCount')}
        </div>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('super.auditSearch')} className="w-full max-w-xs" />
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('super.time')}</th>
              <th>{t('super.action')}</th>
              <th>{t('super.entity')}</th>
              <th>{t('super.actor')}</th>
              <th>{t('super.detail')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap text-xs text-ink-500">{dateTime(row.createdAt)}</td>
                <td>
                  <Badge tone={tone(row.action)}>{row.action}</Badge>
                </td>
                <td className="text-xs text-ink-600">
                  {row.entity ?? '—'}
                  {row.entityId ? <span className="ml-1 font-mono text-[10px] text-ink-400">{row.entityId.slice(0, 12)}</span> : null}
                </td>
                <td className="font-mono text-[10px] text-ink-400">{row.actorId?.slice(0, 12) ?? t('super.system')}</td>
                <td className="max-w-sm">
                  <p className="truncate font-mono text-[10px] text-ink-500">{row.afterJson ? JSON.stringify(row.afterJson) : '—'}</p>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="py-10 text-center text-sm text-ink-400">{t('common.empty')}</p> : null}
      </div>
    </SuperLayout>
  )
}
