import { useMutation, useQuery } from '@tanstack/react-query'
import { Award, ChevronLeft, ListChecks, Printer, RefreshCw, ShieldAlert } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Alert, Badge, Button, Spinner, StatusBadge } from '../../components/ui'
import { StudentShell } from '../../layouts/StudentShell'
import { api } from '../../lib/api'
import { getDeviceFingerprint } from '../../lib/device'
import { dateTime } from '../../lib/format'
import { useI18n } from '../../lib/i18n'

interface ResultPayload {
  examId: string
  kkm: {
    passingScore: number | null
    belowKkm: boolean
    autoRetake: boolean
    canRetake: boolean
  }
  attempt: {
    id: string
    status: string
    startedAt: string
    submittedAt: string | null
    totalScore: number | null
    band: number | null
    integrityScore: number
    flagged: boolean
    examTitle: string
    examType: string
  }
  scoreLabel: string
  sections: { skill: string; raw: number; maxRaw: number; score: number | null; label: string }[]
  parts: { partId: string; code: string; name: string; correct: number; total: number }[]
  level: { level: string; description: string; tone: string } | null
  violations: { type: string; severity: string; at: string; label: string }[]
  certificate: { serial: string; verifyCode: string; status: string; verifyUrl: string; qr: string } | null
}

