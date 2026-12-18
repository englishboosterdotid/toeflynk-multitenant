import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2, Dumbbell, RotateCcw, XCircle } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Spinner } from '../../components/ui'
import { StudentShell } from '../../layouts/StudentShell'
import { api, ApiError } from '../../lib/api'

const examLabel = (type: string) =>
  type === 'toefl_itp' ? 'TOEFL ITP' : type === 'toeic_lr' ? 'TOEIC L&R' : 'IELTS Academic'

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
  type: 'mc' | 'multi' | 'essay' | 'speaking'
  stem: string
  options: { key: string; text: string }[]
  audioUrl: string | null
  imageUrl: string | null
  difficulty: string
}

interface AnswerResult {
  correct: boolean
  correctKeys: string[]
  explanation: string | null
}

export default function PracticePage() {
  const { slug = '' } = useParams()
  const [activeSet, setActiveSet] = useState<PracticeSet | null>(null)
  const [questions, setQuestions] = useState<PracticeQuestion[]>([])
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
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
      setSelected([])
      setResult(null)
      setScore({ correct: 0, total: 0 })
      setFinished(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat soal latihan')
    }
  }

  const answer = useMutation({
    mutationFn: (payload: { questionId: string; selected: string[] }) =>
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

  const toggleOption = (key: string) => {
    if (answered) return
    if (isMulti) {
      setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
    } else {
      setSelected([key])
    }
  }

  const submit = () => {
    if (!current || !selected.length || answer.isPending) return
    answer.mutate({ questionId: current.id, selected })
  }

  const next = () => {
    if (index + 1 >= questions.length) {
      setFinished(true)
      return
    }
    setIndex((i) => i + 1)
    setSelected([])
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
            {current.audioUrl ? <audio controls src={current.audioUrl} className="mb-4 w-full" /> : null}
            <p className="whitespace-pre-line text-base font-semibold leading-relaxed">{current.stem}</p>
            {isMulti ? <p className="mt-1 text-[11px] text-ink-400">Pilih lebih dari satu jawaban.</p> : null}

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

            {answered && result ? (
              <div className={`mt-5 rounded-xl px-4 py-3 text-sm ${result.correct ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
                <p className="flex items-center gap-1.5 font-bold">
                  {result.correct ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                  {result.correct ? 'Jawaban benar!' : `Belum tepat — jawaban benar: ${result.correctKeys.join(', ')}`}
                </p>
                {result.explanation ? <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-ink-600">{result.explanation}</p> : null}
              </div>
            ) : null}

            <div className="mt-5 flex items-center justify-between gap-2">
              <Button variant="ghost" onClick={reset}>Keluar</Button>
              {answered ? (
                <Button onClick={next}>
                  {index + 1 >= questions.length ? 'Lihat hasil' : 'Soal berikutnya'} <ArrowRight size={15} />
                </Button>
              ) : (
                <Button disabled={!selected.length || answer.isPending} onClick={submit}>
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
