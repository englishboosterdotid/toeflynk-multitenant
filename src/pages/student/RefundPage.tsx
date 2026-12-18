import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Field, Select, Spinner, StatusBadge, Textarea } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateTime, idr } from '../../lib/format'
import { useTr } from '../../lib/i18n'
import { StudentShell } from '../../layouts/StudentShell'
import { useParams } from 'react-router-dom'
import { useState } from 'react'

interface OrderOption {
  id: string
  invoiceNo: string
  packageName: string
  amountIdr: number
  status: string
  createdAt: string
}

interface RefundRow {
  id: string
  invoiceNo: string
  amountIdr: number
  reason: string
  status: 'pending' | 'approved' | 'rejected'
  reviewNote: string | null
  createdAt: string
  reviewedAt: string | null
}

export default function StudentRefundPage() {
  const { slug = '' } = useParams()
  const tr = useTr()
  const queryClient = useQueryClient()
  const [orderId, setOrderId] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const orders = useQuery({
    queryKey: ['student-orders', slug],
    queryFn: () => api.get<{ orders: OrderOption[] }>(`/api/t/${slug}/student/orders`),
  })
  const refunds = useQuery({
    queryKey: ['student-refunds', slug],
    queryFn: () => api.get<{ refunds: RefundRow[] }>(`/api/t/${slug}/student/refunds`),
  })

  const eligible = (orders.data?.orders ?? []).filter((order) => order.status === 'paid' || order.status === 'fulfilled')

  const submit = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/student/refunds`, { orderId, reason }),
    onSuccess: () => {
      setNotice(tr('Pengajuan refund terkirim. Penyelenggara akan meninjaunya.', 'Refund request submitted. The organiser will review it.'))
      setError('')
      setOrderId('')
      setReason('')
      queryClient.invalidateQueries({ queryKey: ['student-refunds', slug] })
    },
    onError: (err) => {
      setNotice('')
      setError(err instanceof ApiError ? err.message : tr('Gagal mengajukan refund', 'Failed to submit refund request'))
    },
  })

  return (
    <StudentShell slug={slug} title={tr('Pengajuan refund', 'Refund request')}>
      <div className="mx-auto max-w-3xl space-y-5">
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}

        <div className="card p-6">
          <h2 className="text-sm font-bold text-ink-900">{tr('Ajukan refund', 'Request a refund')}</h2>
          <p className="mt-1 text-xs text-ink-500">
            {tr(
              'Hanya pesanan yang sudah dibayar yang bisa diajukan. Keputusan sepenuhnya di tangan Penyelenggara; akses yang sudah dipakai umumnya tidak dapat direfund (lihat Kebijakan Refund).',
              'Only paid orders can be submitted. The decision rests with the organiser; access that has already been used is generally non-refundable (see the Refund Policy).',
            )}
          </p>
          <div className="mt-4 space-y-4">
            <Field label={tr('Pesanan', 'Order')}>
              <Select value={orderId} onChange={(event) => setOrderId(event.target.value)}>
                <option value="">{tr('— Pilih pesanan —', '— Select an order —')}</option>
                {eligible.map((order) => (
                  <option key={order.id} value={order.id}>
                    {order.invoiceNo} · {order.packageName} · {idr(order.amountIdr)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tr('Alasan', 'Reason')} hint={tr('Minimal 10 karakter.', 'At least 10 characters.')}>
              <Textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={4}
                maxLength={500}
                placeholder={tr('Jelaskan mengapa Anda meminta refund…', 'Explain why you are requesting a refund…')}
              />
            </Field>
            <Button
              disabled={!orderId || reason.trim().length < 10 || submit.isPending}
              onClick={() => submit.mutate()}
            >
              {submit.isPending ? tr('Mengirim…', 'Submitting…') : tr('Kirim pengajuan', 'Submit request')}
            </Button>
          </div>
        </div>

        <div className="card p-6">
          <h2 className="text-sm font-bold text-ink-900">{tr('Riwayat pengajuan', 'Request history')}</h2>
          {refunds.isLoading ? (
            <Spinner label={tr('Memuat…', 'Loading…')} />
          ) : (refunds.data?.refunds ?? []).length === 0 ? (
            <p className="mt-3 text-xs text-ink-400">{tr('Belum ada pengajuan refund.', 'No refund requests yet.')}</p>
          ) : (
            <div className="table-wrap mt-3">
              <table className="table">
                <thead>
                  <tr>
                    <th>{tr('Invoice', 'Invoice')}</th>
                    <th>{tr('Alasan', 'Reason')}</th>
                    <th>{tr('Status', 'Status')}</th>
                    <th>{tr('Waktu', 'Date')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(refunds.data?.refunds ?? []).map((row) => (
                    <tr key={row.id}>
                      <td className="text-xs font-medium">{row.invoiceNo}</td>
                      <td className="max-w-sm truncate text-xs text-ink-600" title={row.reason}>{row.reason}</td>
                      <td>
                        <StatusBadge
                          status={row.status === 'approved' ? 'paid' : row.status === 'rejected' ? 'failed' : 'pending'}
                          label={
                            row.status === 'approved'
                              ? tr('Disetujui', 'Approved')
                              : row.status === 'rejected'
                                ? tr('Ditolak', 'Rejected')
                                : tr('Menunggu', 'Pending')
                          }
                        />
                        {row.reviewNote ? <p className="mt-1 max-w-xs text-[11px] text-ink-500">{row.reviewNote}</p> : null}
                      </td>
                      <td className="whitespace-nowrap text-[11px] text-ink-500">{dateTime(row.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </StudentShell>
  )
}
