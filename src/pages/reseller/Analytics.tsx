import { useQuery } from '@tanstack/react-query'
import { Activity, AlertTriangle, BarChart3, Download, Trophy } from 'lucide-react'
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

interface ItemAnalysisData {
  exam: { id: string; title: string; examType: string }
  generatedAt: string
  items: {
    questionId: string
    position: number
    type: string
    stem: string
    maxPoints: number
    responses: number
    meanScore: number
    difficulty: number | null
    discrimination: number | null
  }[]
  reliability: {
    coefficient: 'kr20' | 'cronbach' | null
    value: number | null
    n: number
    k: number
    meanTotal: number
    sdTotal: number
  }
  summary: { attempts: number; items: number; meanTotal: number; sdTotal: number; needsMoreData: boolean }
}

interface AiCompareData {
  examId: string
  exam: { id: string; title: string }
  totalSuggestions: number
  compared: number
  pendingTeacher: number
  autoGraded: number
  meanAbsDiff: number | null
  withinHalfBand: number
  withinHalfBandRate: number | null
  withinOneBand: number
  withinOneBandRate: number | null
  exact: number
  exactRate: number | null
  items: {
    attemptId: string
    itemId: string
    aiBand: number
    teacherBand: number | null
    diff: number | null
    absDiff: number | null
    source: 'suggestion' | 'auto'
    provider: string | null
    model: string | null
    gradedBy: string | null
  }[]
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
  const [ignoreFlagged, setIgnoreFlagged] = useState(false)

  const { data, isLoading } = useQuery({
    queryKey: ['reseller-analytics', slug, examId],
    queryFn: () =>
      api.get<AnalyticsData>(`/api/t/${slug}/admin/analytics${examId ? `?examId=${examId}` : ''}`),
  })

  const { data: itemData, isLoading: itemLoading } = useQuery({
    queryKey: ['reseller-item-analysis', slug, examId, ignoreFlagged],
    queryFn: () =>
      api.get<ItemAnalysisData>(
        `/api/t/${slug}/admin/analytics/items?examId=${examId}${ignoreFlagged ? '&ignoreFlagged=1' : ''}`,
      ),
    enabled: Boolean(examId),
  })

  const { data: aiCompare, isLoading: aiCompareLoading } = useQuery({
    queryKey: ['reseller-ai-compare', slug, examId],
    queryFn: () => api.get<AiCompareData>(`/api/t/${slug}/admin/analytics/ai-compare?examId=${examId}`),
    enabled: Boolean(examId),
  })

  const difficultyTone = (p: number | null): 'red' | 'amber' | 'green' | 'blue' => {
    if (p == null) return 'blue'
    if (p < 0.3) return 'red'
    if (p > 0.7) return 'green'
    return 'amber'
  }
  const difficultyLabel = (p: number | null) =>
    p == null
      ? '—'
      : p < 0.3
        ? tr('Sulit', 'Hard')
        : p > 0.7
          ? tr('Mudah', 'Easy')
          : tr('Sedang', 'Moderate')
  const discriminationTone = (d: number | null): 'red' | 'amber' | 'green' | 'blue' => {
    if (d == null) return 'blue'
    if (d >= 0.4) return 'green'
    if (d >= 0.2) return 'amber'
    return 'red'
  }
  const discriminationLabel = (d: number | null) =>
    d == null
      ? '—'
      : d >= 0.4
        ? tr('Baik', 'Good')
        : d >= 0.2
          ? tr('Cukup', 'Fair')
          : d < 0
            ? tr('Perlu revisi', 'Needs revision')
            : tr('Lemah', 'Weak')
  const reliabilityLabel = (value: number | null) =>
    value == null
      ? '—'
      : value >= 0.8
        ? tr('Sangat baik', 'Excellent')
        : value >= 0.7
          ? tr('Baik', 'Good')
          : value >= 0.6
            ? tr('Cukup', 'Acceptable')
            : tr('Rendah', 'Low')
  const reliabilityTone = (value: number): 'red' | 'amber' | 'green' => {
    if (value >= 0.7) return 'green'
    if (value >= 0.6) return 'amber'
    return 'red'
  }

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

