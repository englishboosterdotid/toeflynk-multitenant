import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, ExternalLink, QrCode, Search } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Spinner, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { dateOnly } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface CertificateRow {
  id: string
  serial: string
  verifyCode: string
  holderName: string
  examType: string
  scoreLabel: string
  status: string
  issuedAt: string
  revokedReason: string | null
}

export default function ResellerCertificates() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const queryClient = useQueryClient()

  const [query, setQuery] = useState('')
  const [revoking, setRevoking] = useState<CertificateRow | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['reseller-certificates', slug],
    queryFn: () => api.get<{ certificates: CertificateRow[] }>(`/api/t/${slug}/admin/certificates`),
  })

  const revoke = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/admin/certificates/${revoking?.id}/revoke`, { reason }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['reseller-certificates', slug] })
      setRevoking(null)
      setReason('')
      setError('')
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal mencabut sertifikat'),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />

  const rows = (data?.certificates ?? []).filter((row) => {
    if (!query.trim()) return true
    const needle = query.toLowerCase()
    return row.holderName.toLowerCase().includes(needle) || row.serial.toLowerCase().includes(needle)
  })

  return (
    <ResellerLayout slug={slug} title={`${t('reseller.certificates')} · ${slug}`} subtitle="Terbitkan, verifikasi, dan cabut sertifikat">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari nama atau nomor seri…" className="pl-9" />
        </div>
        <p className="text-xs font-semibold text-ink-500">{rows.length} sertifikat</p>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="Belum ada sertifikat"
          description="Sertifikat otomatis terbit setelah peserta menyelesaikan ujian dan hasilnya dinilai."
        />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Nomor seri</th>
                <th>{t('common.name')}</th>
                <th>{t('reseller.exam')}</th>
                <th>{t('student.score')}</th>
                <th>{t('common.date')}</th>
                <th>{t('common.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold">{row.serial}</span>
                      {row.status === 'valid' ? <Badge tone="green">QR</Badge> : null}
                    </div>
                  </td>
                  <td className="font-semibold">{row.holderName}</td>
                  <td className="text-xs text-ink-500">{row.examType}</td>
                  <td className="font-bold">{row.scoreLabel}</td>
                  <td className="whitespace-nowrap text-xs text-ink-500">{dateOnly(row.issuedAt)}</td>
                  <td>
                    <StatusBadge status={row.status} label={t(`status.${row.status}`)} />
                    {row.revokedReason ? <p className="mt-1 max-w-40 truncate text-[11px] text-rose-500">{row.revokedReason}</p> : null}
                  </td>
                  <td className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <a
                        href={`/v/${row.verifyCode}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                      >
                        <QrCode size={13} /> Verifikasi
                      </a>
                      <a
                        href={`/api/public/verify/${row.verifyCode}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-ink-800"
                      >
                        <ExternalLink size={13} />
                      </a>
                      {row.status === 'valid' ? (
                        <button
                          onClick={() => {
                            setRevoking(row)
                            setError('')
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline"
                        >
                          <Ban size={13} /> {t('reseller.revoke')}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(revoking)}
        onClose={() => setRevoking(null)}
        title={t('reseller.revoke')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevoking(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => revoke.mutate()} disabled={reason.trim().length < 3 || revoke.isPending}>
              {t('reseller.revoke')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-600">
            Sertifikat <span className="font-mono font-bold">{revoking?.serial}</span> atas nama{' '}
            <span className="font-semibold">{revoking?.holderName}</span> akan ditandai tidak valid.
          </p>
          <Field label={t('reseller.revokeReason')}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Contoh: kesalahan data peserta" />
          </Field>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>
    </ResellerLayout>
  )
}
