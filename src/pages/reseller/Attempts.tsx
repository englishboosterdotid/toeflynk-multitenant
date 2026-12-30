import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Printer, ShieldAlert, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Pager, Spinner, StatusBadge } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface AttemptRow {
  id: string
  student: string
  email: string
  examTitle: string
  status: string
  totalScore: number | null
  band: number | null
  flagged: boolean
  integrityScore: number
  startedAt: string
  submittedAt: string | null
}

interface Detail {
  attempt: AttemptRow & {
    studentName: string
    studentEmail: string
    examTitle: string
    deviceFingerprint: string | null
    flagReasons: string[]
  }
  violations: { id: string; type: string; severity: string; label: string; at: string }[]
  items: {
    id: string
    position: number
    stem: string
    type: string
    correct: string[]
    response: any
    isCorrect: boolean | null
    scoreRaw: number | null
    gradedBy: string | null
    points: number
    explanation: string | null
  }[]
}

export default function ResellerAttempts() {
  const { slug = '' } = useParams()
  const { t, lang } = useI18n()
  const queryClient = useQueryClient()
  const [flaggedOnly, setFlaggedOnly] = useState(false)
  const [examFilter, setExamFilter] = useState('')
  const [classFilter, setClassFilter] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [scores, setScores] = useState<Record<string, number>>({})
  const [aiSuggestions, setAiSuggestions] = useState<
    Record<string, { band: number; rationale: string; provider: string; model: string }>
  >({})

  const exams = useQuery({
    queryKey: ['reseller-exams', slug],
    queryFn: () => api.get<{ exams: { id: string; title: string }[] }>(`/api/t/${slug}/admin/exams`),
  })
  const classesQuery = useQuery({
    queryKey: ['reseller-classes', slug],
    queryFn: () => api.get<{ classes: { id: string; name: string }[] }>(`/api/t/${slug}/admin/classes`),
  })

  const list = useQuery({
    queryKey: ['reseller-attempts', slug, flaggedOnly, examFilter, classFilter, page],
    queryFn: () => {
      const params = new URLSearchParams()
      if (flaggedOnly) params.set('flagged', '1')
      if (examFilter) params.set('examId', examFilter)
      if (classFilter) params.set('classId', classFilter)
      params.set('page', String(page))
      params.set('limit', '50')
      return api.get<{ attempts: AttemptRow[]; total: number; page: number; limit: number }>(
        `/api/t/${slug}/admin/attempts?${params.toString()}`,
      )
    },
  })

  const exportParams = new URLSearchParams()
  if (examFilter) exportParams.set('examId', examFilter)
  if (classFilter) exportParams.set('classId', classFilter)
  const exportQuery = exportParams.toString() ? `?${exportParams.toString()}` : ''

  const detail = useQuery({
    queryKey: ['reseller-attempt', slug, selected],
    queryFn: () => api.get<Detail>(`/api/t/${slug}/admin/attempts/${selected}`),
    enabled: Boolean(selected),
  })

  const invalidate = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/admin/attempts/${selected}/invalidate`, { reason }),
    onSuccess: () => {
      setReason('')
      queryClient.invalidateQueries({ queryKey: ['reseller-attempts', slug] })
      queryClient.invalidateQueries({ queryKey: ['reseller-attempt', slug, selected] })
    },
  })

  const grade = useMutation({
    mutationFn: () =>
      api.post(`/api/t/${slug}/admin/attempts/${selected}/grade`, {
        scores: Object.entries(scores).map(([itemId, band]) => ({ itemId, band })),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reseller-attempts', slug] })
      queryClient.invalidateQueries({ queryKey: ['reseller-attempt', slug, selected] })
    },
  })

  const suggestAi = useMutation({
    mutationFn: (itemId: string) =>
      api.post<{ suggestion: { itemId: string; band: number; rationale: string; provider: string; model: string } }>(
        `/api/t/${slug}/admin/attempts/${selected}/ai-suggest`,
        { itemId, language: lang },
      ),
    onSuccess: (data) => {
      const s = data.suggestion
      setScores((prev) => ({ ...prev, [s.itemId]: s.band }))
      setAiSuggestions((prev) => ({ ...prev, [s.itemId]: s }))
    },
  })

  const rows = list.data?.attempts ?? []
  const total = list.data?.total ?? rows.length
  const manualItems = (detail.data?.items ?? []).filter((i) => i.type === 'essay' || i.type === 'speaking')

  return (
    <ResellerLayout slug={slug} title={`${t('reseller.attempts')} · ${slug}`} subtitle={`${total} attempt`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-ink-600">
            <input type="checkbox" checked={flaggedOnly} onChange={(e) => { setFlaggedOnly(e.target.checked); setPage(1) }} />
            {t('reseller.flagged')} saja
          </label>
          <select
            aria-label="Filter ujian"
            className="input w-auto py-1.5 text-xs"
            value={examFilter}
            onChange={(e) => { setExamFilter(e.target.value); setPage(1) }}
          >
            <option value="">Semua ujian</option>
            {(exams.data?.exams ?? []).map((exam) => (
              <option key={exam.id} value={exam.id}>
                {exam.title}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter kelas"
            className="input w-auto py-1.5 text-xs"
            value={classFilter}
            onChange={(e) => { setClassFilter(e.target.value); setPage(1) }}
          >
            <option value="">Semua kelas</option>
            {(classesQuery.data?.classes ?? []).map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/api/t/${slug}/admin/results/export${exportQuery}`} className="btn-ghost px-3 py-1.5 text-xs" download>
            <Download size={14} /> Ekspor CSV
          </a>
          <Link to={`/${slug}/admin/laporan${exportQuery}`} className="btn-ghost px-3 py-1.5 text-xs">
            <Printer size={14} /> Laporan / PDF
          </Link>
        </div>
      </div>

      {list.isLoading ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <EmptyState title={t('common.empty')} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('reseller.students')}</th>
                <th>{t('reseller.exam')}</th>
                <th>{t('student.score')}</th>
                <th>{t('reseller.integrity')}</th>
                <th>{t('common.status')}</th>
                <th>{t('common.date')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((attempt) => (
                <tr key={attempt.id}>
                  <td>
                    <p className="font-semibold">{attempt.student}</p>
                    <p className="text-[11px] text-ink-400">{attempt.email}</p>
                  </td>
                  <td className="text-sm">{attempt.examTitle}</td>
                  <td className="font-bold">
                    {attempt.band != null ? `Band ${(attempt.band / 10).toFixed(1)}` : attempt.totalScore ?? '—'}
                  </td>
                  <td>
                    <span className={`font-semibold ${attempt.integrityScore < 70 ? 'text-rose-600' : 'text-emerald-600'}`}>
                      {attempt.integrityScore}
                    </span>
                  </td>
                  <td>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={attempt.status} label={t(`status.${attempt.status}`)} />
                      {attempt.flagged ? <Badge tone="red"><ShieldAlert size={11} /> {t('reseller.flagged')}</Badge> : null}
                    </div>
                  </td>
                  <td className="text-xs text-ink-500">{dateTime(attempt.startedAt)}</td>
                  <td className="text-right">
                    <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => { setSelected(attempt.id); setScores({}); setAiSuggestions({}); suggestAi.reset() }}>
                      {t('reseller.review')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 50 ? (
        <div className="mt-4 card overflow-hidden">
          <Pager page={page} total={total} limit={50} onPage={setPage} label="attempt" labelEn="attempts" />
        </div>
      ) : null}

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title={t('reseller.review')} wide>
        {detail.isLoading || !detail.data ? (
          <Spinner />
        ) : (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="text-[11px] uppercase tracking-wide text-ink-400">{t('reseller.students')}</p>
                <p className="text-sm font-bold">{detail.data.attempt.studentName}</p>
              </div>
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="text-[11px] uppercase tracking-wide text-ink-400">{t('reseller.integrity')}</p>
                <p className="text-sm font-bold">{detail.data.attempt.integrityScore}</p>
              </div>
              <div className="rounded-xl bg-ink-50 p-3">
                <p className="text-[11px] uppercase tracking-wide text-ink-400">{t('common.status')}</p>
                <StatusBadge status={detail.data.attempt.status} label={t(`status.${detail.data.attempt.status}`)} />
              </div>
            </div>

            {detail.data.violations.length ? (
              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">{t('result.violations')}</h4>
                <ul className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-ink-100 p-3 text-sm">
                  {detail.data.violations.map((v) => (
                    <li key={v.id} className="flex items-center justify-between gap-2">
                      <span className={v.severity === 'major' ? 'font-semibold text-rose-600' : 'text-ink-600'}>{v.label}</span>
                      <span className="text-[11px] text-ink-400">{dateTime(v.at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700">Tidak ada pelanggaran tercatat.</p>
            )}

            {manualItems.length ? (
              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">{t('reseller.grade')} — {t('reseller.gradeHint')}</h4>
                <div className="space-y-3">
                  {manualItems.map((item) => (
                    <div key={item.id} className="rounded-xl border border-ink-100 p-3">
                      <p className="flex items-center gap-2 text-xs font-semibold text-ink-700">
                        #{item.position + 1} · {item.type}
                        {item.gradedBy === 'ai' ? <Badge tone="purple">{t('reseller.aiGraded')}</Badge> : null}
                      </p>
                      <p className="mt-1 line-clamp-2 text-xs text-ink-500">{item.stem}</p>
                      {item.response?.audioUrl ? (
                        <audio controls src={item.response.audioUrl} className="mt-2 w-full" />
                      ) : null}
                      {item.response?.text ? (
                        <p className="mt-2 max-h-32 overflow-y-auto rounded-lg bg-ink-50 p-2 text-xs text-ink-600">{item.response.text}</p>
                      ) : null}
                      <div className="mt-2 flex items-center gap-2">
                        <Input
                          type="number"
                          min={0}
                          max={9}
                          step={0.5}
                          className="w-24"
                          placeholder="0–9"
                          value={scores[item.id] ?? (item.scoreRaw != null ? item.scoreRaw / 10 : '')}
                          onChange={(e) => setScores((prev) => ({ ...prev, [item.id]: Number(e.target.value) }))}
                        />
                        <span className="text-xs text-ink-400">band</span>
                      </div>
                      {item.type === 'essay' && item.response?.text ? (
                        <div className="mt-2">
                          <Button
                            variant="ghost"
                            className="px-3 py-1.5 text-xs"
                            disabled={suggestAi.isPending}
                            onClick={() => suggestAi.mutate(item.id)}
                          >
                            <Sparkles size={13} />{' '}
                            {suggestAi.isPending && suggestAi.variables === item.id
                              ? t('reseller.aiSuggesting')
                              : t('reseller.aiSuggest')}
                          </Button>
                          {aiSuggestions[item.id] ? (
                            <div className="mt-2 rounded-lg border border-violet-100 bg-violet-50/60 p-2 text-xs text-ink-600">
                              <p className="font-semibold text-violet-700">
                                {t('reseller.aiSuggestion')} · Band {aiSuggestions[item.id].band} ·{' '}
                                {aiSuggestions[item.id].provider}/{aiSuggestions[item.id].model}
                              </p>
                              <p className="mt-1 whitespace-pre-wrap">{aiSuggestions[item.id].rationale}</p>
                              <p className="mt-1 text-[11px] text-ink-400">{t('reseller.aiSuggestionNote')}</p>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
                {suggestAi.error ? (
                  <Alert tone="error">{suggestAi.error instanceof ApiError ? suggestAi.error.message : 'Gagal'}</Alert>
                ) : null}
                <Button className="mt-3" disabled={!Object.keys(scores).length || grade.isPending} onClick={() => grade.mutate()}>
                  {grade.isPending ? t('common.loading') : t('reseller.grade')}
                </Button>
                {grade.error ? <Alert tone="error">{grade.error instanceof ApiError ? grade.error.message : 'Gagal'}</Alert> : null}
              </div>
            ) : null}

            <div className="rounded-xl border border-rose-100 bg-rose-50/50 p-3">
              <Field label={t('reseller.reason')}>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Jawaban identik dengan peserta lain" />
              </Field>
              <Button
                variant="danger"
                className="mt-2"
                disabled={reason.length < 3 || invalidate.isPending}
                onClick={() => invalidate.mutate()}
              >
                {t('reseller.invalidate')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </ResellerLayout>
  )
}
