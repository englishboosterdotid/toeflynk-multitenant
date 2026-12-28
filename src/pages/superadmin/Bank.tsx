import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Download, FileText, Headphones, Image as ImageIcon, Pencil, Plus, RotateCcw, Trash2, Upload, XCircle } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Alert, Badge, Button, Field, Input, Modal, Select, Spinner, Tabs, Textarea } from '../../components/ui'
import { api } from '../../lib/api'
import { useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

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
  issues: ImportIssue[]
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
  type: 'mc' | 'multi' | 'essay' | 'speaking'
  stem: string
  optionsJson: { key: string; text: string }[] | null
  correctJson: string[] | null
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
  correct: ['A'],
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

  const questions = useQuery({
    queryKey: ['super-bank', familyId],
    queryFn: () => api.get<{ questions: Question[] }>(`/api/admin/bank${familyId ? `?familyId=${familyId}` : ''}`),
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
    mutationFn: () => {
      const payload = {
        familyId: form.familyId,
        groupId: form.groupId || null,
        type: form.type,
        stem: form.stem,
        options: form.type === 'mc' || form.type === 'multi' ? form.options.filter((o) => o.text.trim()) : [],
        correct: form.type === 'essay' || form.type === 'speaking' ? [] : form.correct,
        audioUrl: form.audioUrl || null,
        imageUrl: form.imageUrl || null,
        difficulty: form.difficulty,
        explanation: form.explanation || null,
        tags: [],
      }
      return editing ? api.patch(`/api/admin/bank/${editing.id}`, payload) : api.post('/api/admin/bank', payload)
    },
    onSuccess: () => {
      refresh()
      setCreating(false)
      setEditing(null)
      setError('')
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('super.saveQuestionError')),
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
    setError('')
  }

  const openEdit = (question: Question) => {
    setForm({
      familyId: question.familyId,
      groupId: question.groupId ?? '',
      type: question.type,
      stem: question.stem,
      options: question.optionsJson?.length ? question.optionsJson : blankQuestion.options,
      correct: question.correctJson ?? [],
      audioUrl: question.audioUrl ?? '',
      imageUrl: question.imageUrl ?? '',
      difficulty: question.difficulty,
      explanation: question.explanation ?? '',
    })
    setEditing(question)
    setError('')
  }

  const rows = questions.data?.questions ?? []
  const modalOpen = creating || Boolean(editing)

  return (
    <SuperLayout title={t('nav.bank')} subtitle={t('super.bankSubtitle')}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            tabs={[
              { id: 'questions' as const, label: t('super.addQuestion'), count: rows.length },
              { id: 'groups' as const, label: t('super.group'), count: groups.data?.groups.length ?? 0 },
            ]}
            value={tab}
            onChange={setTab}
          />
          <Select value={familyId} onChange={(e) => setFamilyId(e.target.value)} className="w-64 py-1.5 text-xs">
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
            <Button onClick={() => save.mutate()} disabled={save.isPending || form.stem.trim().length < 3 || !form.familyId}>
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

          <Field label={t('super.stem')}>
            <Textarea value={form.stem} onChange={(e) => setForm((prev) => ({ ...prev, stem: e.target.value }))} />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('super.questionType')}>
              <Select value={form.type} onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value as any }))}>
                <option value="mc">{t('super.typeMc')}</option>
                <option value="multi">{t('super.typeMulti')}</option>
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
              <span className="label mb-0">{t('super.options')}</span>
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
                </div>
              ))}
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

          {error ? <Alert tone="error">{error}</Alert> : null}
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
              <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-ink-600 sm:grid-cols-4">
                <div><span className="font-bold text-ink-900">{importResult.questionsCreated}</span> {t('super.questionsCount')}</div>
                <div><span className="font-bold text-ink-900">{importResult.groupsCreated}</span> {t('super.groupsCount')}</div>
                <div><span className="font-bold text-ink-900">{importResult.families}</span> {t('super.familiesCount')}</div>
                <div><span className="font-bold text-ink-900">{importResult.skipped}</span> {t('super.skippedCount')}</div>
              </div>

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
