import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Crown, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { PaymentInstructions, type PaymentInstructionData } from '../../components/PaymentInstructions'
import { Alert, Badge, Button, Spinner, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime, idr } from '../../lib/format'
import { ResellerLayout } from './ResellerLayout'

interface Plan {
  id: string
  tier: string
  name: string
  priceIdr: number
  periodDays: number
  featuresJson: string[]
  isActive: boolean
}

interface SubscriptionOrder {
  id: string
  invoiceNo: string
  tier: string
  amountIdr: number
  status: string
  method?: string
  instructions: PaymentInstructionData | null
  paidAt: string | null
  expiresAt: string
  createdAt: string
}

interface SubscriptionData {
  current: { tier: string; status: string; expiresAt: string | null }
  plans: Plan[]
  orders: SubscriptionOrder[]
}

interface CheckoutResult {
  order: { id: string; invoiceNo: string; amountIdr: number; tier: string }
  mode: string
  instructions: PaymentInstructionData | null
}

const METHODS = [
  { value: 'bca_va', label: 'BCA Virtual Account' },
  { value: 'mandiri_va', label: 'Mandiri Virtual Account' },
  { value: 'bni_va', label: 'BNI Virtual Account' },
  { value: 'bri_va', label: 'BRI Virtual Account' },
  { value: 'qris', label: 'QRIS' },
  { value: 'gopay', label: 'GoPay' },
  { value: 'shopeepay', label: 'ShopeePay' },
]

export default function ResellerSubscription() {
  const { slug = '' } = useParams()
  const queryClient = useQueryClient()
  const [method, setMethod] = useState('bca_va')
  const [checkout, setCheckout] = useState<CheckoutResult | null>(null)

  const data = useQuery({
    queryKey: ['tenant-subscription', slug],
    queryFn: () => api.get<SubscriptionData>(`/api/t/${slug}/admin/subscription`),
  })

  const buy = useMutation({
    mutationFn: (planId: string) =>
      api.post<CheckoutResult>(`/api/t/${slug}/admin/subscription/checkout`, {
        planId,
        method,
      }),
    onSuccess: (result) => {
      setCheckout(result.mode === 'free' ? null : result)
      void queryClient.invalidateQueries({ queryKey: ['tenant-subscription', slug] })
      void queryClient.invalidateQueries({ queryKey: ['reseller-overview', slug] })
    },
  })

  const reconcile = useMutation({
    mutationFn: (id: string) => api.post(`/api/t/${slug}/admin/subscription/orders/${id}/reconcile`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tenant-subscription', slug] })
      void queryClient.invalidateQueries({ queryKey: ['reseller-overview', slug] })
    },
  })

  return (
    <ResellerLayout slug={slug} title="Langganan" subtitle="Kelola tier dan fitur tenant Anda.">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Tier aktif</p>
          <div className="mt-1 flex items-center gap-2">
            <Crown size={18} className="text-brand-600" />
            <span className="text-lg font-extrabold capitalize text-ink-900">{data.data?.current.tier ?? '—'}</span>
            <Badge tone={data.data?.current.status === 'active' ? 'green' : 'slate'}>
              {data.data?.current.status ?? '—'}
            </Badge>
          </div>
        </div>
        {data.data?.current.expiresAt ? (
          <p className="text-xs text-ink-500">Berlaku sampai {dateTime(data.data.current.expiresAt)}</p>
        ) : (
          <p className="text-xs text-ink-400">Tanpa batas waktu</p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-ink-200 bg-white px-4 py-3">
        <label className="text-xs font-semibold text-ink-600" htmlFor="pay-method">Metode pembayaran</label>
        <select id="pay-method" className="input w-auto py-1.5 text-xs" value={method} onChange={(e) => setMethod(e.target.value)}>
          {METHODS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
        <span className="text-[11px] text-ink-400">Nama tenant Anda yang tampil di instruksi pembayaran.</span>
      </div>

      {data.isLoading ? <div className="mt-5"><Spinner label="Memuat paket…" /></div> : null}
      {data.data ? (
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {data.data.plans.map((plan) => {
            const active = data.data?.current.tier === plan.tier
            return (
              <div key={plan.id} className={`card flex flex-col p-5 ${active ? 'ring-2 ring-brand-300' : ''}`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-extrabold">{plan.name}</h3>
                  {active ? <Badge tone="blue">Aktif</Badge> : null}
                </div>
                <p className="mt-2 text-xl font-bold">
                  {plan.priceIdr === 0 ? 'Gratis' : idr(plan.priceIdr)}
                  {plan.priceIdr > 0 ? <span className="text-xs font-normal text-ink-400"> / {plan.periodDays} hari</span> : null}
                </p>
                <ul className="mt-3 flex-1 space-y-1 text-[11px] text-ink-600">
                  {plan.featuresJson.map((feature) => <li key={feature}>• {feature}</li>)}
                </ul>
                <Button
                  className="mt-4 text-xs"
                  variant={active ? 'ghost' : 'primary'}
                  disabled={buy.isPending || active}
                  onClick={() => buy.mutate(plan.id)}
                >
                  {plan.priceIdr === 0 ? 'Aktifkan' : active ? 'Sedang dipakai' : 'Upgrade'}
                </Button>
              </div>
            )
          })}
        </div>
      ) : null}

      {buy.error ? (
        <div className="mt-4"><Alert tone="error">{(buy.error as Error).message}</Alert></div>
      ) : null}

      {checkout?.instructions ? (
        <div className="mt-6">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">Instruksi pembayaran</h2>
          <div className="max-w-2xl">
            <PaymentInstructions
              instructions={checkout.instructions}
              brand="Toeflynk"
              brandColor="#005fec"
              invoiceNo={checkout.order.invoiceNo}
            />
          </div>
        </div>
      ) : null}

      <h2 className="mb-3 mt-8 text-sm font-bold uppercase tracking-wide text-ink-500">Riwayat transaksi</h2>
      {data.data?.orders.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Tier</th>
                <th>Total</th>
                <th>Status</th>
                <th>Dibuat</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.data.orders.map((order) => (
                <tr key={order.id}>
                  <td className="font-mono text-[11px]">{order.invoiceNo}</td>
                  <td className="text-xs font-semibold capitalize">{order.tier}</td>
                  <td className="text-xs font-bold">{idr(order.amountIdr)}</td>
                  <td><StatusBadge status={order.status} /></td>
                  <td className="text-xs text-ink-500">{dateTime(order.createdAt)}</td>
                  <td className="text-right">
                    {order.status === 'pending' ? (
                      <Button
                        variant="ghost"
                        className="px-2 py-1 text-[11px]"
                        disabled={reconcile.isPending}
                        onClick={() => reconcile.mutate(order.id)}
                      >
                        <RefreshCw size={12} /> Perbarui
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="py-8 text-center text-sm text-ink-400">Belum ada transaksi langganan.</p>
      )}
    </ResellerLayout>
  )
}
