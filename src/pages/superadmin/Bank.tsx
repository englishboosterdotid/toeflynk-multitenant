import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ChevronDown, ChevronUp, Download, FileText, Headphones, Image as ImageIcon, Pencil, Plus, RotateCcw, Search, Trash2, Upload, XCircle } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Badge, Button, Field, Input, Modal, Pager, Select, Spinner, Tabs, Textarea } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useI18n } from '../../lib/i18n'
import { clozeBlankCount, formatMatchingPair, parseMatchingPairs } from '../../../shared/questions'
import { SuperLayout } from './SuperLayout'

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
const PAGE_SIZE = 50

interface ImportIssue {
  line: number
  family?: string
  message: string
}

interface ImportResult {
  ok: boolean
  dryRun: boolean
  families: number
  groupsCreated: number
  questionsCreated: number
  skipped: number
  duplicates: number
  issues: ImportIssue[]
  warnings: ImportIssue[]
}

interface Family {
  id: string
  examType: string
  skill: string
  code: string
  name: string
}

interface Question {
  id: string
  familyId: string
  groupId: string | null
  type: 'mc' | 'multi' | 'essay' | 'speaking' | 'matching' | 'cloze' | 'ordering'
  stem: string
  optionsJson: { key: string; text: string }[] | null
  correctJson: string[] | null
  extraJson?: { right?: { key: string; text: string }[] } | null
  audioUrl: string | null
  imageUrl: string | null
  difficulty: string
  explanation: string | null
  status: string
}

interface Group {
  id: string
  familyId: string
  title: string | null
  body: string | null
  audioUrl: string | null
  imageUrl: string | null
  position: number
}

interface RestoreResult {
  ok: boolean
  dryRun: boolean
  questions: number
  groups: number
  skipped: number
  issues: { line: number; message: string }[]
}

const blankQuestion = {
  familyId: '',
  groupId: '',
  type: 'mc' as Question['type'],
  stem: '',
  options: [
    { key: 'A', text: '' },
    { key: 'B', text: '' },
    { key: 'C', text: '' },
    { key: 'D', text: '' },
  ],
  matchRight: [
    { key: 'A', text: '' },
    { key: 'B', text: '' },
    { key: 'C', text: '' },
    { key: 'D', text: '' },
  ],
  correct: ['A'] as string[],
  audioUrl: '',
  imageUrl: '',
  difficulty: 'medium',
  explanation: '',
}

