import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Badge, Button, Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { idr } from '../../lib/format'
import { SuperLayout } from './SuperLayout'

interface Plan {
  id: string
  tier: string
  name: string
  priceIdr: number
  periodDays: number
  featuresJson: string[]
  isActive: boolean
  activeTenants: number
}

interface Tenant {
  id: string
  name: string
  slug: string
  status: string
  tier: string
}

const TIERS = ['free', 'starter', 'pro', 'business']

export default function SuperPlans() {
  const queryClient = useQueryClient()
  const [tierFor, setTierFor] = useState<Record<string, string>>({})
  const [daysFor, setDaysFor] = useState<Record<string, string>>({})

  const plans = useQuery({ queryKey: ['super-plans'], queryFn: () => api.get<{ plans: Plan[] }>('/api/admin/plans') })
  const tenants = useQuery({
    queryKey: ['super-tenants-for-plans'],
    queryFn: () => api.get<{ tenants: Tenant[] }>('/api/admin/tenants'),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['super-plans'] })
    queryClient.invalidateQueries({ queryKey: ['super-tenants-for-plans'] })
  }

  const togglePlan = useMutation({
    mutationFn: (plan: Plan) => api.patch(`/api/admin/plans/${plan.id}`, { isActive: !plan.isActive }),
    onSuccess: invalidate,
  })

  const assign = useMutation({
    mutationFn: (tenant: Tenant) =>
      api.post(`/api/admin/tenants/${tenant.id}/subscription`, {
        tier: tierFor[tenant.id] ?? tenant.tier,
        periodDays: Number(daysFor[tenant.id] ?? 30),
      }),
    onSuccess: invalidate,
  })

  return (
    <SuperLayout title="Paket langganan" subtitle="Atur batas dan tier tiap tenant.">
      <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">Katalog paket</h2>
      {plans.isLoading ? <Spinner label="Memuat paket…" /> : null}
      {plans.data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {plans.data.plans.map((plan) => (
            <div key={plan.id} className="card flex flex-col p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-ink-900">{plan.name}</h3>
                <Badge tone={plan.isActive ? 'green' : 'slate'}>{plan.isActive ? 'Aktif' : 'Nonaktif'}</Badge>
              </div>
              <p className="mt-2 text-xl font-bold">{idr(plan.priceIdr)}<span className="text-xs font-normal text-ink-400"> / {plan.periodDays} hari</span></p>
              <ul className="mt-3 flex-1 space-y-1 text-[11px] text-ink-600">
                {plan.featuresJson.map((feature) => <li key={feature}>• {feature}</li>)}
              </ul>
              <p className="mt-3 text-[11px] text-ink-400">{plan.activeTenants} tenant aktif</p>
              <Button
                variant="soft"
                className="mt-3 text-xs"
                disabled={togglePlan.isPending}
                onClick={() => togglePlan.mutate(plan)}
              >
                {plan.isActive ? 'Nonaktifkan' : 'Aktifkan'}
              </Button>
            </div>
          ))}
        </div>
      ) : null}

      <h2 className="mb-3 mt-8 text-sm font-bold uppercase tracking-wide text-ink-500">Langganan tenant</h2>
      {tenants.isLoading ? <Spinner label="Memuat tenant…" /> : null}
      {tenants.data ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Tenant</th>
                <th>Slug</th>
                <th>Tier saat ini</th>
                <th>Ganti ke</th>
                <th>Durasi</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tenants.data.tenants.map((tenant) => (
                <tr key={tenant.id}>
                  <td className="text-xs font-semibold">{tenant.name}</td>
                  <td className="font-mono text-[11px] text-ink-500">{tenant.slug}</td>
                  <td><Badge tone="blue">{tenant.tier || 'free'}</Badge></td>
                  <td>
                    <select
                      className="input w-28 py-1 text-xs"
                      value={tierFor[tenant.id] ?? tenant.tier ?? 'free'}
                      onChange={(event) => setTierFor((prev) => ({ ...prev, [tenant.id]: event.target.value }))}
                    >
                      {TIERS.map((tier) => <option key={tier} value={tier}>{tier}</option>)}
                    </select>
                  </td>
                  <td>
                    <select
                      className="input w-24 py-1 text-xs"
                      value={daysFor[tenant.id] ?? '30'}
                      onChange={(event) => setDaysFor((prev) => ({ ...prev, [tenant.id]: event.target.value }))}
                    >
                      <option value="30">30 hari</option>
                      <option value="90">90 hari</option>
                      <option value="365">1 tahun</option>
                    </select>
                  </td>
                  <td>
                    <Button
                      variant="soft"
                      className="px-2 py-1 text-xs"
                      disabled={assign.isPending}
                      onClick={() => assign.mutate(tenant)}
                    >
                      Terapkan
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </SuperLayout>
  )
}
