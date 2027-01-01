import { useQuery } from '@tanstack/react-query'
import { ArrowRight, FileBadge, ShieldAlert } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { Badge, EmptyState, Spinner, StatusBadge } from '../../components/ui'
import { StudentShell } from '../../layouts/StudentShell'
import { api } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { useI18n } from '../../lib/i18n'

interface AttemptRow {
  id: string
  examTitle: string
  examType: string
  status: string
  startedAt: string
  submittedAt: string | null
  totalScore: number | null
  band: number | null
  flagged: boolean
  integrityScore: number
  certificateSerial?: string | null
}

export default function StudentHistory() {
  const { slug = '' } = useParams()
  const { t } = useI18n()

  const { data, isLoading } = useQuery({
    queryKey: ['student-attempts', slug],
    queryFn: () => api.get<{ attempts: AttemptRow[] }>(`/api/t/${slug}/student/attempts`),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  const attempts = data?.attempts ?? []
  const done = attempts.filter((a) => a.status === 'graded' || a.status === 'submitted')

  return (
    <StudentShell slug={slug} title={t('student.history')}>
      {attempts.length === 0 ? (
        <EmptyState
          title={t('student.noHistory')}
          description="Selesaikan satu simulasi untuk melihat riwayat dan skor Anda di sini."
          action={
            <Link to={`/${slug}/app`} className="btn-primary">
              {t('student.startExam')}
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-ink-500">
            <span>
              {attempts.length} {t('student.history').toLowerCase()}
            </span>
            <span className="text-ink-300">•</span>
            <span>
              {done.length} {t('status.graded').toLowerCase()}
            </span>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('reseller.exam')}</th>
                  <th>{t('common.date')}</th>
                  <th>{t('student.score')}</th>
                  <th>{t('result.integrity')}</th>
                  <th>{t('common.status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {attempts.map((attempt) => {
                  const isIelts = attempt.examType === 'ielts_academic'
                  const isMarlins = attempt.examType === 'marlins'
                  const score = isIelts
                    ? attempt.band != null
                      ? (attempt.band / 10).toFixed(1)
                      : '—'
                    : attempt.totalScore != null
                      ? isMarlins
                        ? `${attempt.totalScore}%`
                        : attempt.totalScore
                      : '—'
                  return (
                    <tr key={attempt.id}>
                      <td>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{attempt.examTitle}</span>
                          {attempt.flagged ? (
                            <Badge tone="red">
                              <ShieldAlert size={11} className="mr-1 inline" />
                              {t('reseller.flagged')}
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="whitespace-nowrap text-xs text-ink-500">{dateTime(attempt.startedAt)}</td>
                      <td className="font-bold">{score}</td>
                      <td>
                        <span className={`text-xs font-bold ${attempt.integrityScore < 70 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {attempt.integrityScore}
                        </span>
                      </td>
                      <td>
                        <StatusBadge status={attempt.status} label={t(`status.${attempt.status}`)} />
                      </td>
                      <td className="text-right">
                        <div className="flex items-center justify-end gap-3">
                          {attempt.certificateSerial ? (
                            <Link
                              to={`/${slug}/app/sertifikat/${attempt.certificateSerial}`}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-ink-800"
                            >
                              <FileBadge size={13} /> {t('student.certificate')}
                            </Link>
                          ) : null}
                          {attempt.status === 'in_progress' ? (
                            <Link to={`/${slug}/app/ujian/${attempt.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
                              {t('student.continueExam')} <ArrowRight size={13} />
                            </Link>
                          ) : (
                            <Link to={`/${slug}/app/hasil/${attempt.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
                              {t('student.viewResult')} <ArrowRight size={13} />
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </StudentShell>
  )
}
