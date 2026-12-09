import { useQuery } from '@tanstack/react-query'
import { Activity, AlertTriangle, BarChart3, Trophy } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Badge, EmptyState, Select, Spinner, Stat } from '../../components/ui'
import { api } from '../../lib/api'
import { dateOnly } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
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
  const [examId, setExamId] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['reseller-analytics', slug, examId],
    queryFn: () =>
      api.get<AnalyticsData>(`/api/t/${slug}/admin/analytics${examId ? `?examId=${examId}` : ''}`),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  if (!data) return <EmptyState title="Analitik belum tersedia" />

  const { summary, distribution, sections, trend, top, exams } = data
  const maxBucket = Math.max(1, ...distribution.map((row) => row.count))
  const maxTrend = Math.max(1, ...trend.map((row) => row.count))
  const maxSection = Math.max(1, ...sections.map((row) => row.average))

  return (
    <ResellerLayout
      slug={slug}
      title={`Analitik ujian · ${slug}`}
      subtitle="Distribusi skor, bagian tersulit, tren, dan peserta terbaik"
    >
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="w-full max-w-xs">
          <Select value={examId} onChange={(e) => setExamId(e.target.value)}>
            <option value="">Semua ujian</option>
            {exams.map((exam) => (
              <option key={exam.id} value={exam.id}>
                {exam.title} · {examLabel(exam.examType)}
              </option>
            ))}
          </Select>
        </div>
        <p className="text-xs text-ink-500">{summary.scored} hasil dinilai dari {summary.attempts} attempt</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Rata-rata skor" value={summary.average} hint="Skor utama/ujian" icon={<BarChart3 size={18} />} />
        <Stat label="Skor tertinggi" value={summary.highest} hint={`Terendah ${summary.lowest}`} icon={<Trophy size={18} />} />
        <Stat label="Menunggu nilai" value={summary.pending} hint="Perlu penilaian manual" icon={<Activity size={18} />} />
        <Stat label="Attempt flagged" value={summary.flagged} hint="Masih dihitung dalam analitik" icon={<AlertTriangle size={18} />} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="text-sm font-bold text-ink-900">Distribusi skor</h2>
          <p className="mt-0.5 text-xs text-ink-500">Jumlah peserta per rentang skor</p>
          <div className="mt-5 space-y-3">
            {distribution.length === 0 ? (
              <p className="text-sm text-ink-500">Belum ada skor yang dinilai.</p>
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
          <h2 className="text-sm font-bold text-ink-900">Bagian paling sulit</h2>
          <p className="mt-0.5 text-xs text-ink-500">Rata-rata skor per bagian, dari terendah ke tertinggi</p>
          <div className="mt-5 space-y-3">
            {sections.length === 0 ? (
              <p className="text-sm text-ink-500">Belum ada data bagian ujian.</p>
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
                  <span className="w-16 shrink-0 text-right text-[11px] text-ink-400">{row.samples} data</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <div className="card p-5">
          <h2 className="text-sm font-bold text-ink-900">Tren 6 bulan</h2>
          <p className="mt-0.5 text-xs text-ink-500">Rata-rata skor dan jumlah peserta</p>
          <div className="mt-5 flex h-44 items-end gap-3">
            {trend.length === 0 ? (
              <p className="text-sm text-ink-500">Belum ada tren.</p>
            ) : (
              trend.map((row) => (
                <div key={row.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-[11px] font-bold text-ink-600">{row.average}</span>
                  <div
                    className="w-full rounded-t-lg bg-brand-200"
                    style={{ height: `${Math.max(8, (row.count / maxTrend) * 100)}%` }}
                    title={`${row.count} peserta`}
                  />
                  <span className="text-[10px] text-ink-400">{row.month.slice(5)}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card p-5">
          <h2 className="text-sm font-bold text-ink-900">Top performers</h2>
          <p className="mt-0.5 text-xs text-ink-500">Skor terbaik per peserta</p>
          <div className="table-wrap mt-4">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Peserta</th>
                  <th>Ujian</th>
                  <th>Skor</th>
                  <th>Tanggal</th>
                </tr>
              </thead>
              <tbody>
                {top.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-sm text-ink-500">Belum ada peserta.</td>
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
