import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Percent, ShieldOff, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Alert, Badge, Button, Field, Input, Modal, Spinner, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { dateOnly, idr } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

interface TenantRow {
  id: string
  slug: string
  name: string
  status: string
  commissionBps: number
  balanceIdr: number
  logoUrl: string | null
  createdAt: string
  students: number
  attempts: number
  revenue: number
}

export default function SuperTenants() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState<TenantRow | null>(null)
  const [commission, setCommission] = useState('500')
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['super-tenants'],
    queryFn: () => api.get<{ tenants: TenantRow[] }>('/api/admin/tenants'),
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['super-tenants'] })

  const patch = useMutation({
    mutationFn: (payload: { id: string; body: Record<string, unknown> }) =>
      api.patch(`/api/admin/tenants/${payload.id}`, payload.body),
    onSuccess: () => {
      setEditing(null)
      setError('')
      void refresh()
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('super.savingError')),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  const tenants = data?.tenants ?? []

  const openEdit = (tenant: TenantRow) => {
    setEditing(tenant)
    setCommission(String(tenant.commissionBps))
    setName(tenant.name)
    setError('')
  }

  return (
    <SuperLayout title={t('nav.tenants')} subtitle={`${tenants.length} reseller terdaftar`}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Reseller</th>
              <th>{t('reseller.students')}</th>
              <th>{t('reseller.attempts')}</th>
              <th>{t('reseller.revenue')}</th>
              <th>{t('reseller.balance')}</th>
              <th>{t('super.commissionBps')}</th>
              <th>{t('common.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {tenants.map((tenant) => (
              <tr key={tenant.id}>
                <td>
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink-100 text-[11px] font-bold text-ink-600">
                      {tenant.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{tenant.name}</p>
                      <a
                        href={`/${tenant.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-ink-400 hover:text-brand-600"
                      >
                        /{tenant.slug} <ExternalLink size={10} />
                      </a>
                    </div>
                  </div>
                </td>
                <td className="font-semibold">{tenant.students}</td>
                <td className="font-semibold">{tenant.attempts}</td>
                <td className="text-xs font-semibold">{idr(tenant.revenue)}</td>
                <td className="text-xs font-semibold">{idr(tenant.balanceIdr)}</td>
                <td>
                  <Badge tone="purple">{(tenant.commissionBps / 100).toFixed(2)}%</Badge>
                </td>
                <td>
                  <StatusBadge status={tenant.status} label={t(`status.${tenant.status}`)} />
                  <p className="mt-1 text-[11px] text-ink-400">{dateOnly(tenant.createdAt)}</p>
                </td>
                <td className="text-right">
                  <div className="flex items-center justify-end gap-2">
                    <button
                      onClick={() => openEdit(tenant)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                    >
                      <Percent size={13} /> {t('common.edit')}
                    </button>
                    <button
                      onClick={() =>
                        patch.mutate({
                          id: tenant.id,
                          body: { status: tenant.status === 'active' ? 'suspended' : 'active' },
                        })
                      }
                      className={`inline-flex items-center gap-1 text-xs font-semibold hover:underline ${
                        tenant.status === 'active' ? 'text-rose-600' : 'text-emerald-600'
                      }`}
                    >
                      {tenant.status === 'active' ? <ShieldOff size={13} /> : <ShieldCheck size={13} />}
                      {tenant.status === 'active' ? t('super.suspend') : t('super.activate')}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {error && !editing ? (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `Pengaturan ${editing.name}` : ''}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={patch.isPending}
              onClick={() =>
                editing &&
                patch.mutate({
                  id: editing.id,
                  body: { name, commissionBps: Math.max(0, Math.min(5000, Number(commission) || 0)) },
                })
              }
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label={t('common.name')}>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t('super.commissionBps')} hint={`${(Number(commission) / 100).toFixed(2)}% per transaksi (0–5000 bps)`}>
            <Input type="number" min={0} max={5000} value={commission} onChange={(e) => setCommission(e.target.value)} />
          </Field>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>
    </SuperLayout>
  )
}
