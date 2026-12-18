import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, Wallet } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Button, Field, Input, Modal, Pager, Spinner, Stat, StatusBadge } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateTime, idr } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface LedgerRow {
  id: string
  type: string
  amountIdr: number
  balanceAfter: number
  memo: string | null
  createdAt: string
}

interface Payout {
  id: string
  amountIdr: number
  method: string
  status: string
  note: string | null
  createdAt: string
  accountJson: { bank: string; number: string; holder: string } | null
}

export default function ResellerLedger() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(1)
  const [form, setForm] = useState({ amountIdr: 50000, bank: 'BCA', number: '', holder: '' })

  const ledger = useQuery({
    queryKey: ['reseller-ledger', slug, page],
    queryFn: () =>
      api.get<{ ledger: LedgerRow[]; total: number; page: number; limit: number; balanceIdr: number }>(
        `/api/t/${slug}/admin/ledger?page=${page}&limit=50`,
      ),
  })
  const payouts = useQuery({ queryKey: ['reseller-payouts', slug], queryFn: () => api.get<{ payouts: Payout[]; balanceIdr: number }>(`/api/t/${slug}/admin/payouts`) })

  const request = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/admin/payouts`, { ...form, amountIdr: Number(form.amountIdr) }),
    onSuccess: () => {
      setOpen(false)
      queryClient.invalidateQueries({ queryKey: ['reseller-payouts', slug] })
      queryClient.invalidateQueries({ queryKey: ['reseller-ledger', slug] })
    },
  })

  if (ledger.isLoading) return <Spinner label={t('common.loading')} />
  const balance = ledger.data?.balanceIdr ?? 0

  return (
    <ResellerLayout slug={slug} title={`${t('nav.ledger')} · ${slug}`} subtitle={t('reseller.balance')}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label={t('reseller.balance')} value={idr(balance)} icon={<Wallet size={18} />} />
        <Stat label={t('nav.payouts')} value={(payouts.data?.payouts ?? []).filter((p) => p.status === 'pending').length} hint={t('reseller.payoutPending')} icon={<Banknote size={18} />} />
        <div className="card flex flex-col justify-center p-5">
          <Button onClick={() => setOpen(true)} disabled={balance < 50000}>{t('reseller.requestPayout')}</Button>
          <p className="mt-2 text-center text-[11px] text-ink-400">{t('reseller.minPayout')}</p>
        </div>
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-2">
        <div className="card">
          <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">{t('nav.payouts')}</h2>
          <div className="mt-3 space-y-3">
            {(payouts.data?.payouts ?? []).map((payout) => (
              <div key={payout.id} className="flex items-center justify-between gap-3 border-b border-ink-100 pb-3 last:border-0 last:pb-0">
                <div>
                  <p className="text-sm font-semibold">{idr(payout.amountIdr)}</p>
                  <p className="text-[11px] text-ink-400">
                    {payout.accountJson ? `${payout.accountJson.bank} · ${payout.accountJson.number}` : payout.method} · {dateTime(payout.createdAt)}
                  </p>
                  {payout.note ? <p className="text-[11px] text-rose-500">{payout.note}</p> : null}
                </div>
                <StatusBadge status={payout.status} label={t(`status.${payout.status}`)} />
              </div>
            ))}
            {(payouts.data?.payouts ?? []).length === 0 ? <p className="text-sm text-ink-400">{t('common.empty')}</p> : null}
          </div>
        </div>

        <div className="card">
          <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">{t('nav.ledger')}</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('common.date')}</th>
                  <th>Keterangan</th>
                  <th>Nominal</th>
                  <th>Saldo</th>
                </tr>
              </thead>
              <tbody>
                {(ledger.data?.ledger ?? []).map((row) => (
                  <tr key={row.id}>
                    <td className="text-xs text-ink-500">{dateTime(row.createdAt)}</td>
                    <td className="text-sm">{row.memo ?? row.type}</td>
                    <td className={`font-semibold ${row.amountIdr < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {row.amountIdr < 0 ? '−' : '+'}{idr(Math.abs(row.amountIdr))}
                    </td>
                    <td className="text-xs text-ink-500">{idr(row.balanceAfter)}</td>
                  </tr>
                ))}
                {(ledger.data?.ledger ?? []).length === 0 ? (
                  <tr><td colSpan={4} className="text-center text-sm text-ink-400">{t('common.empty')}</td></tr>
                ) : null}
              </tbody>
            </table>
            <Pager page={page} total={ledger.data?.total ?? 0} limit={50} onPage={setPage} label="transaksi" labelEn="transactions" />
          </div>
        </div>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('reseller.requestPayout')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button disabled={!form.number || !form.holder || request.isPending} onClick={() => request.mutate()}>
              {request.isPending ? t('common.loading') : t('common.submit')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('reseller.amount')} hint={`${t('reseller.balance')}: ${idr(balance)}`}>
            <Input type="number" value={form.amountIdr} onChange={(e) => setForm({ ...form, amountIdr: Number(e.target.value) })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('reseller.bank')}>
              <Input value={form.bank} onChange={(e) => setForm({ ...form, bank: e.target.value })} />
            </Field>
            <Field label={t('reseller.accountNumber')}>
              <Input value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} />
            </Field>
          </div>
          <Field label={t('reseller.holder')}>
            <Input value={form.holder} onChange={(e) => setForm({ ...form, holder: e.target.value })} />
          </Field>
          {request.error ? <Alert tone="error">{request.error instanceof ApiError ? request.error.message : 'Gagal'}</Alert> : null}
        </div>
      </Modal>
    </ResellerLayout>
  )
}
