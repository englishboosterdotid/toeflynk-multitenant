import { useQuery } from '@tanstack/react-query'
import { Activity, AlertTriangle, BarChart3, Trophy } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Badge, EmptyState, Select, Spinner, Stat } from '../../components/ui'
import { api } from '../../lib/api'
import { dateOnly } from '../../lib/format'
import { useI18n, useTr } from '../../lib/i18n'
import { ResellerLayout, examLabel } from './ResellerLayout'

interface ExamRow {
  id: string
  title: string
  examType: string
}

interface AnalyticsData {
  summary: {
    attempts: number
    scored: number
    average: number
    highest: number
    lowest: number
    flagged: number
    pending: number
  }
  distribution: { label: string; count: number; start: number }[]
  sections: { skill: string; average: number; samples: number }[]
  trend: { month: string; average: number; count: number }[]
  top: {
    attemptId: string
    name: string
    email: string
    examTitle: string
    score: number
    flag: boolean
    submittedAt: string | null
  }[]
  exams: ExamRow[]
}

const skillLabel: Record<string, string> = {
  listening: 'Listening',
  structure: 'Structure',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking',
}

export default function ResellerAnalytics() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const tr = useTr()
  const [examId, setExamId] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['reseller-analytics', slug, examId],
    queryFn: () =>
      api.get<AnalyticsData>(`/api/t/${slug}/admin/analytics${examId ? `?examId=${examId}` : ''}`),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  if (!data) return <EmptyState title={tr('Analitik belum tersedia', 'Analytics not available yet')} />

  const { summary, distribution, sections, trend, top, exams } = data
  const maxBucket = Math.max(1, ...distribution.map((row) => row.count))
  const maxTrend = Math.max(1, ...trend.map((row) => row.count))
  const maxSection = Math.max(1, ...sections.map((row) => row.average))

  return (
    <ResellerLayout
      slug={slug}
      title={`${tr('Analitik ujian', 'Exam analytics')} · ${slug}`}
      subtitle={tr('Distribusi skor, bagian tersulit, tren, dan peserta terbaik', 'Score distribution, hardest sections, trends, and top performers')}
    >
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="w-full max-w-xs">
          <Select value={examId} onChange={(e) => setExamId(e.target.value)}>
            <option value="">{tr('Semua ujian', 'All exams')}</option>
            {exams.map((exam) => (
              <option key={exam.id} value={exam.id}>
                {exam.title} · {examLabel(exam.examType)}
              </option>
            ))}
          </Select>
        </div>
        <p className="text-xs text-ink-500">
          {tr(`${summary.scored} hasil dinilai dari ${summary.attempts} attempt`, `${summary.scored} graded results out of ${summary.attempts} attempts`)}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={tr('Rata-rata skor', 'Average score')} value={summary.average} hint={tr('Skor utama/ujian', 'Main score per exam')} icon={<BarChart3 size={18} />} />
        <Stat label={tr('Skor tertinggi', 'Highest score')} value={summary.highest} hint={tr(`Terendah ${summary.lowest}`, `Lowest ${summary.lowest}`)} icon={<Trophy size={18} />} />
        <Stat label={tr('Menunggu nilai', 'Awaiting grading')} value={summary.pending} hint={tr('Perlu penilaian manual', 'Needs manual grading')} icon={<Activity size={18} />} />
        <Stat label={tr('Attempt flagged', 'Flagged attempts')} value={summary.flagged} hint={tr('Masih dihitung dalam analitik', 'Still counted in analytics')} icon={<AlertTriangle size={18} />} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="text-sm font-bold text-ink-900">{tr('Distribusi skor', 'Score distribution')}</h2>
          <p className="mt-0.5 text-xs text-ink-500">{tr('Jumlah peserta per rentang skor', 'Number of students per score range')}</p>
          <div className="mt-5 space-y-3">
            {distribution.length === 0 ? (
              <p className="text-sm text-ink-500">{tr('Belum ada skor yang dinilai.', 'No graded scores yet.')}</p>
            ) : (
              distribution.map((row) => (
                <div key={row.label}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-ink-600">{row.label}</span>
                    <span className="text-ink-500">{row.count}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-ink-100">
                    <div
                      className="h-full rounded-full bg-brand-500"
                      style={{ width: `${Math.max(4, (row.count / maxBucket) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card p-5">
          <h2 className="text-sm font-bold text-ink-900">{tr('Bagian paling sulit', 'Hardest sections')}</h2>
          <p className="mt-0.5 text-xs text-ink-500">{tr('Rata-rata skor per bagian, dari terendah ke tertinggi', 'Average score per section, lowest to highest')}</p>
          <div className="mt-5 space-y-3">
            {sections.length === 0 ? (
              <p className="text-sm text-ink-500">{tr('Belum ada data bagian ujian.', 'No section data yet.')}</p>
            ) : (
              sections.map((row) => (
                <div key={row.skill} className="flex items-center gap-3">
                  <span className="w-24 shrink-0 text-xs font-semibold text-ink-600">
                    {skillLabel[row.skill] ?? row.skill}
                  </span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-ink-100">
                    <div
                      className="h-full rounded-full bg-amber-500"
                      style={{ width: `${Math.max(5, (row.average / maxSection) * 100)}%` }}
                    />
                  </div>
                  <span className="w-20 shrink-0 text-right text-xs font-bold">{row.average}</span>
                  <span className="w-16 shrink-0 text-right text-[11px] text-ink-400">{row.samples} {tr('data', 'samples')}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <div className="card p-5">
          <h2 className="text-sm font-bold text-ink-900">{tr('Tren 6 bulan', '6-month trend')}</h2>
          <p className="mt-0.5 text-xs text-ink-500">{tr('Rata-rata skor dan jumlah peserta', 'Average score and number of students')}</p>
          <div className="mt-5 flex h-44 items-end gap-3">
            {trend.length === 0 ? (
              <p className="text-sm text-ink-500">{tr('Belum ada tren.', 'No trend yet.')}</p>
            ) : (
              trend.map((row) => (
                <div key={row.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-[11px] font-bold text-ink-600">{row.average}</span>
                  <div
                    className="w-full rounded-t-lg bg-brand-200"
                    style={{ height: `${Math.max(8, (row.count / maxTrend) * 100)}%` }}
                    title={`${row.count} ${tr('peserta', 'students')}`}
                  />
                  <span className="text-[10px] text-ink-400">{row.month.slice(5)}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card p-5">
          <h2 className="text-sm font-bold text-ink-900">{tr('Peserta terbaik', 'Top performers')}</h2>
          <p className="mt-0.5 text-xs text-ink-500">{tr('Skor terbaik per peserta', 'Best score per student')}</p>
          <div className="table-wrap mt-4">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{tr('Peserta', 'Student')}</th>
                  <th>{tr('Ujian', 'Exam')}</th>
                  <th>{tr('Skor', 'Score')}</th>
                  <th>{tr('Tanggal', 'Date')}</th>
                </tr>
              </thead>
              <tbody>
                {top.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-sm text-ink-500">{tr('Belum ada peserta.', 'No students yet.')}</td>
                  </tr>
                ) : (
                  top.map((row, index) => (
                    <tr key={row.attemptId}>
                      <td className="font-bold text-ink-500">{index + 1}</td>
                      <td>
                        <span className="font-semibold">{row.name}</span>
                        <span className="block text-[11px] text-ink-400">{row.email}</span>
                      </td>
                      <td className="text-xs text-ink-500">{row.examTitle}</td>
                      <td className="font-bold">{row.score}</td>
                      <td className="whitespace-nowrap text-xs text-ink-500">
                        {row.submittedAt ? dateOnly(row.submittedAt) : '—'}
                        {row.flag ? <Badge tone="amber">flag</Badge> : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ResellerLayout>
  )
}
