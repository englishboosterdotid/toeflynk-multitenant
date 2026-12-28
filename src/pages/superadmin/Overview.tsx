import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, CreditCard, Mail, Percent, Users, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Badge, Button, Card, EmptyState, Modal, Spinner, Stat, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { dateOnly, idr } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

interface ProblemMail {
  id: string
  to: string
  subject: string
  status: string
  attempts: number
  lastError: string | null
  createdAt: string
}

interface Overview {
  stats: {
    tenants: number
    users: number
    orders: number
    gmvIdr: number
    commissionIdr: number
    mailPending: number
    mailFailed: number
  }
  recentTenants: { id: string; slug: string; name: string; status: string; createdAt: string }[]
  pendingPayouts: {
    id: string
    tenantName: string
    tenantSlug: string
    amountIdr: number
    bankName: string
    accountNumber: string
    accountHolder: string
    createdAt: string
  }[]
}

export default function SuperOverview() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['super-overview'],
    queryFn: () => api.get<Overview>('/api/admin/overview'),
    refetchInterval: 30_000,
  })

  const mails = useQuery({
    queryKey: ['super-mail'],
    queryFn: () => api.get<{ stats: { pending: number; failed: number; sent: number }; mails: ProblemMail[] }>('/api/admin/mail'),
    refetchInterval: 30_000,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['super-overview'] })
    void queryClient.invalidateQueries({ queryKey: ['super-payouts'] })
  }

  const approve = useMutation({
    mutationFn: (id: string) => api.post(`/api/admin/payouts/${id}/approve`, {}),
    onSuccess: refresh,
    onError: (err) => setError(err instanceof Error ? err.message : t('super.approveError')),
  })

  const reject = useMutation({
    mutationFn: (id: string) => api.post(`/api/admin/payouts/${id}/reject`, { note }),
    onSuccess: () => {
      setRejecting(null)
      setNote('')
      setError('')
      refresh()
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('super.rejectError')),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  if (!data) return null

  return (
    <SuperLayout title={t('nav.overview')} subtitle={t('super.overviewSubtitle')}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        <Stat label={t('super.tenants')} value={data.stats.tenants} icon={<Building2 size={18} />} />
        <Stat label={t('super.users')} value={data.stats.users} icon={<Users size={18} />} />
        <Stat label={t('nav.orders')} value={data.stats.orders} icon={<CreditCard size={18} />} />
        <Stat label={t('super.gmv')} value={idr(data.stats.gmvIdr)} icon={<Wallet size={18} />} />
        <Stat label={t('super.commission')} value={idr(data.stats.commissionIdr)} icon={<Percent size={18} />} />
        <Stat label={t('super.emailFailed')} value={data.stats.mailFailed} icon={<Mail size={18} />} />
      </div>

      {mails.data?.mails.length ? (
        <Card className="mt-5 p-0">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
            <h2 className="text-sm font-bold">{t('super.mailUnsent')}</h2>
            <span className="text-[11px] text-ink-400">
              {t('super.mailStats', { pending: mails.data.stats.pending, failed: mails.data.stats.failed })}
            </span>
          </div>
          <ul className="divide-y divide-ink-100">
            {mails.data.mails.slice(0, 8).map((mail) => (
              <li key={mail.id} className="flex items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{mail.subject}</p>
                  <p className="truncate text-[11px] text-ink-500">
                    {mail.to} · {t('super.attemptsCount', { n: mail.attempts })} · {dateOnly(mail.createdAt)}
                  </p>
                  {mail.lastError ? (
                    <p className="mt-0.5 truncate text-[11px] text-rose-600">{mail.lastError}</p>
                  ) : null}
                </div>
                <Badge tone={mail.status === 'failed' ? 'red' : 'amber'}>{mail.status}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1fr]">
        <Card className="p-0">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
            <h2 className="text-sm font-bold">{t('super.pendingPayouts')}</h2>
            <Link to="/admin/payout" className="text-xs font-semibold text-brand-600 hover:underline">
              {t('super.viewAll')}
            </Link>
          </div>

          {data.pendingPayouts.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-ink-400">{t('super.noPendingPayouts')}</div>
          ) : (
            <ul className="divide-y divide-ink-100">
              {data.pendingPayouts.map((payout) => (
                <li key={payout.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold">{payout.tenantName}</p>
                      <p className="text-xs text-ink-500">
                        {payout.bankName} • {payout.accountNumber} • {payout.accountHolder}
                      </p>
                      <p className="mt-1 text-[11px] text-ink-400">{dateOnly(payout.createdAt)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-extrabold">{idr(payout.amountIdr)}</p>
                      <div className="mt-1.5 flex gap-1.5">
                        <Button
                          className="px-2.5 py-1 text-[11px]"
                          onClick={() => approve.mutate(payout.id)}
                          disabled={approve.isPending}
                        >
                          {t('super.approve')}
                        </Button>
                        <Button
                          variant="ghost"
                          className="px-2.5 py-1 text-[11px]"
                          onClick={() => {
                            setRejecting(payout.id)
                            setError('')
                          }}
                        >
                          {t('super.reject')}
                        </Button>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-0">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
            <h2 className="text-sm font-bold">{t('super.newestResellers')}</h2>
            <Link to="/admin/tenant" className="text-xs font-semibold text-brand-600 hover:underline">
              {t('super.viewAll')}
            </Link>
          </div>

          {data.recentTenants.length === 0 ? (
            <EmptyState title={t('super.noResellers')} />
          ) : (
            <ul className="divide-y divide-ink-100">
              {data.recentTenants.map((tenant) => (
                <li key={tenant.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink-100 text-[11px] font-bold text-ink-600">
                      {tenant.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{tenant.name}</p>
                      <p className="truncate text-[11px] text-ink-400">/{tenant.slug}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge tone={tenant.status === 'active' ? 'green' : 'red'}>{t(`status.${tenant.status}`)}</Badge>
                    <span className="text-[11px] text-ink-400">{dateOnly(tenant.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {error ? (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      <Modal
        open={Boolean(rejecting)}
        onClose={() => setRejecting(null)}
        title={t('super.reject')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejecting(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={note.trim().length < 3 || reject.isPending}
              onClick={() => rejecting && reject.mutate(rejecting)}
            >
              {t('super.reject')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-600">{t('super.rejectReasonHint')}</p>
          <textarea className="input min-h-24" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('super.rejectReasonPlaceholder')} />
          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>
    </SuperLayout>
  )
}
