import { useQuery } from '@tanstack/react-query'
import { Check, ChevronLeft, ChevronRight, Lightbulb, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Badge, Button, Spinner, Tabs } from '../../components/ui'
import { ListeningPlayer } from '../../components/ListeningPlayer'
import { api } from '../../lib/api'
import { useI18n } from '../../lib/i18n'
import { listeningTranscript, parseClozeStem, parseMatchingPairs, questionPrompt } from '../../../shared/questions'

interface ReviewItem {
  id: string
  position: number
  partId: string
  partCode: string
  partName: string
  skill: string
  type: string
  stem: string
  audioUrl: string | null
  imageUrl: string | null
  options: { key: string; text: string }[]
  extra?: { right?: { key: string; text: string }[]; transcript?: string; prompt?: string } | null
  selected: string[]
  blanks?: string[] | null
  correct: string[]
  isCorrect: boolean | null
  scoreRaw: number | null
  text: string | null
  explanation: string | null
}

interface ReviewPayload {
  attempt: { id: string; status: string; totalScore: number | null; band: number | null; examType: string | null }
  items: ReviewItem[]
}

type Filter = 'all' | 'wrong' | 'blank' | string

export default function ReviewPage() {
  const { slug = '', id = '' } = useParams()
  const { t } = useI18n()
  const [filter, setFilter] = useState<Filter>('all')
  const [cursor, setCursor] = useState(0)

  const { data, isLoading } = useQuery({
    queryKey: ['review', slug, id],
    queryFn: () => api.get<ReviewPayload>(`/api/t/${slug}/student/results/${id}/review`),
  })

  const items = data?.items ?? []

  const skills = useMemo(() => {
    const seen = new Map<string, number>()
    for (const item of items) seen.set(item.skill, (seen.get(item.skill) ?? 0) + 1)
    return Array.from(seen.entries()).map(([skill, count]) => ({ skill, count }))
  }, [items])

  const hasAnswer = (item: ReviewItem) =>
    item.selected.length > 0 || Boolean(item.text) || Boolean(item.blanks?.some((value) => value.trim().length > 0))

  const filtered = useMemo(() => {
    if (filter === 'all') return items
    if (filter === 'wrong') return items.filter((item) => item.isCorrect === false || (item.isCorrect == null && !hasAnswer(item)))
    if (filter === 'blank') return items.filter((item) => !hasAnswer(item))
    return items.filter((item) => item.skill === filter)
  }, [items, filter])

  if (isLoading) return <Spinner label={t('common.loading')} />
  if (!data) return <div className="p-10 text-center text-sm text-ink-500">{t('result.notFound')}</div>

  const current = filtered[Math.min(cursor, Math.max(filtered.length - 1, 0))]
  const correctCount = items.filter((item) => item.isCorrect).length
  const answered = items.filter((item) => hasAnswer(item)).length

  const goto = (index: number) => setCursor(Math.max(0, Math.min(index, filtered.length - 1)))

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="sticky top-0 z-20 border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3">
          <Link to={`/${slug}/app/hasil/${id}`} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-500 hover:text-ink-800">
            <ChevronLeft size={16} /> {t('result.title')}
          </Link>
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Badge tone="green">
              <Check size={11} className="mr-1 inline" /> {correctCount}
            </Badge>
            <Badge tone="red">
              <X size={11} className="mr-1 inline" /> {Math.max(items.length - correctCount, 0)}
            </Badge>
            <span className="text-ink-400">
              {answered}/{items.length} terjawab
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-6">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Tabs
            tabs={[
              { id: 'all' as Filter, label: t('common.all'), count: items.length },
              { id: 'wrong' as Filter, label: 'Perlu ditinjau', count: items.filter((item) => !item.isCorrect).length },
              { id: 'blank' as Filter, label: 'Kosong', count: items.filter((item) => !hasAnswer(item)).length },
            ]}
            value={filter === 'all' || filter === 'wrong' || filter === 'blank' ? filter : 'all'}
            onChange={(value) => {
              setFilter(value)
              setCursor(0)
            }}
          />
          {skills.length > 1 ? (
            <div className="flex flex-wrap gap-1.5">
              {skills.map((entry) => (
                <button
                  key={entry.skill}
                  onClick={() => {
                    setFilter(entry.skill)
                    setCursor(0)
                  }}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold capitalize ${
                    filter === entry.skill ? 'bg-ink-900 text-white' : 'bg-white text-ink-600 ring-1 ring-ink-200'
                  }`}
                >
                  {entry.skill} ({entry.count})
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {!current ? (
          <div className="card p-10 text-center text-sm text-ink-500">Tidak ada soal pada filter ini.</div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[1fr_260px]">
            <div className="card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 pb-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">
                    Soal {current.position + 1} dari {items.length}
                  </p>
                  <p className="truncate text-xs font-semibold text-ink-600">{current.partName}</p>
                </div>
                {current.isCorrect === true ? (
                  <Badge tone="green">Benar</Badge>
                ) : current.isCorrect === false ? (
                  <Badge tone="red">Salah</Badge>
                ) : (
                  <Badge tone="amber">Menunggu nilai</Badge>
                )}
              </div>

              {current.audioUrl || listeningTranscript(current.extra) ? (
                <ListeningPlayer
                  audioUrl={current.audioUrl}
                  transcript={listeningTranscript(current.extra)}
                  className="mt-4"
                />
              ) : null}
              {current.imageUrl ? <img src={current.imageUrl} alt="" className="mt-4 max-h-64 rounded-xl border border-ink-200 object-contain" /> : null}

              {current.type === 'cloze' ? null : (
                <p className="mt-4 whitespace-pre-line text-sm font-medium text-ink-900">{questionPrompt(current)}</p>
              )}

              {listeningTranscript(current.extra) ? (
                <div className="mt-3 rounded-xl bg-ink-50 px-4 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400">{t('listening.transcript')}</p>
                  <p className="mt-1 text-sm text-ink-700">“{listeningTranscript(current.extra)}”</p>
                </div>
              ) : null}

              {current.type === 'matching' ? (
                <MatchingReview item={current} />
              ) : current.type === 'cloze' ? (
                <ClozeReview item={current} />
              ) : current.type === 'ordering' ? (
                <OrderingReview item={current} />
              ) : current.options.length ? (
                <ul className="mt-4 space-y-2">
                  {current.options.map((option) => {
                    const picked = current.selected.includes(option.key)
                    const isKey = current.correct.includes(option.key)
                    const tone = isKey
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : picked
                        ? 'border-rose-300 bg-rose-50 text-rose-900'
                        : 'border-ink-200 text-ink-700'
                    return (
                      <li key={option.key} className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${tone}`}>
                        <span
                          className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg text-[11px] font-bold ${
                            isKey ? 'bg-emerald-600 text-white' : picked ? 'bg-rose-600 text-white' : 'bg-ink-100 text-ink-600'
                          }`}
                        >
                          {option.key}
                        </span>
                        <span className="flex-1">{option.text}</span>
                        {picked ? <span className="text-[10px] font-bold uppercase text-current/60">jawaban Anda</span> : null}
                        {isKey ? <Check size={15} className="shrink-0 text-emerald-600" /> : null}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <div className="mt-4 rounded-xl bg-ink-50 px-4 py-3 text-sm text-ink-600">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400">Jawaban Anda</p>
                  <p className="mt-1 whitespace-pre-line">{current.text || '—'}</p>
                </div>
              )}

              {current.explanation ? (
                <div className="mt-4 rounded-xl bg-brand-50 px-4 py-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-brand-700">
                    <Lightbulb size={13} /> Pembahasan
                  </p>
                  <p className="mt-1 whitespace-pre-line text-sm text-brand-900">{current.explanation}</p>
                </div>
              ) : null}

              <div className="mt-5 flex items-center justify-between gap-2 border-t border-ink-100 pt-4">
                <Button variant="ghost" onClick={() => goto(cursor - 1)} disabled={cursor === 0}>
                  <ChevronLeft size={15} /> Sebelumnya
                </Button>
                <Button variant="ghost" onClick={() => goto(cursor + 1)} disabled={cursor >= filtered.length - 1}>
                  Berikutnya <ChevronRight size={15} />
                </Button>
              </div>
            </div>

            <aside className="card h-fit">
              <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400">Navigasi</p>
              <div className="mt-3 grid grid-cols-6 gap-1.5">
                {filtered.map((item, index) => {
                  const tone =
                    item.isCorrect === true
                      ? 'bg-emerald-100 text-emerald-700'
                      : item.isCorrect === false
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-ink-100 text-ink-600'
                  return (
                    <button
                      key={item.id}
                      onClick={() => setCursor(index)}
                      className={`grid h-8 place-items-center rounded-md text-[11px] font-bold ${tone} ${
                        index === cursor ? 'ring-2 ring-ink-900' : ''
                      }`}
                    >
                      {item.position + 1}
                    </button>
                  )
                })}
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  )
}

/* ------------------------- tampilan tipe tambahan ------------------------- */

function MatchingReview({ item }: { item: ReviewItem }) {
  const right = item.extra?.right ?? []
  const rightText = new Map(right.map((option) => [option.key, option.text]))
  const picked = parseMatchingPairs(item.selected)
  const correct = parseMatchingPairs(item.correct)
  return (
    <ul className="mt-4 space-y-2">
      {item.options.map((option) => {
        const got = picked[option.key]
        const want = correct[option.key]
        const ok = Boolean(got) && got === want
        return (
          <li
            key={option.key}
            className={`rounded-xl border px-4 py-3 text-sm ${
              ok ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-rose-300 bg-rose-50 text-rose-900'
            }`}
          >
            <div className="flex items-start gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-white/70 text-[11px] font-bold">
                {option.key}
              </span>
              <div className="flex-1 space-y-1">
                <p className="font-medium">{option.text}</p>
                <p className="text-xs">
                  Jawaban Anda: <strong>{got ? rightText.get(got) ?? got : '—'}</strong>
                </p>
                {!ok ? (
                  <p className="text-xs">
                    Jawaban benar: <strong>{want ? rightText.get(want) ?? want : '—'}</strong>
                  </p>
                ) : null}
              </div>
              {ok ? <Check size={15} className="shrink-0 text-emerald-600" /> : <X size={15} className="shrink-0 text-rose-600" />}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function ClozeReview({ item }: { item: ReviewItem }) {
  const { segments } = parseClozeStem(item.stem)
  const bankMode = item.options.length > 0
  const optionText = new Map(item.options.map((option) => [option.key, option.text]))
  const studentRaw = (index: number) => (bankMode ? item.selected[index] ?? '' : item.blanks?.[index] ?? '')
  const correctRaw = (index: number) => item.correct[index] ?? ''
  const label = (token: string) => (bankMode ? optionText.get(token) ?? token : token)

  return (
    <div className="mt-4 rounded-xl border border-ink-200 bg-ink-50/50 p-4">
      <p className="whitespace-pre-line text-sm leading-9 text-ink-800">
        {segments.map((segment, i) => {
          if (segment.kind === 'text') return <span key={i}>{segment.text}</span>
          const index = segment.index ?? 0
          const got = studentRaw(index)
          const want = correctRaw(index)
          const ok = bankMode
            ? got && got === want
            : got.trim().toLowerCase() === want.trim().toLowerCase()
          return (
            <span
              key={i}
              className={`mx-1 inline-flex items-baseline gap-1 rounded-lg border px-2 py-0.5 align-baseline text-sm font-semibold ${
                ok ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-rose-300 bg-rose-50 text-rose-800'
              }`}
            >
              <span>{got ? label(got) : '—'}</span>
              {!ok ? <span className="text-[11px] font-normal text-ink-500">(benar: {label(want) || '—'})</span> : null}
            </span>
          )
        })}
      </p>
    </div>
  )
}

function OrderingReview({ item }: { item: ReviewItem }) {
  const optionText = new Map(item.options.map((option) => [option.key, option.text]))
  const student = item.selected.length ? item.selected : []
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl border border-ink-200 p-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400">Urutan Anda</p>
        {student.length ? (
          <ol className="mt-2 space-y-1.5 text-sm">
            {student.map((key, index) => {
              const ok = item.correct[index] === key
              return (
                <li key={`${key}-${index}`} className={`flex gap-2 rounded-lg px-2 py-1 ${ok ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`}>
                  <span className="font-bold">{index + 1}.</span>
                  <span>{optionText.get(key) ?? key}</span>
                </li>
              )
            })}
          </ol>
        ) : (
          <p className="mt-2 text-sm text-ink-400">—</p>
        )}
      </div>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">Urutan benar</p>
        <ol className="mt-2 space-y-1.5 text-sm text-emerald-900">
          {item.correct.map((key, index) => (
            <li key={key} className="flex gap-2 px-2 py-1">
              <span className="font-bold">{index + 1}.</span>
              <span>{optionText.get(key) ?? key}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
