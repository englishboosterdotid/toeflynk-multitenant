import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { useState } from 'react'
import { Alert, Button, Field, Input, Modal, Spinner, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { dateOnly, idr } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

interface PayoutRow {
  id: string
  tenantName: string
  tenantSlug: string
  amountIdr: number
  bankName: string
  accountNumber: string
  accountHolder: string
  status: string
  note: string | null
  proofUrl: string | null
  createdAt: string
  reviewedAt: string | null
}

export default function SuperPayouts() {
  const { t } = useI18n()
  const queryClient = useQueryClient()

  const [approving, setApproving] = useState<PayoutRow | null>(null)
  const [proofUrl, setProofUrl] = useState('')
  const [rejecting, setRejecting] = useState<PayoutRow | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['super-payouts'],
    queryFn: () => api.get<{ payouts: PayoutRow[] }>('/api/admin/payouts'),
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['super-payouts'] })
    void queryClient.invalidateQueries({ queryKey: ['super-overview'] })
  }

  const approve = useMutation({
    mutationFn: () => api.post(`/api/admin/payouts/${approving?.id}/approve`, { proofUrl: proofUrl || undefined }),
    onSuccess: () => {
      setApproving(null)
      setProofUrl('')
      setError('')
      refresh()
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal menyetujui'),
  })

  const reject = useMutation({
    mutationFn: () => api.post(`/api/admin/payouts/${rejecting?.id}/reject`, { note }),
    onSuccess: () => {
      setRejecting(null)
      setNote('')
      setError('')
      refresh()
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal menolak'),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  const payouts = data?.payouts ?? []
  const pending = payouts.filter((row) => row.status === 'pending')

  return (
    <SuperLayout title={t('nav.payouts')} subtitle={`${pending.length} menunggu review · ${payouts.length} total`}>
      {error && !approving && !rejecting ? <Alert tone="error">{error}</Alert> : null}

      <div className="table-wrap mt-1">
        <table className="table">
          <thead>
            <tr>
              <th>Reseller</th>
              <th>{t('reseller.amount')}</th>
              <th>Rekening</th>
              <th>{t('common.date')}</th>
              <th>{t('common.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {payouts.map((row) => (
              <tr key={row.id}>
                <td>
                  <p className="font-semibold">{row.tenantName}</p>
                  <p className="text-[11px] text-ink-400">/{row.tenantSlug}</p>
                </td>
                <td className="font-bold">{idr(row.amountIdr)}</td>
                <td className="text-xs text-ink-500">
                  {row.bankName} · {row.accountNumber}
                  <br />
                  {row.accountHolder}
                </td>
                <td className="whitespace-nowrap text-xs text-ink-500">{dateOnly(row.createdAt)}</td>
                <td>
                  <StatusBadge status={row.status} label={t(`reseller.payout${row.status === 'pending' ? 'Pending' : row.status === 'paid' ? 'Paid' : 'Rejected'}`)} />
                  {row.note ? <p className="mt-1 max-w-40 truncate text-[11px] text-rose-500">{row.note}</p> : null}
                  {row.proofUrl ? (
                    <a href={row.proofUrl} target="_blank" rel="noreferrer" className="mt-1 block text-[11px] font-semibold text-brand-600 hover:underline">
                      Bukti transfer
                    </a>
                  ) : null}
                </td>
                <td className="text-right">
                  {row.status === 'pending' ? (
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        className="px-2.5 py-1 text-[11px]"
                        onClick={() => {
                          setApproving(row)
                          setProofUrl('')
                          setError('')
                        }}
                      >
                        <Check size={12} /> {t('super.approve')}
                      </Button>
                      <Button
                        variant="ghost"
                        className="px-2.5 py-1 text-[11px]"
                        onClick={() => {
                          setRejecting(row)
                          setNote('')
                          setError('')
                        }}
                      >
                        <X size={12} /> {t('super.reject')}
                      </Button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-ink-400">{row.reviewedAt ? dateOnly(row.reviewedAt) : '—'}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {payouts.length === 0 ? <p className="py-10 text-center text-sm text-ink-400">{t('common.empty')}</p> : null}
      </div>

      <Modal
        open={Boolean(approving)}
        onClose={() => setApproving(null)}
        title={t('super.approve')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setApproving(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => approve.mutate()} disabled={approve.isPending}>
              {t('super.approve')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-600">
            Setujui pencairan <span className="font-bold">{idr(approving?.amountIdr ?? 0)}</span> untuk{' '}
            <span className="font-semibold">{approving?.tenantName}</span>.
          </p>
          <div className="rounded-xl bg-ink-50 px-3 py-2.5 text-xs text-ink-600">
            {approving?.bankName} · {approving?.accountNumber} · {approving?.accountHolder}
          </div>
          <Field label={t('super.proof')} hint="Opsional — tautan bukti transfer.">
            <Input value={proofUrl} onChange={(e) => setProofUrl(e.target.value)} placeholder="https://…" />
          </Field>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(rejecting)}
        onClose={() => setRejecting(null)}
        title={t('super.reject')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejecting(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => reject.mutate()} disabled={note.trim().length < 3 || reject.isPending}>
              {t('super.reject')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label={t('reseller.reason')}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Alasan penolakan…" />
          </Field>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>
    </SuperLayout>
  )
}