      {examId ? (
        <>
        <div className="card mt-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-ink-900">{tr('Analisis butir soal & reliabilitas', 'Item analysis & reliability')}</h2>
              <p className="mt-0.5 text-xs text-ink-500">
                {tr(
                  'Tingkat kesukaran (p), daya beda (D), dan konsistensi internal ujian.',
                  'Difficulty (p), discrimination (D), and internal consistency of the exam.',
                )}
              </p>
            </div>
            {itemData && !itemLoading ? (
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                    {itemData.reliability.coefficient === 'kr20'
                      ? 'KR-20'
                      : itemData.reliability.coefficient === 'cronbach'
                        ? tr('Alpha Cronbach', 'Cronbach’s α')
                        : tr('Reliabilitas', 'Reliability')}
                  </p>
                  <p className="mt-0.5 flex items-center gap-2">
                    <span className="font-mono text-lg font-bold text-ink-900">
                      {itemData.reliability.value != null ? itemData.reliability.value.toFixed(3) : '—'}
                    </span>
                    {itemData.reliability.value != null ? (
                      <Badge tone={reliabilityTone(itemData.reliability.value)}>
                        {reliabilityLabel(itemData.reliability.value)}
                      </Badge>
                    ) : null}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">{tr('Peserta dinilai', 'Graded students')}</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-ink-900">{itemData.summary.attempts}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">{tr('Butir', 'Items')}</p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-ink-900">{itemData.summary.items}</p>
                </div>
              </div>
            ) : null}
          </div>

          {examId ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-ink-600">
                <input
                  type="checkbox"
                  checked={ignoreFlagged}
                  onChange={(event) => setIgnoreFlagged(event.target.checked)}
                />
                {tr('Abaikan attempt flagged', 'Ignore flagged attempts')}
              </label>
              <a
                href={`/api/t/${slug}/admin/analytics/items/export?examId=${examId}${ignoreFlagged ? '&ignoreFlagged=1' : ''}`}
                className="btn-ghost px-3 py-1.5 text-xs"
                download
              >
                <Download size={14} /> {tr('Ekspor CSV', 'Export CSV')}
              </a>
            </div>
          ) : null}

          {itemLoading ? (
            <p className="mt-5 text-sm text-ink-500">{t('common.loading')}</p>
          ) : itemData ? (
            <>
              {itemData.summary.needsMoreData ? (
                <div className="mt-4 rounded-xl bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-800">
                  {tr(
                    'Data masih sedikit (disarankan minimal 10 peserta dan 2 butir). Angka reliabilitas dan daya beda bisa berubah.',
                    'Data is still limited (at least 10 students and 2 items recommended). Reliability and discrimination figures may change.',
                  )}
                </div>
              ) : null}
              {itemData.items.length === 0 ? (
                <p className="mt-5 text-sm text-ink-500">
                  {tr('Belum ada jawaban terberi untuk ujian ini.', 'No graded answers for this exam yet.')}
                </p>
              ) : (
                <div className="table-wrap mt-4">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>{tr('Butir soal', 'Question')}</th>
                        <th>{tr('Tipe', 'Type')}</th>
                        <th>{tr('Kesukaran (p)', 'Difficulty (p)')}</th>
                        <th>{tr('Daya beda (D)', 'Discrimination (D)')}</th>
                        <th>{tr('Rata-rata', 'Mean')}</th>
                        <th>{tr('Sampel', 'Responses')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {itemData.items.map((item, index) => (
                        <tr key={item.questionId}>
                          <td className="font-bold text-ink-500">{index + 1}</td>
                          <td className="max-w-md">
                            <span className="block truncate text-xs font-semibold" title={item.stem}>
                              {item.stem ? item.stem.slice(0, 110) : item.questionId}
                            </span>
                          </td>
                          <td className="text-xs uppercase text-ink-500">{item.type}</td>
                          <td className="whitespace-nowrap">
                            <span className="font-mono text-xs font-bold">
                              {item.difficulty != null ? item.difficulty.toFixed(2) : '—'}
                            </span>{' '}
                            <Badge tone={difficultyTone(item.difficulty)}>{difficultyLabel(item.difficulty)}</Badge>
                          </td>
                          <td className="whitespace-nowrap">
                            <span className="font-mono text-xs font-bold">
                              {item.discrimination != null ? item.discrimination.toFixed(2) : '—'}
                            </span>{' '}
                            {item.discrimination != null ? (
                              <Badge tone={discriminationTone(item.discrimination)}>
                                {discriminationLabel(item.discrimination)}
                              </Badge>
                            ) : null}
                          </td>
                          <td className="font-mono text-xs">{item.meanScore.toFixed(2)}</td>
                          <td className="font-mono text-xs text-ink-500">{item.responses}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <p className="mt-5 text-sm text-ink-500">{tr('Analisis butir belum tersedia.', 'Item analysis is not available yet.')}</p>
          )}
        </div>

        <div className="card mt-5 p-5">
          <div>
            <h2 className="text-sm font-bold text-ink-900">{tr('Saran AI vs nilai guru', 'AI suggestions vs teacher grades')}</h2>
            <p className="mt-0.5 text-xs text-ink-500">
              {tr(
                'Kesesuaian band saran AI dengan nilai akhir yang disimpan guru.',
                'Agreement between AI suggested bands and final teacher grades.',
              )}
            </p>
          </div>
          {aiCompareLoading ? (
            <p className="mt-4 text-sm text-ink-500">{t('common.loading')}</p>
          ) : aiCompare ? (
            aiCompare.totalSuggestions === 0 ? (
              <p className="mt-4 text-sm text-ink-500">
                {tr(
                  'Belum ada saran AI untuk ujian ini. Gunakan "Sarankan skor AI" di menu Attempt atau aktifkan auto-grade di Pengaturan.',
                  'No AI suggestions for this exam yet. Use "Suggest score with AI" in Attempts or enable auto-grade in Settings.',
                )}
              </p>
            ) : (
              <>
                <div className="mt-4 grid gap-3 sm:grid-cols-4">
                  {[
                    { label: tr('Saran AI', 'AI suggestions'), value: String(aiCompare.totalSuggestions) },
                    { label: tr('Dibandingkan', 'Compared'), value: String(aiCompare.compared) },
                    {
                      label: tr('Rata-rata selisih', 'Mean abs. difference'),
                      value: aiCompare.meanAbsDiff != null ? aiCompare.meanAbsDiff.toFixed(2) : '—',
                    },
                    {
                      label: tr('Selisih ≤ 0,5 band', 'Within 0.5 band'),
                      value: aiCompare.withinHalfBandRate != null ? `${Math.round(aiCompare.withinHalfBandRate * 100)}%` : '—',
                    },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-xl bg-ink-50 p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">{stat.label}</p>
                      <p className="mt-1 font-mono text-lg font-bold text-ink-900">{stat.value}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-ink-400">
                  {tr(
                    `${aiCompare.autoGraded} dinilai otomatis AI (belum ada pembanding guru), ${aiCompare.pendingTeacher} menunggu nilai guru.`,
                    `${aiCompare.autoGraded} auto-graded by AI (no teacher comparison yet), ${aiCompare.pendingTeacher} waiting for teacher grades.`,
                  )}
                </p>
                {aiCompare.items.length ? (
                  <div className="table-wrap mt-4">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Attempt</th>
                          <th>{tr('Butir', 'Item')}</th>
                          <th>{tr('Sumber', 'Source')}</th>
                          <th>{tr('Band AI', 'AI band')}</th>
                          <th>{tr('Nilai guru', 'Teacher band')}</th>
                          <th>{tr('Selisih', 'Diff')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {aiCompare.items.slice(0, 50).map((row) => (
                          <tr key={`${row.attemptId}:${row.itemId}`}>
                            <td className="font-mono text-[11px] text-ink-500">{row.attemptId}</td>
                            <td className="font-mono text-[11px] text-ink-500">{row.itemId}</td>
                            <td>
                              <Badge tone={row.source === 'auto' ? 'purple' : 'blue'}>
                                {row.source === 'auto' ? tr('Auto', 'Auto') : tr('Saran', 'Suggestion')}
                              </Badge>
                            </td>
                            <td className="font-mono text-xs font-bold">{row.aiBand.toFixed(1)}</td>
                            <td className="font-mono text-xs">
                              {row.teacherBand != null
                                ? row.teacherBand.toFixed(1)
                                : row.gradedBy === 'ai'
                                  ? tr('— (AI)', '— (AI)')
                                  : '—'}
                            </td>
                            <td className="font-mono text-xs">
                              {row.absDiff != null && row.diff != null ? (
                                <Badge tone={row.absDiff === 0 ? 'green' : row.absDiff <= 0.5 ? 'amber' : 'red'}>
                                  {row.diff > 0 ? '+' : ''}
                                  {row.diff.toFixed(1)}
                                </Badge>
                              ) : (
                                <span className="text-ink-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </>
            )
          ) : (
            <p className="mt-4 text-sm text-ink-500">
              {tr('Perbandingan AI belum tersedia.', 'AI comparison is not available yet.')}
            </p>
          )}
        </div>
        </>
      ) : null}
    </ResellerLayout>
  )
}