export default function SuperBank() {
  const { t } = useI18n()
  const queryClient = useQueryClient()

  const [tab, setTab] = useState<'questions' | 'groups'>('questions')
  const [familyId, setFamilyId] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [difficultyFilter, setDifficultyFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [duplicate, setDuplicate] = useState<{ id: string; stem: string; status: string } | null>(null)
  const [editing, setEditing] = useState<Question | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ ...blankQuestion })
  const [error, setError] = useState('')
  const [groupForm, setGroupForm] = useState({ familyId: '', title: '', body: '', audioUrl: '' })
  const [groupOpen, setGroupOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importCsv, setImportCsv] = useState('')
  const [importFileName, setImportFileName] = useState('')
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [restoreCsv, setRestoreCsv] = useState('')
  const [restoreFileName, setRestoreFileName] = useState('')
  const [restoreResult, setRestoreResult] = useState<RestoreResult | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const restoreInput = useRef<HTMLInputElement>(null)

  const families = useQuery({
    queryKey: ['super-families'],
    queryFn: () => api.get<{ families: Family[] }>('/api/admin/families'),
  })

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const questions = useQuery({
    queryKey: ['super-bank', familyId, search, typeFilter, difficultyFilter, statusFilter, page],
    queryFn: () => {
      const params = new URLSearchParams()
      if (familyId) params.set('familyId', familyId)
      if (search) params.set('q', search)
      if (typeFilter) params.set('type', typeFilter)
      if (difficultyFilter) params.set('difficulty', difficultyFilter)
      if (statusFilter) params.set('status', statusFilter)
      params.set('page', String(page))
      params.set('limit', String(PAGE_SIZE))
      return api.get<{ questions: Question[]; total: number; page: number; limit: number }>(`/api/admin/bank?${params.toString()}`)
    },
  })

  const groups = useQuery({
    queryKey: ['super-groups', familyId],
    queryFn: () => api.get<{ groups: Group[] }>(`/api/admin/groups${familyId ? `?familyId=${familyId}` : ''}`),
  })

  const familyMap = useMemo(() => {
    const map = new Map<string, Family>()
    for (const family of families.data?.families ?? []) map.set(family.id, family)
    return map
  }, [families.data])

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['super-bank'] })
    void queryClient.invalidateQueries({ queryKey: ['super-groups'] })
  }

  const save = useMutation({
    mutationFn: (opts: { allowDuplicate?: boolean } = {}) => {
      const cleanOptions = form.options.filter((o) => o.text.trim())
      const cleanRight = form.matchRight.filter((o) => o.text.trim())
      const blanks = form.type === 'cloze' ? clozeBlankCount(form.stem) : 0
      let options: { key: string; text: string }[] = []
      let correct: string[] = []
      let extra: { right: { key: string; text: string }[] } | null = null

      if (form.type === 'mc' || form.type === 'multi') {
        options = cleanOptions
        correct = form.correct.filter((key) => cleanOptions.some((o) => o.key === key))
      } else if (form.type === 'matching') {
        options = cleanOptions
        extra = { right: cleanRight }
        const map = parseMatchingPairs(form.correct)
        correct = cleanOptions
          .filter((o) => map[o.key])
          .map((o) => formatMatchingPair(o.key, map[o.key]))
      } else if (form.type === 'cloze') {
        options = cleanOptions
        correct = Array.from({ length: blanks }, (_, i) => form.correct[i] ?? '')
      } else if (form.type === 'ordering') {
        options = cleanOptions
        correct = cleanOptions.map((o) => o.key)
      }

      const payload = {
        familyId: form.familyId,
        groupId: form.groupId || null,
        type: form.type,
        stem: form.stem,
        options,
        correct,
        extra,
        audioUrl: form.audioUrl || null,
        imageUrl: form.imageUrl || null,
        difficulty: form.difficulty,
        explanation: form.explanation || null,
        tags: [],
      }
      const body = { ...payload, allowDuplicate: opts.allowDuplicate ?? false }
      return editing ? api.patch(`/api/admin/bank/${editing.id}`, body) : api.post('/api/admin/bank', body)
    },
    onSuccess: () => {
      refresh()
      setCreating(false)
      setEditing(null)
      setDuplicate(null)
      setError('')
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409) {
        setDuplicate(((err.data as { duplicate?: { id: string; stem: string; status: string } } | undefined)?.duplicate) ?? null)
        setError(err.message)
        return
      }
      setDuplicate(null)
      setError(err instanceof Error ? err.message : t('super.saveQuestionError'))
    },
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/api/admin/bank/${id}`),
    onSuccess: refresh,
  })

  const saveGroup = useMutation({
    mutationFn: () => api.post('/api/admin/groups', { ...groupForm, position: groups.data?.groups.length ?? 0 }),
    onSuccess: () => {
      refresh()
      setGroupOpen(false)
      setGroupForm({ familyId: '', title: '', body: '', audioUrl: '' })
      setError('')
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('super.saveGroupError')),
  })

  const removeGroup = useMutation({
    mutationFn: (id: string) => api.del(`/api/admin/groups/${id}`),
    onSuccess: refresh,
  })

  const runImport = useMutation({
    mutationFn: (dryRun: boolean) =>
      api.post<ImportResult>('/api/admin/bank/import', { csv: importCsv, dryRun }),
    onSuccess: (result) => {
      setImportResult(result)
      if (result.ok && !result.dryRun) refresh()
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('super.importCsvError')),
  })

  const readFile = async (file: File) => {
    setImportFileName(file.name)
    setImportResult(null)
    setImportCsv(await file.text())
  }

  const readBackup = async (file: File) => {
    setRestoreFileName(file.name)
    setRestoreResult(null)
    setRestoreCsv(await file.text())
  }

  const runRestore = useMutation({
    mutationFn: (dryRun: boolean) =>
      api.post<RestoreResult>('/api/admin/bank/restore', { csv: restoreCsv, dryRun }),
    onSuccess: (result) => {
      setRestoreResult(result)
      if (result.ok && !result.dryRun) refresh()
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('super.restoreCsvError')),
  })

  const openCreate = () => {
    setForm({ ...blankQuestion, familyId: familyId || families.data?.families[0]?.id || '' })
    setCreating(true)
    setDuplicate(null)
    setError('')
  }

  const openEdit = (question: Question) => {
    const isManual = question.type === 'essay' || question.type === 'speaking'
    const options = question.optionsJson?.length
      ? question.optionsJson
      : isManual
        ? []
        : blankQuestion.options
    const matchRight = question.extraJson?.right?.length ? question.extraJson.right : blankQuestion.matchRight
    setForm({
      familyId: question.familyId,
      groupId: question.groupId ?? '',
      type: question.type,
      stem: question.stem,
      options,
      matchRight,
      correct: question.correctJson ?? [],
      audioUrl: question.audioUrl ?? '',
      imageUrl: question.imageUrl ?? '',
      difficulty: question.difficulty,
      explanation: question.explanation ?? '',
    })
    setEditing(question)
    setDuplicate(null)
    setError('')
  }

  const nextOptionKey = (list: { key: string }[]) =>
    OPTION_KEYS.find((key) => !list.some((option) => option.key === key))

  const addOption = (field: 'options' | 'matchRight') => {
    setForm((prev) => {
      const key = nextOptionKey(prev[field])
      if (!key) return prev
      return { ...prev, [field]: [...prev[field], { key, text: '' }] }
    })
  }

  const removeOption = (field: 'options' | 'matchRight', index: number) => {
    setForm((prev) => {
      const removed = prev[field][index]
      const nextList = prev[field].filter((_, i) => i !== index)
      const nextCorrect =
        field === 'options' && removed
          ? prev.correct.filter((pair) => pair.split(':')[0] !== removed.key)
          : prev.correct
      return { ...prev, [field]: nextList, correct: nextCorrect }
    })
  }

  const moveOption = (index: number, delta: number) => {
    setForm((prev) => {
      const target = index + delta
      if (target < 0 || target >= prev.options.length) return prev
      const next = [...prev.options]
      ;[next[index], next[target]] = [next[target], next[index]]
      return { ...prev, options: next }
    })
  }

  const changeType = (nextType: Question['type']) => {
    setForm((prev) => {
      const withDefaults = (list: { key: string; text: string }[]) => (list.length ? list : blankQuestion.options)
      if (nextType === 'mc') {
        return { ...prev, type: nextType, options: withDefaults(prev.options), correct: prev.correct.length ? [prev.correct[0]] : ['A'] }
      }
      if (nextType === 'multi') {
        return { ...prev, type: nextType, options: withDefaults(prev.options), correct: prev.correct.filter((key) => !key.includes(':')) }
      }
      if (nextType === 'matching') {
        return {
          ...prev,
          type: nextType,
          options: withDefaults(prev.options),
          matchRight: withDefaults(prev.matchRight),
          correct: [],
        }
      }
      if (nextType === 'cloze') {
        return { ...prev, type: nextType, correct: [] }
      }
      if (nextType === 'ordering') {
        return { ...prev, type: nextType, options: withDefaults(prev.options), correct: [] }
      }
      return { ...prev, type: nextType, options: [], correct: [] }
    })
  }

  const setMatchPair = (leftKey: string, rightKey: string) => {
    setForm((prev) => {
      const map = parseMatchingPairs(prev.correct)
      if (rightKey) map[leftKey] = rightKey
      else delete map[leftKey]
      const pairs = prev.options
        .filter((option) => map[option.key])
        .map((option) => formatMatchingPair(option.key, map[option.key]))
      return { ...prev, correct: pairs }
    })
  }

  const setClozeAnswer = (index: number, value: string) => {
    setForm((prev) => {
      const count = clozeBlankCount(prev.stem)
      const next = Array.from({ length: count }, (_, i) => prev.correct[i] ?? '')
      next[index] = value
      return { ...prev, correct: next }
    })
  }

  const cleanOptions = form.options.filter((o) => o.text.trim())
  const cleanRight = form.matchRight.filter((o) => o.text.trim())
  const clozeBlanks = form.type === 'cloze' ? clozeBlankCount(form.stem) : 0
  const clozeBank = form.type === 'cloze' ? cleanOptions : []
  const matchMap = parseMatchingPairs(form.correct)
  const canSave = (() => {
    if (form.stem.trim().length < 3 || !form.familyId) return false
    if (form.type === 'mc') return cleanOptions.length >= 2 && form.correct.length === 1
    if (form.type === 'multi') return cleanOptions.length >= 2 && form.correct.length >= 1
    if (form.type === 'matching') {
      return cleanOptions.length >= 2 && cleanRight.length >= 2 && cleanOptions.every((o) => matchMap[o.key])
    }
    if (form.type === 'cloze') {
      if (clozeBlanks < 1) return false
      return Array.from({ length: clozeBlanks }, (_, i) => (form.correct[i] ?? '').trim()).every(Boolean)
    }
    if (form.type === 'ordering') return cleanOptions.length >= 2
    return true
  })()

  const rows = questions.data?.questions ?? []
  const total = questions.data?.total ?? rows.length
  const hasFilter = Boolean(search || typeFilter || difficultyFilter || statusFilter)
  const resetFilters = () => {
    setSearchInput('')
    setSearch('')
    setTypeFilter('')
    setDifficultyFilter('')
    setStatusFilter('')
    setPage(1)
  }
  const modalOpen = creating || Boolean(editing)

  return (
    <SuperLayout title={t('nav.bank')} subtitle={t('super.bankSubtitle')}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            tabs={[
              { id: 'questions' as const, label: t('super.addQuestion'), count: total },
              { id: 'groups' as const, label: t('super.group'), count: groups.data?.groups.length ?? 0 },
            ]}
            value={tab}
            onChange={setTab}
          />
          <Select
            value={familyId}
            onChange={(e) => {
              setFamilyId(e.target.value)
              setPage(1)
            }}
            className="w-64 py-1.5 text-xs"
          >
            <option value="">{t('super.allPartTypes')}</option>
            {(families.data?.families ?? []).map((family) => (
              <option key={family.id} value={family.id}>
                [{family.examType}] {family.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/admin/bank/export${familyId ? `?familyId=${encodeURIComponent(familyId)}` : ''}`}
            className="btn-ghost"
            download
          >
            <Download size={15} /> {t('super.export')}
          </a>
          <Button variant="ghost" onClick={() => setRestoreOpen(true)}>
            <RotateCcw size={15} /> {t('super.restore')}
          </Button>
          <Button variant="ghost" onClick={() => setImportOpen(true)}>
            <Upload size={15} /> {t('super.importCsv')}
          </Button>
          <Button onClick={tab === 'questions' ? openCreate : () => setGroupOpen(true)}>
            <Plus size={15} /> {tab === 'questions' ? t('super.addQuestion') : t('super.group')}
          </Button>
        </div>
      </div>

      {tab === 'questions' ? (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('super.searchStem')}
              aria-label={t('super.searchStem')}
              className="py-1.5 pl-8 text-xs"
            />
          </div>
          <Select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value)
              setPage(1)
            }}
            className="w-36 py-1.5 text-xs"
            aria-label={t('super.questionType')}
          >
            <option value="">{t('super.allTypes')}</option>
            {['mc', 'multi', 'matching', 'cloze', 'ordering', 'essay', 'speaking'].map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </Select>
          <Select
            value={difficultyFilter}
            onChange={(e) => {
              setDifficultyFilter(e.target.value)
              setPage(1)
            }}
            className="w-36 py-1.5 text-xs"
            aria-label={t('super.difficulty')}
          >
            <option value="">{t('super.allDifficulties')}</option>
            <option value="easy">{t('status.easy')}</option>
            <option value="medium">{t('status.medium')}</option>
            <option value="hard">{t('status.hard')}</option>
          </Select>
          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setPage(1)
            }}
            className="w-36 py-1.5 text-xs"
            aria-label={t('common.status')}
          >
            <option value="">{t('super.allStatuses')}</option>
            <option value="active">{t('status.active')}</option>
            <option value="retired">{t('status.retired')}</option>
          </Select>
          {hasFilter ? (
            <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={resetFilters}>
              {t('super.resetFilter')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {error && !modalOpen && !groupOpen ? <Alert tone="error">{error}</Alert> : null}

      {tab === 'questions' ? (
        questions.isLoading ? (
          <Spinner label={t('common.loading')} />
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-ink-200 px-6 py-14 text-center">
            <FileText className="mx-auto text-ink-300" size={28} />
            <p className="mt-2 text-sm font-semibold text-ink-700">{t('super.noQuestions')}</p>
            <p className="mt-1 text-xs text-ink-500">{t('super.noQuestionsHint')}</p>
            <Button className="mt-4" onClick={openCreate}>
              <Plus size={15} /> {t('super.addQuestion')}
            </Button>
          </div>
        ) : (
          <div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('super.stem')}</th>
                  <th>{t('super.family')}</th>
                  <th>{t('super.difficulty')}</th>
                  <th>{t('super.correct')}</th>
                  <th>{t('common.status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((question) => {
                  const family = familyMap.get(question.familyId)
                  return (
                    <tr key={question.id}>
                      <td className="max-w-md">
                        <p className="line-clamp-2 text-xs font-medium text-ink-800">{question.stem}</p>
                        <div className="mt-1 flex items-center gap-1.5">
                          {question.audioUrl ? <Headphones size={11} className="text-ink-400" /> : null}
                          {question.imageUrl ? <ImageIcon size={11} className="text-ink-400" /> : null}
                          {question.groupId ? <Badge tone="purple">{t('super.groupBadge')}</Badge> : null}
                          <span className="text-[10px] uppercase text-ink-400">{question.type}</span>
                        </div>
                      </td>
                      <td className="text-xs text-ink-500">{family?.name ?? '—'}</td>
                      <td>
                        <Badge tone={question.difficulty === 'hard' ? 'red' : question.difficulty === 'easy' ? 'green' : 'amber'}>
                          {t(`status.${question.difficulty}`)}
                        </Badge>
                      </td>
                      <td className="text-xs font-bold text-emerald-700">{(question.correctJson ?? []).join(', ') || '—'}</td>
                      <td className="text-xs text-ink-500">{question.status}</td>
                      <td className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button onClick={() => openEdit(question)} className="rounded-md p-1.5 text-ink-500 hover:bg-ink-100">
                            <Pencil size={13} />
                          </button>
                          <button
                            onClick={() => remove.mutate(question.id)}
                            className="rounded-md p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {total > PAGE_SIZE ? (
            <Pager page={page} total={total} limit={PAGE_SIZE} onPage={setPage} label="soal" labelEn="questions" />
          ) : null}
          </div>
        )
      ) : groups.isLoading ? (
        <Spinner label={t('common.loading')} />
      ) : (groups.data?.groups.length ?? 0) === 0 ? (
        <div className="rounded-2xl border border-dashed border-ink-200 px-6 py-14 text-center">
          <p className="text-sm font-semibold text-ink-700">{t('super.noGroups')}</p>
          <p className="mt-1 text-xs text-ink-500">{t('super.noGroupsHint')}</p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {(groups.data?.groups ?? []).map((group) => (
            <div key={group.id} className="card p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-bold text-ink-900">{group.title ?? t('super.untitled')}</p>
                <button
                  onClick={() => removeGroup.mutate(group.id)}
                  className="rounded-md p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <p className="mt-1 text-[11px] text-ink-400">{familyMap.get(group.familyId)?.name ?? '—'}</p>
              <p className="mt-2 line-clamp-4 text-xs text-ink-600">{group.body ?? '—'}</p>
              {group.audioUrl ? <Badge tone="blue">audio</Badge> : null}
            </div>
          ))}
        </div>
      )}

      {/* question modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          setCreating(false)
          setEditing(null)
          setDuplicate(null)
        }}
        title={editing ? t('common.edit') : t('super.addQuestion')}
        wide
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setCreating(false)
                setEditing(null)
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button onClick={() => save.mutate({})} disabled={save.isPending || !canSave}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('super.family')}>
              <Select value={form.familyId} onChange={(e) => setForm((prev) => ({ ...prev, familyId: e.target.value }))}>
                <option value="">{t('super.choosePartType')}</option>
                {(families.data?.families ?? []).map((family) => (
                  <option key={family.id} value={family.id}>
                    [{family.examType}] {family.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('super.group')} hint={t('super.groupHint')}>
              <Select value={form.groupId} onChange={(e) => setForm((prev) => ({ ...prev, groupId: e.target.value }))}>
                <option value="">{t('super.noGroup')}</option>
                {(groups.data?.groups ?? [])
                  .filter((group) => !form.familyId || group.familyId === form.familyId)
                  .map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.title ?? group.id}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>

          <Field label={t('super.stem')} hint={form.type === 'cloze' ? t('super.clozeHint') : undefined}>
            <Textarea value={form.stem} onChange={(e) => setForm((prev) => ({ ...prev, stem: e.target.value }))} />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('super.questionType')}>
              <Select value={form.type} onChange={(e) => changeType(e.target.value as Question['type'])}>
                <option value="mc">{t('super.typeMc')}</option>
                <option value="multi">{t('super.typeMulti')}</option>
                <option value="matching">{t('super.typeMatching')}</option>
                <option value="cloze">{t('super.typeCloze')}</option>
                <option value="ordering">{t('super.typeOrdering')}</option>
                <option value="essay">{t('super.typeEssay')}</option>
                <option value="speaking">{t('super.typeSpeaking')}</option>
              </Select>
            </Field>
            <Field label={t('super.difficulty')}>
              <Select value={form.difficulty} onChange={(e) => setForm((prev) => ({ ...prev, difficulty: e.target.value }))}>
                <option value="easy">{t('status.easy')}</option>
                <option value="medium">{t('status.medium')}</option>
                <option value="hard">{t('status.hard')}</option>
              </Select>
            </Field>
          </div>

          {form.type === 'mc' || form.type === 'multi' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="label mb-0">{t('super.options')}</span>
                {form.options.length < OPTION_KEYS.length ? (
                  <button type="button" onClick={() => addOption('options')} className="text-xs font-semibold text-brand-600 hover:underline">
                    + {t('super.addOption')}
                  </button>
                ) : null}
              </div>
              {form.options.map((option, index) => (
                <div key={option.key} className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5">
                    <input
                      type={form.type === 'mc' ? 'radio' : 'checkbox'}
                      checked={form.correct.includes(option.key)}
                      onChange={(e) => {
                        if (form.type === 'mc') {
                          setForm((prev) => ({ ...prev, correct: [option.key] }))
                        } else {
                          setForm((prev) => ({
                            ...prev,
                            correct: e.target.checked
                              ? [...prev.correct, option.key]
                              : prev.correct.filter((key) => key !== option.key),
                          }))
                        }
                      }}
                      className="h-4 w-4 accent-brand-600"
                    />
                    <span className="w-4 text-xs font-bold text-ink-600">{option.key}</span>
                  </label>
                  <Input
                    value={option.text}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        options: prev.options.map((row, i) => (i === index ? { ...row, text: e.target.value } : row)),
                      }))
                    }
                    placeholder={t('super.optionPlaceholder', { key: option.key })}
                  />
                  {form.options.length > 2 ? (
                    <button
                      type="button"
                      onClick={() => removeOption('options', index)}
                      className="rounded-md p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={t('super.removeOption')}
                    >
                      <Trash2 size={13} />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : form.type === 'matching' ? (
            <div className="space-y-3">
              <Alert tone="info">{t('super.matchingHint')}</Alert>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <span className="label mb-0">{t('super.matchingLeft')}</span>
                  {form.options.map((option, index) => (
                    <div key={option.key} className="flex items-center gap-2">
                      <span className="w-5 text-xs font-bold text-ink-600">{option.key}</span>
                      <Input
                        value={option.text}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            options: prev.options.map((row, i) => (i === index ? { ...row, text: e.target.value } : row)),
                          }))
                        }
                        placeholder={t('super.optionPlaceholder', { key: option.key })}
                      />
                      {form.options.length > 2 ? (
                        <button
                          type="button"
                          onClick={() => removeOption('options', index)}
                          className="rounded-md p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                          aria-label={t('super.removeOption')}
                        >
                          <Trash2 size={13} />
                        </button>
                      ) : null}
                    </div>
                  ))}
                  {form.options.length < OPTION_KEYS.length ? (
                    <button type="button" onClick={() => addOption('options')} className="text-xs font-semibold text-brand-600 hover:underline">
                      + {t('super.addOption')}
                    </button>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <span className="label mb-0">{t('super.matchingRight')}</span>
                  {form.matchRight.map((option, index) => (
                    <div key={option.key} className="flex items-center gap-2">
                      <span className="w-5 text-xs font-bold text-ink-600">{option.key}</span>
                      <Input
                        value={option.text}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            matchRight: prev.matchRight.map((row, i) => (i === index ? { ...row, text: e.target.value } : row)),
                          }))
                        }
                        placeholder={t('super.optionPlaceholder', { key: option.key })}
                      />
                      {form.matchRight.length > 2 ? (
                        <button
                          type="button"
                          onClick={() => removeOption('matchRight', index)}
                          className="rounded-md p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                          aria-label={t('super.removeOption')}
                        >
                          <Trash2 size={13} />
                        </button>
                      ) : null}
                    </div>
                  ))}
                  {form.matchRight.length < OPTION_KEYS.length ? (
                    <button type="button" onClick={() => addOption('matchRight')} className="text-xs font-semibold text-brand-600 hover:underline">
                      + {t('super.addOption')}
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="space-y-2">
                <span className="label mb-0">{t('super.matchingPairs')}</span>
                {cleanOptions.map((option) => (
                  <div
                    key={option.key}
                    className="flex flex-col gap-2 rounded-xl border border-ink-200 px-3 py-2 text-sm sm:flex-row sm:items-center"
                  >
                    <span className="flex-1">
                      <b>{option.key}.</b> {option.text}
                    </span>
                    <span className="text-ink-400">→</span>
                    <Select
                      className="w-full py-1.5 text-xs sm:w-56"
                      aria-label={`${t('super.matchingPairs')} ${option.key}`}
                      value={matchMap[option.key] ?? ''}
                      onChange={(e) => setMatchPair(option.key, e.target.value)}
                    >
                      <option value="">—</option>
                      {cleanRight.map((choice) => (
                        <option key={choice.key} value={choice.key}>
                          {choice.key}. {choice.text}
                        </option>
                      ))}
                    </Select>
                  </div>
                ))}
              </div>
            </div>
          ) : form.type === 'cloze' ? (
            <div className="space-y-3">
              <Alert tone="info">{t('super.clozeBankHint')}</Alert>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="label mb-0">{t('super.clozeBank')}</span>
                  {form.options.length < OPTION_KEYS.length ? (
                    <button type="button" onClick={() => addOption('options')} className="text-xs font-semibold text-brand-600 hover:underline">
                      + {t('super.addOption')}
                    </button>
                  ) : null}
                </div>
                {form.options.map((option, index) => (
                  <div key={option.key} className="flex items-center gap-2">
                    <span className="w-5 text-xs font-bold text-ink-600">{option.key}</span>
                    <Input
                      value={option.text}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          options: prev.options.map((row, i) => (i === index ? { ...row, text: e.target.value } : row)),
                        }))
                      }
                      placeholder={t('super.optionPlaceholder', { key: option.key })}
                    />
                    <button
                      type="button"
                      onClick={() => removeOption('options', index)}
                      className="rounded-md p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={t('super.removeOption')}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
                {form.options.length === 0 ? <p className="text-xs text-ink-400">{t('super.clozeTypedNote')}</p> : null}
              </div>
              <div className="space-y-2">
                <span className="label mb-0">
                  {t('super.clozeAnswers')} ({clozeBlanks})
                </span>
                {clozeBlanks === 0 ? <Alert tone="warn">{t('super.clozeHint')}</Alert> : null}
                {Array.from({ length: clozeBlanks }).map((_, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <span className="w-16 shrink-0 text-xs font-bold text-ink-600">{t('super.clozeBlank', { n: index + 1 })}</span>
                    {clozeBank.length > 0 ? (
                      <Select
                        className="flex-1 py-1.5 text-xs"
                        aria-label={t('super.clozeBlank', { n: index + 1 })}
                        value={form.correct[index] ?? ''}
                        onChange={(e) => setClozeAnswer(index, e.target.value)}
                      >
                        <option value="">—</option>
                        {clozeBank.map((option) => (
                          <option key={option.key} value={option.key}>
                            {option.key}. {option.text}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Input
                        aria-label={t('super.clozeBlank', { n: index + 1 })}
                        value={form.correct[index] ?? ''}
                        onChange={(e) => setClozeAnswer(index, e.target.value)}
                        placeholder={t('super.clozeBlank', { n: index + 1 })}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : form.type === 'ordering' ? (
            <div className="space-y-2">
              <Alert tone="info">{t('super.orderingHint')}</Alert>
              {form.options.map((option, index) => (
                <div key={option.key} className="flex items-center gap-2">
                  <div className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => moveOption(index, -1)}
                      disabled={index === 0}
                      className="rounded p-0.5 text-ink-400 hover:bg-ink-100 disabled:opacity-30"
                      aria-label="Naikkan"
                    >
                      <ChevronUp size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveOption(index, 1)}
                      disabled={index === form.options.length - 1}
                      className="rounded p-0.5 text-ink-400 hover:bg-ink-100 disabled:opacity-30"
                      aria-label="Turunkan"
                    >
                      <ChevronDown size={12} />
                    </button>
                  </div>
                  <span className="grid h-6 w-6 place-items-center rounded-md bg-ink-100 text-xs font-bold text-ink-600">
                    {index + 1}
                  </span>
                  <Input
                    value={option.text}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        options: prev.options.map((row, i) => (i === index ? { ...row, text: e.target.value } : row)),
                      }))
                    }
                    placeholder={t('super.optionPlaceholder', { key: option.key })}
                  />
                  {form.options.length > 2 ? (
                    <button
                      type="button"
                      onClick={() => removeOption('options', index)}
                      className="rounded-md p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={t('super.removeOption')}
                    >
                      <Trash2 size={13} />
                    </button>
                  ) : null}
                </div>
              ))}
              {form.options.length < OPTION_KEYS.length ? (
                <button type="button" onClick={() => addOption('options')} className="text-xs font-semibold text-brand-600 hover:underline">
                  + {t('super.addOption')}
                </button>
              ) : null}
            </div>
          ) : (
            <Alert tone="info">{t('super.essayNote')}</Alert>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('super.audioUrl')}>
              <Input value={form.audioUrl} onChange={(e) => setForm((prev) => ({ ...prev, audioUrl: e.target.value }))} />
            </Field>
            <Field label={t('super.imageUrl')}>
              <Input value={form.imageUrl} onChange={(e) => setForm((prev) => ({ ...prev, imageUrl: e.target.value }))} />
            </Field>
          </div>

          <Field label={t('super.explanation')}>
            <Textarea
              value={form.explanation}
              onChange={(e) => setForm((prev) => ({ ...prev, explanation: e.target.value }))}
              className="min-h-16"
            />
          </Field>

          {duplicate ? (
            <Alert tone="warn">
              <p className="font-semibold">{t('super.duplicateWarning')}</p>
              <p className="mt-1 text-xs">
                {t('super.duplicateDetail')}: “{duplicate.stem.slice(0, 180)}”
              </p>
              <Button
                variant="soft"
                className="mt-2 px-3 py-1.5 text-xs"
                disabled={save.isPending}
                onClick={() => save.mutate({ allowDuplicate: true })}
              >
                {t('super.saveAnyway')}
              </Button>
            </Alert>
          ) : null}
          {error && !duplicate ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>

      {/* group modal */}
      <Modal
        open={groupOpen}
        onClose={() => setGroupOpen(false)}
        title={t('super.group')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setGroupOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => saveGroup.mutate()} disabled={saveGroup.isPending || !groupForm.familyId}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label={t('super.family')}>
            <Select value={groupForm.familyId} onChange={(e) => setGroupForm((prev) => ({ ...prev, familyId: e.target.value }))}>
              <option value="">— pilih tipe —</option>
              {(families.data?.families ?? []).map((family) => (
                <option key={family.id} value={family.id}>
                  [{family.examType}] {family.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('super.groupTitle')}>
            <Input value={groupForm.title} onChange={(e) => setGroupForm((prev) => ({ ...prev, title: e.target.value }))} />
          </Field>
          <Field label={t('super.groupBody')}>
            <Textarea
              value={groupForm.body}
              onChange={(e) => setGroupForm((prev) => ({ ...prev, body: e.target.value }))}
              className="min-h-32"
            />
          </Field>
          <Field label={t('super.audioUrl')}>
            <Input value={groupForm.audioUrl} onChange={(e) => setGroupForm((prev) => ({ ...prev, audioUrl: e.target.value }))} />
          </Field>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>
      {/* import modal */}
      <Modal
        open={importOpen}
        onClose={() => {
          setImportOpen(false)
          setImportResult(null)
        }}
        title={t('super.importTitle')}
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => { setImportOpen(false); setImportResult(null) }}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => runImport.mutate(true)}
              disabled={runImport.isPending || importCsv.trim().length === 0}
            >
              {runImport.isPending ? t('super.validating') : t('super.validateFirst')}
            </Button>
            <Button
              onClick={() => runImport.mutate(false)}
              disabled={runImport.isPending || importCsv.trim().length === 0 || (importResult ? !importResult.ok : false)}
            >
              <Upload size={14} /> {t('super.importCsv')} {importResult?.ok && !importResult.dryRun ? t('super.importAgain') : ''}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Alert tone="info">
            {t('super.importHint1')} <b>family</b>, <b>stem</b>, <b>correct</b>. {t('super.importHint2')}{' '}
            <b>option_a</b>…<b>option_h</b>. {t('super.importHint3')} <b>group</b> {t('super.importHint4')}
            <span className="mt-1 block">{t('super.importHintTypes')}</span>
          </Alert>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void readFile(file)
              }}
            />
            <Button variant="ghost" onClick={() => fileInput.current?.click()}>
              <FileText size={14} /> {t('super.chooseCsv')}
            </Button>
            <a
              href={`/api/admin/bank/import/template${familyId ? `?family=${encodeURIComponent(familyMap.get(familyId)?.code ?? '')}` : ''}`}
              className="btn-ghost"
              download
            >
              <Download size={14} /> {t('super.downloadTemplate')}
            </a>
            {importFileName ? <span className="text-xs text-ink-500">{importFileName}</span> : null}
          </div>

          <Field label={t('super.csvContent')} hint={t('super.csvPasteHint')}>
            <Textarea
              value={importCsv}
              onChange={(e) => {
                setImportCsv(e.target.value)
                setImportResult(null)
              }}
              className="min-h-40 font-mono text-[11px]"
              placeholder="family,stem,option_a,option_b,option_c,option_d,correct,difficulty"
            />
          </Field>

          {importResult ? (
            <div className="rounded-xl border border-ink-200 bg-ink-50/60 p-3">
              <div className="flex items-center gap-2">
                {importResult.ok ? (
                  <CheckCircle2 size={16} className="text-emerald-600" />
                ) : (
                  <XCircle size={16} className="text-rose-600" />
                )}
                <p className="text-xs font-bold text-ink-800">
                  {importResult.ok
                    ? importResult.dryRun
                      ? t('super.importOk')
                      : t('super.importDone')
                    : t('super.importIssues', { n: importResult.issues.length })}
                </p>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-ink-600 sm:grid-cols-5">
                <div><span className="font-bold text-ink-900">{importResult.questionsCreated}</span> {t('super.questionsCount')}</div>
                <div><span className="font-bold text-ink-900">{importResult.groupsCreated}</span> {t('super.groupsCount')}</div>
                <div><span className="font-bold text-ink-900">{importResult.families}</span> {t('super.familiesCount')}</div>
                <div><span className="font-bold text-ink-900">{importResult.skipped}</span> {t('super.skippedCount')}</div>
                <div><span className="font-bold text-ink-900">{importResult.duplicates}</span> {t('super.duplicatesCount')}</div>
              </div>

              {importResult.duplicates > 0 ? (
                <p className="mt-2 text-[11px] font-semibold text-amber-700">
                  {t('super.importDuplicates', { n: importResult.duplicates })}
                </p>
              ) : null}
              {(importResult.warnings ?? []).length > 0 ? (
                <ul className="mt-1 max-h-32 space-y-1 overflow-auto">
                  {(importResult.warnings ?? []).map((warning, index) => (
                    <li key={index} className="text-[11px] text-amber-700">
                      {t('super.row')} {warning.line}
                      {warning.family ? ` (${warning.family})` : ''}: {warning.message}
                    </li>
                  ))}
                </ul>
              ) : null}

              {importResult.issues.length > 0 ? (
                <ul className="mt-2 max-h-48 space-y-1 overflow-auto">
                  {importResult.issues.map((issue, index) => (
                    <li key={index} className="text-[11px] text-rose-700">
                      {t('super.row')} {issue.line}
                      {issue.family ? ` (${issue.family})` : ''}: {issue.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>

      {/* restore modal */}
      <Modal
        open={restoreOpen}
        onClose={() => {
          setRestoreOpen(false)
          setRestoreResult(null)
        }}
        title={t('super.restoreTitle')}
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setRestoreOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => runRestore.mutate(true)}
              disabled={runRestore.isPending || restoreCsv.trim().length === 0}
            >
              {runRestore.isPending ? t('super.validating') : t('super.validateFirst')}
            </Button>
            <Button
              onClick={() => runRestore.mutate(false)}
              disabled={runRestore.isPending || restoreCsv.trim().length === 0 || (restoreResult ? !restoreResult.ok : false)}
            >
              <RotateCcw size={14} /> {t('super.restore')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Alert tone="info">
            {t('super.restoreHint1')} <b>id soal dan id grup</b> {t('super.restoreHint2')}
          </Alert>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={restoreInput}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void readBackup(file)
              }}
            />
            <Button variant="ghost" onClick={() => restoreInput.current?.click()}>
              <FileText size={14} /> {t('super.chooseBackup')}
            </Button>
            {restoreFileName ? <span className="text-xs text-ink-500">{restoreFileName}</span> : null}
          </div>
          <Field label={t('super.backupContent')} hint={t('super.backupHint')}>
            <Textarea
              value={restoreCsv}
              onChange={(e) => {
                setRestoreCsv(e.target.value)
                setRestoreResult(null)
              }}
              className="min-h-40 font-mono text-[11px]"
              placeholder="id,family,group_id,stem,correct,…"
            />
          </Field>
          {restoreResult ? (
            <div className="rounded-xl border border-ink-200 bg-ink-50/60 p-3">
              <div className="flex items-center gap-2">
                {restoreResult.ok ? (
                  <CheckCircle2 size={16} className="text-emerald-600" />
                ) : (
                  <XCircle size={16} className="text-rose-600" />
                )}
                <p className="text-xs font-bold text-ink-800">
                  {restoreResult.ok
                    ? restoreResult.dryRun
                      ? t('super.restoreOk')
                      : t('super.restoreDone')
                    : t('super.importIssues', { n: restoreResult.issues.length })}
                </p>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-ink-600">
                <div><span className="font-bold text-ink-900">{restoreResult.questions}</span> {t('super.questionsCount')}</div>
                <div><span className="font-bold text-ink-900">{restoreResult.groups}</span> {t('super.groupsCount')}</div>
                <div><span className="font-bold text-ink-900">{restoreResult.skipped}</span> {t('super.skippedCount')}</div>
              </div>
              {restoreResult.issues.length ? (
                <ul className="mt-2 max-h-40 space-y-1 overflow-auto">
                  {restoreResult.issues.map((issue, index) => (
                    <li key={index} className="text-[11px] text-rose-700">
                      {t('super.row')} {issue.line}: {issue.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      </Modal>
    </SuperLayout>
  )
}
