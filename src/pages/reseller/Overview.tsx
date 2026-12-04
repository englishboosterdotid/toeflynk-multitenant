import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Banknote, ShieldAlert, Users, Wallet } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge, Spinner, Stat, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime, idr } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface Overview {
  stats: {
    students: number
    attempts: number
    flagged: number
    revenueIdr: number
    monthRevenueIdr: number
    balanceIdr: number
  }
  recentOrders: {
    id: string
    invoiceNo: string
    student: string
    packageName: string
    amountIdr: number
    status: string
    createdAt: string
  }[]
  recentAttempts: {
    id: string
    student: string
    examTitle: string
    status: string
    totalScore: number | null
    band: number | null
    flagged: boolean
    startedAt: string
  }[]
  trend: { day: string; total: number }[]
}

export default function ResellerOverview() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const { data, isLoading } = useQuery({
    queryKey: ['reseller-overview', slug],
    queryFn: () => api.get<Overview>(`/api/t/${slug}/admin/overview`),
  })
  const subscription = useQuery({
    queryKey: ['reseller-subscription', slug],
    queryFn: () =>
      api.get<{ label: string; expiresAt: string | null; limits: { packages: number } }>(
        `/api/t/${slug}/admin/subscription`,
      ),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  if (!data) return null

  return (
    <ResellerLayout slug={slug} title={`${t('nav.overview')} · ${slug}`} subtitle={t('nav.adminArea')}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t('reseller.revenue')} value={idr(data.stats.revenueIdr)} hint={`${t('reseller.monthRevenue')}: ${idr(data.stats.monthRevenueIdr)}`} icon={<Banknote size={18} />} />
        <Stat label={t('reseller.balance')} value={idr(data.stats.balanceIdr)} icon={<Wallet size={18} />} />
        <Stat label={t('reseller.students')} value={data.stats.students} icon={<Users size={18} />} />
        <Stat label={t('reseller.flagged')} value={data.stats.flagged} hint={`${data.stats.attempts} ${t('reseller.attempts').toLowerCase()}`} icon={<ShieldAlert size={18} />} />
      </div>

      {subscription.data ? (
        <div className="card mt-4 flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <Badge tone="blue">{subscription.data.label}</Badge>
            <span className="text-xs text-ink-500">
              {subscription.data.limits.packages < 0
                ? 'Paket tanpa batas'
                : `Maksimal ${subscription.data.limits.packages} paket`}
              {subscription.data.expiresAt
                ? ` · aktif sampai ${new Date(subscription.data.expiresAt).toLocaleDateString('id-ID')}`
                : ''}
            </span>
          </div>
          <Link to={`/${slug}/admin/paket`} className="text-xs font-semibold text-brand-600 hover:underline">
            Kelola paket →
          </Link>
        </div>
      ) : null}

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <div className="card">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">{t('reseller.trend')}</h2>
            <Link to={`/${slug}/admin/pesanan`} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600">
              {t('nav.orders')} <ArrowUpRight size={13} />
            </Link>
          </div>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.trend.length ? data.trend : [{ day: '-', total: 0 }]}>
                <defs>
                  <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4f46e5" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#4f46e5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} />
                <Tooltip formatter={(v) => idr(Number(v))} contentStyle={{ fontSize: 12, borderRadius: 12, border: '1px solid #e2e8f0' }} />
                <Area type="monotone" dataKey="total" stroke="#4f46e5" strokeWidth={2} fill="url(#rev)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">{t('reseller.recentOrders')}</h2>
          <div className="mt-3 space-y-3">
            {data.recentOrders.map((order) => (
              <div key={order.id} className="flex items-center justify-between gap-3 border-b border-ink-100 pb-3 last:border-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{order.student}</p>
                  <p className="truncate text-[11px] text-ink-400">{order.packageName}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold">{idr(order.amountIdr)}</p>
                  <StatusBadge status={order.status} label={t(`status.${order.status}`)} />
                </div>
              </div>
            ))}
            {data.recentOrders.length === 0 ? <p className="text-sm text-ink-400">{t('common.empty')}</p> : null}
          </div>
        </div>
      </div>

      <div className="mt-5 card">
        <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">{t('reseller.recentAttempts')}</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>{t('reseller.students')}</th>
                <th>{t('reseller.exam')}</th>
                <th>{t('common.date')}</th>
                <th>{t('student.score')}</th>
                <th>{t('common.status')}</th>
              </tr>
            </thead>
            <tbody>
              {data.recentAttempts.map((attempt) => (
                <tr key={attempt.id}>
                  <td className="font-semibold">{attempt.student}</td>
                  <td>{attempt.examTitle}</td>
                  <td className="text-xs text-ink-500">{dateTime(attempt.startedAt)}</td>
                  <td className="font-bold">
                    {attempt.band != null ? `Band ${(attempt.band / 10).toFixed(1)}` : attempt.totalScore ?? '—'}
                  </td>
                  <td className="flex items-center gap-2">
                    <StatusBadge status={attempt.status} label={t(`status.${attempt.status}`)} />
                    {attempt.flagged ? <Badge tone="red">{t('reseller.flagged')}</Badge> : null}
                  </td>
                </tr>
              ))}
              {data.recentAttempts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center text-sm text-ink-400">{t('common.empty')}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </ResellerLayout>
  )
}
