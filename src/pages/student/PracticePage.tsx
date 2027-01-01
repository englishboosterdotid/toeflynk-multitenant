import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2, Dumbbell, RotateCcw, XCircle } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Spinner } from '../../components/ui'
import { ClozeInput, MatchingInput, OrderingInput } from '../../components/QuestionAnswer'
import { ListeningPlayer } from '../../components/ListeningPlayer'
import { StudentShell } from '../../layouts/StudentShell'
import { api, ApiError } from '../../lib/api'
import { useI18n } from '../../lib/i18n'
import { answerComplete, initialOrderingKeys, listeningTranscript, parseMatchingPairs, questionPrompt } from '../../../shared/questions'

const initialSelected = (question?: PracticeQuestion) =>
  question?.type === 'ordering' ? initialOrderingKeys({ optionsJson: question.options }) : []

const examLabel = (type: string) =>
  type === 'toefl_itp'
    ? 'TOEFL ITP'
    : type === 'toeic_lr'
      ? 'TOEIC L&R'
      : type === 'marlins'
        ? 'Marlins'
        : 'IELTS Academic'

interface PracticeSet {
  id: string
  code: string
  name: string
  skill: string
  examType: string
  questionCount: number
}

interface PracticeQuestion {
  id: string
  type: 'mc' | 'multi' | 'essay' | 'speaking' | 'matching' | 'cloze' | 'ordering'
  stem: string
  options: { key: string; text: string }[]
  extra?: { right?: { key: string; text: string }[]; transcript?: string; prompt?: string } | null
  audioUrl: string | null
  imageUrl: string | null
  difficulty: string
}

interface AnswerResult {
  correct: boolean
  correctKeys: string[]
  explanation: string | null
}

function correctSummary(question: PracticeQuestion, correctKeys: string[]): string {
  const optionText = new Map(question.options.map((option) => [option.key, option.text]))
  if (question.type === 'matching') {
    const rightText = new Map((question.extra?.right ?? []).map((option) => [option.key, option.text]))
    const pairs = parseMatchingPairs(correctKeys)
    return Object.entries(pairs)
      .map(([left, right]) => `${optionText.get(left) ?? left} → ${rightText.get(right) ?? right}`)
      .join(' · ')
  }
  if (question.type === 'cloze') {
    if (question.options.length) {
      return correctKeys
        .map((key, index) => `${index + 1}. ${optionText.get(key) ?? key}`)
        .join(' · ')
    }
    return correctKeys.map((text, index) => `${index + 1}. ${text}`).join(' · ')
  }
  if (question.type === 'ordering') {
    return correctKeys.map((key) => optionText.get(key) ?? key).join(' → ')
  }
  return correctKeys.join(', ')
}

