import { useQuery } from '@tanstack/react-query'
import { BadgeCheck, ChevronLeft, Printer } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { Button, Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { dateOnly } from '../../lib/format'
import { useI18n } from '../../lib/i18n'

interface CertificateTemplate {
  title: string
  subtitle: string
  awardLabel: string
  body: string
  footer: string
  validityLabel: string
  numberPrefix: string
  underTheAuspiecesOf: string | null
  logoUrl: string | null
  backgroundUrl: string | null
  fontFamily: 'sans' | 'serif'
  showQr: boolean
  showSerial: boolean
}

interface CertificatePayload {
  certificateTemplate: CertificateTemplate
  certificate: {
    serial: string
    verifyCode: string
    holderName: string
    examTitle: string
    examType: string
    scoreLabel: string
    issuedAt: string
    status: string
    revokedReason: string | null
  }
  qr: string
  verifyUrl: string
  tenant: { name: string; logoUrl: string | null; brand: any }
}

export default function CertificatePage() {
  const { slug = '', serial = '' } = useParams()
  const { t } = useI18n()

  const { data, isLoading } = useQuery({
    queryKey: ['certificate', slug, serial],
    queryFn: () => api.get<CertificatePayload>(`/api/t/${slug}/student/certificate/${serial}`),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  if (!data) return <div className="p-10 text-center text-sm text-ink-500">Sertifikat tidak ditemukan.</div>

  const primary = data.tenant.brand?.primary ?? '#1d4ed8'
  const secondary = data.tenant.brand?.secondary ?? '#0f172a'
  const tmpl = data.certificateTemplate
  const displayLogo = tmpl.logoUrl || data.tenant.logoUrl

  return (
    <div className="min-h-screen bg-ink-100 py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-5 flex max-w-5xl items-center justify-between px-5 no-print">
        <Link to={`/${slug}/app`} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-600 hover:text-ink-900">
          <ChevronLeft size={16} /> {t('student.backToDashboard')}
        </Link>
        <Button onClick={() => window.print()}>
          <Printer size={16} /> {t('result.print')}
        </Button>
      </div>

      <div
        className="certificate-sheet relative mx-auto w-full max-w-5xl overflow-hidden rounded-2xl bg-white p-10 shadow-xl"
        style={{
          borderTop: `10px solid ${primary}`,
          fontFamily: tmpl.fontFamily === 'serif' ? 'Georgia, "Times New Roman", serif' : undefined,
        }}
      >
        {tmpl.backgroundUrl ? (
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage: `url("${tmpl.backgroundUrl.replace(/"/g, '%22')}")`,
              backgroundPosition: 'center',
              backgroundSize: 'cover',
            }}
          />
        ) : (
          <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full opacity-[0.06]" style={{ background: primary }} />
        )}
        <div className="relative">
          <div className="flex items-start justify-between gap-6">
            <div className="flex items-center gap-3">
              {displayLogo ? (
                <img src={displayLogo} alt="" className="h-12 w-12 rounded-lg object-cover" />
              ) : (
                <span className="grid h-12 w-12 place-items-center rounded-xl text-lg font-extrabold text-white" style={{ background: primary }}>
                  {data.tenant.name.slice(0, 1)}
                </span>
              )}
              <div>
                <p className="text-sm font-extrabold uppercase tracking-wide">{data.tenant.name}</p>
                <p className="text-xs text-ink-400">{tmpl.subtitle}</p>
              </div>
            </div>
            <div className="text-right text-xs text-ink-400">
              {tmpl.showSerial ? <p className="font-mono text-sm font-bold text-ink-700">{data.certificate.serial}</p> : null}
              <p>{dateOnly(data.certificate.issuedAt)}</p>
            </div>
          </div>

          <div className="mt-10 text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-ink-400">{tmpl.title}</p>
            <p className="mt-3 text-sm text-ink-500">{tmpl.awardLabel}</p>
            <h1 className="mt-1 text-4xl font-extrabold" style={{ color: secondary }}>
              {data.certificate.holderName}
            </h1>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-ink-500">
              {tmpl.body} <strong>{data.certificate.examTitle}</strong> dengan hasil:
            </p>
            <p className="mt-4 text-5xl font-extrabold" style={{ color: primary }}>
              {data.certificate.scoreLabel}
            </p>
            <p className="mt-2 text-[11px] uppercase tracking-wide text-ink-400">{tmpl.validityLabel}</p>
          </div>

          <div className="mt-10 flex items-end justify-between gap-6">
            <div className="flex items-center gap-4">
              {tmpl.showQr ? (
                <img src={data.qr} alt="QR verifikasi" className="h-28 w-28 rounded-lg border border-ink-100 p-1" />
              ) : null}
              <div className="max-w-xs text-[11px] leading-relaxed text-ink-500">
                <p className="flex items-center gap-1 font-semibold text-ink-700">
                  <BadgeCheck size={14} style={{ color: primary }} /> Sertifikat terverifikasi
                </p>
                {tmpl.underTheAuspiecesOf ? (
                  <p className="mt-1 font-semibold text-ink-600">
                    Under the Auspices of: {tmpl.underTheAuspiecesOf}
                  </p>
                ) : null}
                <p className="mt-1">{tmpl.footer}</p>
                <p className="mt-1 break-all font-mono text-[10px] text-ink-400">{data.verifyUrl}</p>
              </div>
            </div>
            <div className="text-center">
              <p className="mb-2 text-[11px] text-ink-400">Kode verifikasi</p>
              <p className="font-mono text-sm font-bold tracking-[0.2em]">{data.certificate.verifyCode}</p>
            </div>
          </div>

          {data.certificate.status === 'revoked' ? (
            <div className="mt-6 rounded-xl bg-rose-50 px-4 py-3 text-center text-sm font-bold text-rose-700">
              SERTIFIKAT DICABUT — {data.certificate.revokedReason}
            </div>
          ) : null}
        </div>
      </div>

      <p className="mx-auto mt-4 max-w-5xl px-5 text-center text-[11px] text-ink-400 no-print">
        Gunakan tombol cetak lalu pilih “Simpan sebagai PDF” untuk menyimpan sertifikat.
      </p>
    </div>
  )
}