export default function ResultPage() {
  const { slug = '', id = '' } = useParams()
  const { t } = useI18n()
  const navigate = useNavigate()

  const { data, isLoading } = useQuery({
    queryKey: ['result', slug, id],
    queryFn: () => api.get<ResultPayload>(`/api/t/${slug}/student/results/${id}`),
  })

  const retake = useMutation({
    mutationFn: (examId: string) =>
      api.post<{ attempt: { id: string } }>(`/api/t/${slug}/student/attempts`, {
        examId,
        deviceFingerprint: getDeviceFingerprint(),
      }),
    onSuccess: (result) => navigate(`/${slug}/app/ujian/${result.attempt.id}`),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  if (!data) return <div className="p-10 text-center text-sm text-ink-500">{t('result.notFound')}</div>

  const isIelts = data.attempt.examType === 'ielts_academic'
  const isMarlins = data.attempt.examType === 'marlins'
  const kkmLabel =
    data.kkm.passingScore != null
      ? isIelts
        ? (data.kkm.passingScore / 10).toFixed(1)
        : isMarlins
          ? `${data.kkm.passingScore}%`
          : String(data.kkm.passingScore)
      : null

  return (
    <StudentShell slug={slug} title={t('result.title')}>
      <style>{`
        @media print {
          body header, body nav, .no-print { display: none !important; }
          body { background: #fff !important; }
          main { padding: 0 !important; }
          .card { box-shadow: none !important; break-inside: avoid; }
        }
      `}</style>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link to={`/${slug}/app`} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-500 hover:text-ink-800">
          <ChevronLeft size={16} /> {t('student.backToDashboard')}
        </Link>
        <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => window.print()}>
          <Printer size={14} /> {t('result.printPdf')}
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <div className="card overflow-hidden p-0">
          <div className="bg-ink-900 px-6 py-7 text-white">
            <p className="text-xs font-semibold uppercase tracking-wider text-white/50">{data.attempt.examTitle}</p>
            <p className="mt-3 text-5xl font-extrabold">
              {isIelts
                ? data.attempt.band != null
                  ? (data.attempt.band / 10).toFixed(1)
                  : '—'
                : data.attempt.totalScore != null
                  ? isMarlins
                    ? `${data.attempt.totalScore}%`
                    : data.attempt.totalScore
                  : '—'}
            </p>
            <p className="mt-1 text-xs text-white/60">
              {isIelts ? t('result.band') : isMarlins ? 'Persentase' : t('result.totalScore')}
            </p>
            {data.level ? (
              <div className="mt-3">
                <span className="inline-flex items-center rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white">
                  {data.level.level}
                </span>
                <p className="mt-1.5 text-[11px] text-white/50">{data.level.description}</p>
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <StatusBadge status={data.attempt.status} label={t(`status.${data.attempt.status}`)} />
              {data.attempt.flagged ? <Badge tone="red">{t('student.flagged')}</Badge> : null}
              {kkmLabel ? (
                <Badge tone={data.kkm.belowKkm ? 'red' : 'green'}>
                  KKM {kkmLabel} · {data.kkm.belowKkm ? 'Di bawah KKM' : 'Lulus'}
                </Badge>
              ) : null}
            </div>
          </div>
          <div className="space-y-3 px-6 py-5 text-sm">
            <div className="flex justify-between">
              <span className="text-ink-500">{t('result.integrity')}</span>
              <span className={`font-bold ${data.attempt.integrityScore < 70 ? 'text-rose-600' : 'text-emerald-600'}`}>
                {data.attempt.integrityScore}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-500">{t('result.violations')}</span>
              <span className="font-bold">{data.violations.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-500">{t('common.date')}</span>
              <span className="text-right text-xs font-semibold">{dateTime(data.attempt.submittedAt ?? data.attempt.startedAt)}</span>
            </div>
          </div>
          {data.certificate ? (
            <div className="border-t border-ink-100 px-6 py-4">
              <Link to={`/${slug}/app/sertifikat/${data.certificate.serial}`} className="btn-primary w-full">
                <Award size={16} /> {t('student.certificate')}
              </Link>
              <p className="mt-2 text-center text-[11px] text-ink-400">
                {data.certificate.serial} · {data.certificate.status}
              </p>
            </div>
          ) : (
            <div className="border-t border-ink-100 px-6 py-4 text-center text-xs text-ink-400">
              {t('student.waitingGrade')}
            </div>
          )}
        </div>

        <div className="space-y-5">
          {data.attempt.status === 'submitted' ? (
            <Alert tone="warn">{t('result.pending')}</Alert>
          ) : null}

          {data.kkm.belowKkm && kkmLabel ? (
            <div className="no-print rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm font-bold text-amber-900">Nilai Anda di bawah KKM ({kkmLabel})</p>
              {data.kkm.canRetake ? (
                <>
                  <p className="mt-1 text-xs text-amber-800">
                    {data.kkm.autoRetake
                      ? 'Paket Anda masih memiliki kuota percobaan. Anda dapat langsung mengulang ujian.'
                      : 'Anda masih memiliki kuota percobaan untuk ujian ini.'}
                  </p>
                  <Button className="mt-3 px-3 py-1.5 text-xs" disabled={retake.isPending} onClick={() => retake.mutate(data.examId)}>
                    <RefreshCw size={14} /> {retake.isPending ? t('common.loading') : 'Ulangi ujian'}
                  </Button>
                </>
              ) : (
                <p className="mt-1 text-xs text-amber-800">
                  Kuota percobaan Anda sudah habis. Hubungi pengajar untuk menambah paket percobaan.
                </p>
              )}
              {retake.error ? (
                <p className="mt-2 text-xs font-semibold text-rose-600">
                  {retake.error instanceof Error ? retake.error.message : 'Gagal memulai ujian ulang'}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="card">
            <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">{t('result.sections')}</h2>
            <div className="mt-4 space-y-4">
              {data.sections.map((section) => {
                const pct = section.maxRaw ? Math.round((section.raw / section.maxRaw) * 100) : 0
                return (
                  <div key={section.skill}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold capitalize">{section.skill}</span>
                      <span className="font-bold">{section.label}</span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-ink-100">
                      <div className="h-2 rounded-full bg-brand-600" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-1 text-[11px] text-ink-400">
                      {t('result.correct')}: {section.raw}/{section.maxRaw}
                    </p>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="card">
            <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">{t('result.perPart')}</h2>
            <div className="mt-3 divide-y divide-ink-100">
              {data.parts.map((part) => (
                <div key={part.partId} className="flex items-center justify-between py-2 text-sm">
                  <span className="text-ink-600">{part.name}</span>
                  <span className="font-semibold">
                    {part.correct}/{part.total}
                  </span>
                </div>
              ))}
            </div>
            {data.attempt.status !== 'in_progress' ? (
              <Link to={`/${slug}/app/hasil/${data.attempt.id}/review`} className="btn-ghost mt-4 w-full">
                <ListChecks size={16} /> {t('result.reviewAnswers')}
              </Link>
            ) : null}
          </div>

          {data.violations.length ? (
            <div className="card">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink-500">
                <ShieldAlert size={15} /> {t('result.violations')}
              </h2>
              <ul className="mt-3 space-y-2 text-sm">
                {data.violations.map((v, i) => (
                  <li key={i} className="flex items-center justify-between gap-3">
                    <span className={v.severity === 'major' ? 'text-rose-600' : 'text-ink-600'}>{v.label}</span>
                    <span className="text-xs text-ink-400">{dateTime(v.at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </StudentShell>
  )
}