export default function PracticePage() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const [activeSet, setActiveSet] = useState<PracticeSet | null>(null)
  const [questions, setQuestions] = useState<PracticeQuestion[]>([])
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const [blanks, setBlanks] = useState<string[]>([])
  const [result, setResult] = useState<AnswerResult | null>(null)
  const [score, setScore] = useState({ correct: 0, total: 0 })
  const [finished, setFinished] = useState(false)
  const [error, setError] = useState('')

  const sets = useQuery({
    queryKey: ['practice-sets', slug],
    queryFn: () => api.get<{ sets: PracticeSet[] }>(`/api/t/${slug}/student/practice/sets`),
    retry: false,
  })

  const startSet = async (set: PracticeSet) => {
    setError('')
    try {
      const data = await api.get<{ questions: PracticeQuestion[] }>(
        `/api/t/${slug}/student/practice/questions?familyId=${encodeURIComponent(set.id)}&limit=10`,
      )
      if (!data.questions.length) {
        setError('Belum ada soal aktif pada set ini.')
        return
      }
      setActiveSet(set)
      setQuestions(data.questions)
      setIndex(0)
      setSelected(initialSelected(data.questions[0]))
      setBlanks([])
      setResult(null)
      setScore({ correct: 0, total: 0 })
      setFinished(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat soal latihan')
    }
  }

  const answer = useMutation({
    mutationFn: (payload: { questionId: string; selected: string[]; blanks?: string[] }) =>
      api.post<AnswerResult>(`/api/t/${slug}/student/practice/answer`, payload),
    onSuccess: (data) => {
      setResult(data)
      setScore((prev) => ({ correct: prev.correct + (data.correct ? 1 : 0), total: prev.total + 1 }))
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal memeriksa jawaban'),
  })

  const current = questions[index]
  const isMulti = current?.type === 'multi'
  const answered = Boolean(result)
  const complete = current ? answerComplete(current.type, current, { selected, blanks }) : false

  const toggleOption = (key: string) => {
    if (answered) return
    if (isMulti) {
      setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
    } else {
      setSelected([key])
    }
  }

  const submit = () => {
    if (!current || !complete || answer.isPending) return
    answer.mutate({
      questionId: current.id,
      selected,
      blanks: blanks.some((value) => value.trim()) ? blanks : undefined,
    })
  }

  const next = () => {
    if (index + 1 >= questions.length) {
      setFinished(true)
      return
    }
    setIndex((i) => i + 1)
    setSelected(initialSelected(questions[index + 1]))
    setBlanks([])
    setResult(null)
  }

  const reset = () => {
    setActiveSet(null)
    setQuestions([])
    setFinished(false)
    setError('')
  }

  const groups = new Map<string, PracticeSet[]>()
  for (const set of sets.data?.sets ?? []) {
    const list = groups.get(set.examType) ?? []
    list.push(set)
    groups.set(set.examType, list)
  }

  return (
    <StudentShell slug={slug} title="Latihan per soal">
      {error ? (
        <div className="mb-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {!activeSet ? (
        sets.isLoading ? (
          <Spinner label="Memuat set latihan…" />
        ) : sets.error ? (
          <Alert tone="warn">
            {sets.error instanceof ApiError ? sets.error.message : 'Mode latihan belum tersedia.'}
          </Alert>
        ) : (sets.data?.sets.length ?? 0) === 0 ? (
          <EmptyState title="Belum ada set latihan" description="Bank soal latihan akan muncul setelah tersedia." />
        ) : (
          <div className="space-y-6">
            <p className="text-sm text-ink-500">
              Latihan per soal memberi umpan balik instan beserta pembahasan — terpisah dari simulasi ujian penuh dan tidak memakai kuota percobaan.
            </p>
            {[...groups.entries()].map(([examType, list]) => (
              <section key={examType}>
                <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">{examLabel(examType)}</h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {list.map((set) => (
                    <div key={set.id} className="card flex flex-col p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{set.skill}</p>
                          <p className="mt-1 text-sm font-bold">{set.name}</p>
                        </div>
                        <Badge tone="slate">{set.questionCount} soal</Badge>
                      </div>
                      <p className="mt-2 text-[11px] text-ink-400">Kode {set.code} · 10 soal acak per sesi</p>
                      <Button variant="soft" className="mt-4 w-full" onClick={() => void startSet(set)}>
                        <Dumbbell size={15} /> Mulai latihan
                      </Button>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )
      ) : finished ? (
        <div className="card mx-auto max-w-lg p-8 text-center">
          <CheckCircle2 className="mx-auto text-emerald-600" size={40} />
          <h2 className="mt-3 text-xl font-extrabold">Latihan selesai</h2>
          <p className="mt-2 text-sm text-ink-500">
            {activeSet.name}: <b>{score.correct}</b> benar dari <b>{score.total}</b> soal (
            {score.total ? Math.round((score.correct / score.total) * 100) : 0}%).
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button onClick={() => void startSet(activeSet)}>
              <RotateCcw size={15} /> Ulangi set ini
            </Button>
            <Button variant="ghost" onClick={reset}>
              Pilih set lain
            </Button>
          </div>
        </div>
      ) : current ? (
        <div className="mx-auto max-w-3xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
            <span>
              {activeSet.name} · Soal {index + 1} dari {questions.length}
            </span>
            <span>
              Benar {score.correct}/{score.total}
            </span>
          </div>

          <div className="card p-5">
            {current.imageUrl ? <img src={current.imageUrl} alt="" className="mb-4 max-h-72 rounded-lg" /> : null}
            {current.audioUrl || listeningTranscript(current.extra) ? (
              <ListeningPlayer
                audioUrl={current.audioUrl}
                transcript={listeningTranscript(current.extra)}
                className="mb-4"
              />
            ) : null}
            {current.type === 'cloze' ? null : (
              <p className="whitespace-pre-line text-base font-semibold leading-relaxed">{questionPrompt(current)}</p>
            )}
            {isMulti ? <p className="mt-1 text-[11px] text-ink-400">Pilih lebih dari satu jawaban.</p> : null}

            {current.type === 'matching' ? (
              <div className="mt-5">
                <MatchingInput
                  left={current.options}
                  right={current.extra?.right ?? []}
                  value={selected}
                  disabled={answered}
                  onChange={setSelected}
                />
              </div>
            ) : current.type === 'cloze' ? (
              <div className="mt-5">
                <ClozeInput
                  stem={current.stem}
                  options={current.options}
                  selected={selected}
                  blanks={blanks}
                  disabled={answered}
                  onChange={(patch) => {
                    if (patch.selected) setSelected(patch.selected)
                    if (patch.blanks) setBlanks(patch.blanks)
                  }}
                />
              </div>
            ) : current.type === 'ordering' ? (
              <div className="mt-5">
                <OrderingInput options={current.options} value={selected} disabled={answered} onChange={setSelected} />
              </div>
            ) : (
              <div className="mt-5 space-y-2.5">
                {current.options.map((option) => {
                  const isSelected = selected.includes(option.key)
                  const isCorrectKey = result?.correctKeys.includes(option.key)
                  let style = 'border-ink-200 hover:border-ink-300'
                  if (answered) {
                    if (isCorrectKey) style = 'border-emerald-500 bg-emerald-50 text-emerald-800'
                    else if (isSelected) style = 'border-rose-400 bg-rose-50 text-rose-800'
                    else style = 'border-ink-200 opacity-70'
                  } else if (isSelected) {
                    style = 'border-brand-500 bg-brand-50 text-brand-800'
                  }
                  return (
                    <button
                      key={option.key}
                      type="button"
                      disabled={answered}
                      onClick={() => toggleOption(option.key)}
                      className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left text-sm transition ${style}`}
                    >
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-white/70 text-xs font-bold text-ink-700">
                        {option.key}
                      </span>
                      <span className="leading-relaxed">{option.text}</span>
                    </button>
                  )
                })}
              </div>
            )}

            {answered && result ? (
              <div className={`mt-5 rounded-xl px-4 py-3 text-sm ${result.correct ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
                <p className="flex items-center gap-1.5 font-bold">
                  {result.correct ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                  {result.correct ? 'Jawaban benar!' : `Belum tepat — jawaban benar: ${correctSummary(current, result.correctKeys)}`}
                </p>
                {result.explanation ? <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-ink-600">{result.explanation}</p> : null}
              </div>
            ) : null}

            {answered && listeningTranscript(current.extra) ? (
              <div className="mt-4 rounded-xl bg-ink-50 px-4 py-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400">{t('listening.transcript')}</p>
                <p className="mt-1 text-sm text-ink-700">“{listeningTranscript(current.extra)}”</p>
              </div>
            ) : null}

            <div className="mt-5 flex items-center justify-between gap-2">
              <Button variant="ghost" onClick={reset}>Keluar</Button>
              {answered ? (
                <Button onClick={next}>
                  {index + 1 >= questions.length ? 'Lihat hasil' : 'Soal berikutnya'} <ArrowRight size={15} />
                </Button>
              ) : (
                <Button disabled={!complete || answer.isPending} onClick={submit}>
                  {answer.isPending ? 'Memeriksa…' : 'Periksa jawaban'}
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </StudentShell>
  )
}
