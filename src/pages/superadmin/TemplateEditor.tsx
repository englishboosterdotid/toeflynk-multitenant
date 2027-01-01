import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Badge, Button, Field, Input, Modal, Select, Spinner, StatusBadge, Textarea } from '../../components/ui'
import { api } from '../../lib/api'
import { useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

interface Family {
  id: string
  examType: string
  skill: string
  code: string
  name: string
}

interface Part {
  id: string
  sectionId: string
  familyId: string
  position: number
  instructions: string | null
  questionCount: number
  groupMode: 'single' | 'passage' | 'conversation' | 'talk'
  groupCount: number
  questionsPerGroup: number
  audioMode: 'per_question' | 'per_group' | 'section'
  poolMin: number
  onShortfall: 'fail' | 'best_effort'
  familyCode: string
  familyName: string
}

interface Section {
  id: string
  templateId: string
  skill: string
  position: number
  durationMin: number
  instructions: string | null
  parts: Part[]
}

interface Template {
  id: string
  examType: string
  name: string
  version: number
  status: string
  scoringProfileId: string | null
  settingsJson: Record<string, any> | null
  publishedAt: string | null
}

const skillLabel: Record<string, string> = {
  listening: 'Listening',
  structure: 'Structure',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking',
  grammar: 'Grammar',
  vocabulary: 'Vocabulary',
  pronunciation: 'Sounds & Pronunciation',
  numbers: 'Time & Numbers',
}

export default function SuperTemplateEditor() {
  const { templateId = '' } = useParams()
  const { t } = useI18n()
  const queryClient = useQueryClient()

  const [addSection, setAddSection] = useState(false)
  const [addPartFor, setAddPartFor] = useState<Section | null>(null)
  const [problems, setProblems] = useState<string[]>([])
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  const detail = useQuery({
    queryKey: ['super-template', templateId],
    queryFn: () => api.get<{ template: Template; sections: Section[] }>(`/api/admin/templates/${templateId}`),
  })

  const families = useQuery({
    queryKey: ['super-families'],
    queryFn: () => api.get<{ families: Family[] }>('/api/admin/families'),
  })

  const profiles = useQuery({
    queryKey: ['super-scoring'],
    queryFn: () => api.get<{ profiles: { id: string; examType: string; name: string }[] }>('/api/admin/scoring-profiles'),
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['super-template', templateId] })

  const patchTemplate = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch(`/api/admin/templates/${templateId}`, body),
    onSuccess: () => {
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
      setProblems([])
      setError('')
      void refresh()
    },
    onError: (err: any) => {
      setProblems(err?.problems ?? [])
      setError(err instanceof Error ? err.message : t('super.savingError'))
    },
  })

  const removeSection = useMutation({
    mutationFn: (id: string) => api.del(`/api/admin/sections/${id}`),
    onSuccess: () => void refresh(),
    onError: (err) => setError(err instanceof Error ? err.message : t('super.removeSectionError')),
  })

  const removePart = useMutation({
    mutationFn: (id: string) => api.del(`/api/admin/parts/${id}`),
    onSuccess: () => void refresh(),
    onError: (err) => setError(err instanceof Error ? err.message : t('super.removePartError')),
  })

  if (detail.isLoading) return <Spinner label={t('common.loading')} />
  const template = detail.data?.template
  if (!template) return <Alert tone="error">{t('super.templateMissing')}</Alert>

  const sections = detail.data?.sections ?? []
  const settings = template.settingsJson ?? {}
  const totalQuestions = sections.reduce(
    (sum, section) =>
      sum +
      section.parts.reduce(
        (partSum, part) =>
          partSum + (part.groupMode === 'single' ? part.questionCount : part.groupCount * (part.questionsPerGroup || 1)),
        0,
      ),
    0,
  )
  const totalDuration = sections.reduce((sum, section) => sum + section.durationMin, 0)

  const setSetting = (key: string, value: unknown) =>
    patchTemplate.mutate({ settings: { ...settings, [key]: value } })

  return (
    <SuperLayout
      title={template.name}
      subtitle={`v${template.version} · ${t('super.questionsBadge', { n: totalQuestions })} · ${t('super.durationMinutes', { n: totalDuration })}`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link to="/admin/template" className="text-xs font-semibold text-ink-500 hover:text-ink-800">
          ← {t('nav.templates')}
        </Link>
        <div className="flex items-center gap-2">
          <StatusBadge status={template.status} label={t(`status.${template.status}`)} />
          {template.status !== 'active' ? (
            <Button onClick={() => patchTemplate.mutate({ status: 'active' })} disabled={patchTemplate.isPending}>
              <ShieldCheck size={15} /> {t('super.activateTemplate')}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => patchTemplate.mutate({ status: 'retired' })}>
              {t('status.retired')}
            </Button>
          )}
        </div>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {problems.length ? (
        <div className="mt-3 rounded-xl bg-amber-50 px-4 py-3">
          <p className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
            <AlertTriangle size={14} /> {t('super.problems')}
          </p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-amber-800">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {saved ? (
        <div className="mt-3">
          <Alert tone="success">{t('common.success')}</Alert>
        </div>
      ) : null}

      <div className="mt-4 grid gap-5 xl:grid-cols-[1fr_320px]">
        {/* sections */}
        <div className="space-y-4">
          {sections.map((section) => (
            <SectionCard
              key={section.id}
              section={section}
              onAddPart={() => setAddPartFor(section)}
              onRemovePart={(id) => removePart.mutate(id)}
              onRemoveSection={() => removeSection.mutate(section.id)}
              onPatch={(body) => api.patch(`/api/admin/sections/${section.id}`, body).then(refresh)}
              onPatchPart={(id, body) => api.patch(`/api/admin/parts/${id}`, body).then(refresh)}
            />
          ))}

          <button
            onClick={() => setAddSection(true)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-ink-200 py-5 text-sm font-semibold text-ink-500 transition hover:border-brand-300 hover:text-brand-600"
          >
            <Plus size={16} /> {t('super.addSection')}
          </button>
        </div>

        {/* settings */}
        <aside className="space-y-4">
          <div className="card p-5">
            <h2 className="text-sm font-bold">{t('super.scoreProfile')}</h2>
            <div className="mt-3 space-y-3">
              <Field label={t('common.name')}>
                <Input
                  defaultValue={template.name}
                  onBlur={(e) => e.target.value !== template.name && patchTemplate.mutate({ name: e.target.value })}
                />
              </Field>
              <Field label={t('super.scoringProfileLabel')}>
                <Select
                  value={template.scoringProfileId ?? ''}
                  onChange={(e) => patchTemplate.mutate({ scoringProfileId: e.target.value })}
                >
                  <option value="">{t('super.defaultExamProfile')}</option>
                  {(profiles.data?.profiles ?? [])
                    .filter((profile) => profile.examType === template.examType)
                    .map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.name}
                      </option>
                    ))}
                </Select>
              </Field>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-bold">{t('super.examSettings')}</h2>
            <div className="mt-3 space-y-3">
              {[
                { key: 'shuffleQuestions', label: t('super.shuffleQuestions'), type: 'toggle' },
                { key: 'shuffleOptions', label: t('super.shuffleOptions'), type: 'toggle' },
                { key: 'allowBack', label: t('super.allowBack'), type: 'toggle' },
                { key: 'showResult', label: t('super.showResult'), type: 'toggle' },
              ].map((item) => (
                <label key={item.key} className="flex cursor-pointer items-center justify-between gap-3 text-xs font-semibold text-ink-700">
                  {item.label}
                  <input
                    type="checkbox"
                    checked={Boolean(settings[item.key])}
                    onChange={(e) => setSetting(item.key, e.target.checked)}
                    className="h-4 w-8 cursor-pointer appearance-none rounded-full bg-ink-200 transition checked:bg-brand-600"
                  />
                </label>
              ))}

              <Field label={t('super.maxViolations')}>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  defaultValue={settings.maxViolations ?? 5}
                  onBlur={(e) => setSetting('maxViolations', Number(e.target.value))}
                />
              </Field>
              <Field label={t('super.excludeLastAttempts')} hint={t('super.excludeLastAttemptsHint')}>
                <Input
                  type="number"
                  min={0}
                  max={10}
                  defaultValue={settings.excludeLastAttempts ?? 3}
                  onBlur={(e) => setSetting('excludeLastAttempts', Number(e.target.value))}
                />
              </Field>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-bold">{t('super.blueprintSummary')}</h2>
            <dl className="mt-3 space-y-2 text-xs">
              {[
                [t('super.sectionCol'), sections.length],
                [t('super.partsTypes'), sections.reduce((sum, section) => sum + section.parts.length, 0)],
                [t('super.totalQuestions'), totalQuestions],
                [t('super.durationLabel'), t('super.durationMinutes', { n: totalDuration })],
              ].map(([label, value]) => (
                <div key={String(label)} className="flex items-center justify-between">
                  <dt className="text-ink-500">{label}</dt>
                  <dd className="font-bold text-ink-800">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </aside>
      </div>

      <AddSectionModal
        open={addSection}
        onClose={() => setAddSection(false)}
        templateId={templateId}
        nextPosition={sections.length}
        onDone={refresh}
      />

      <AddPartModal
        open={Boolean(addPartFor)}
        onClose={() => setAddPartFor(null)}
        section={addPartFor}
        examType={template.examType}
        families={families.data?.families ?? []}
        onDone={refresh}
      />
    </SuperLayout>
  )
}

/* ------------------------------ section card ------------------------------ */

function SectionCard({
  section,
  onAddPart,
  onRemovePart,
  onRemoveSection,
  onPatch,
  onPatchPart,
}: {
  section: Section
  onAddPart: () => void
  onRemovePart: (id: string) => void
  onRemoveSection: () => void
  onPatch: (body: Record<string, unknown>) => void
  onPatchPart: (id: string, body: Record<string, unknown>) => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(true)
  const [duration, setDuration] = useState(String(section.durationMin))
  const [instructions, setInstructions] = useState(section.instructions ?? '')

  useEffect(() => {
    setDuration(String(section.durationMin))
    setInstructions(section.instructions ?? '')
  }, [section.durationMin, section.instructions])

  const questions = section.parts.reduce(
    (sum, part) => sum + (part.groupMode === 'single' ? part.questionCount : part.groupCount * (part.questionsPerGroup || 1)),
    0,
  )

  return (
    <div className="card overflow-hidden p-0">
      <div className="flex items-center gap-3 border-b border-ink-100 px-4 py-3">
        <button onClick={() => setOpen((v) => !v)} className="rounded-lg p-1 text-ink-400 hover:bg-ink-100">
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-bold text-ink-900">
            {skillLabel[section.skill] ?? section.skill}
            <Badge tone="slate">{t('super.partsBadge', { n: section.parts.length })}</Badge>
            <Badge tone="blue">{t('super.questionsBadge', { n: questions })}</Badge>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              min={1}
              max={240}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              onBlur={() => Number(duration) !== section.durationMin && onPatch({ durationMin: Number(duration) })}
              className="w-16 px-2 py-1 text-xs"
            />
            <span className="text-[11px] text-ink-400">{t('super.minutesShort')}</span>
          </div>
          <button onClick={onRemoveSection} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600">
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {open ? (
        <div className="space-y-3 px-4 py-4">
          <Field label={t('super.sectionInstructions')} hint={t('super.sectionInstructionsHint')}>
            <Textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              onBlur={() => instructions !== (section.instructions ?? '') && onPatch({ instructions })}
              className="min-h-16 text-xs"
            />
          </Field>

          <div className="space-y-2">
            {section.parts.map((part) => (
              <PartRow key={part.id} part={part} onRemove={() => onRemovePart(part.id)} onPatch={(body) => onPatchPart(part.id, body)} />
            ))}

            <button
              onClick={onAddPart}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-ink-200 py-2.5 text-xs font-semibold text-ink-500 hover:border-brand-300 hover:text-brand-600"
            >
              <Plus size={13} /> {t('super.addPart')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/* -------------------------------- part row -------------------------------- */

function PartRow({
  part,
  onRemove,
  onPatch,
}: {
  part: Part
  onRemove: () => void
  onPatch: (body: Record<string, unknown>) => void
}) {
  const { t } = useI18n()
  const [form, setForm] = useState({
    questionCount: part.questionCount,
    groupMode: part.groupMode,
    groupCount: part.groupCount,
    questionsPerGroup: part.questionsPerGroup,
    audioMode: part.audioMode,
    poolMin: part.poolMin,
    onShortfall: part.onShortfall,
  })
  const [dirty, setDirty] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const update = (patch: Partial<typeof form>) => {
    setForm((prev) => ({ ...prev, ...patch }))
    setDirty(true)
  }

  useEffect(() => {
    if (!dirty) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      onPatch({ ...form, questionCount: Number(form.questionCount) })
      setDirty(false)
    }, 700)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [form, dirty, onPatch])

  const quota = form.groupMode === 'single' ? form.questionCount : form.groupCount * (form.questionsPerGroup || 1)
  const groupModeLabel: Record<string, string> = {
    single: t('super.gmGroup'),
    passage: t('super.gmPassage'),
    conversation: t('super.gmConversation'),
    talk: t('super.gmTalk'),
  }

  return (
    <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Layers size={14} className="text-ink-400" />
          <span className="truncate text-xs font-bold text-ink-800">{part.familyName}</span>
          <code className="rounded bg-ink-200/70 px-1.5 py-0.5 text-[10px] font-bold text-ink-600">{part.familyCode}</code>
          {dirty ? <Loader2 size={11} className="animate-spin text-ink-400" /> : null}
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={quota > 0 ? 'blue' : 'red'}>{t('super.questionsBadge', { n: quota })}</Badge>
          <button onClick={onRemove} className="rounded-md p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600">
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <label className="block">
          <span className="text-[10px] font-bold uppercase tracking-wide text-ink-400">{t('super.modeCol')}</span>
          <Select
            value={form.groupMode}
            onChange={(e) => update({ groupMode: e.target.value as any })}
            className="mt-1 px-2 py-1 text-xs"
          >
            {Object.entries(groupModeLabel).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </label>

        {form.groupMode === 'single' ? (
          <label className="block">
            <span className="text-[10px] font-bold uppercase tracking-wide text-ink-400">{t('super.questionsCountLabel')}</span>
            <Input
              type="number"
              min={0}
              value={form.questionCount}
              onChange={(e) => update({ questionCount: Number(e.target.value) })}
              className="mt-1 px-2 py-1 text-xs"
            />
          </label>
        ) : (
          <>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wide text-ink-400">{t('super.groupCount')}</span>
              <Input
                type="number"
                min={0}
                value={form.groupCount}
                onChange={(e) => update({ groupCount: Number(e.target.value) })}
                className="mt-1 px-2 py-1 text-xs"
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wide text-ink-400">{t('super.perGroup')}</span>
              <Input
                type="number"
                min={0}
                value={form.questionsPerGroup}
                onChange={(e) => update({ questionsPerGroup: Number(e.target.value) })}
                className="mt-1 px-2 py-1 text-xs"
              />
            </label>
          </>
        )}

        <label className="block">
          <span className="text-[10px] font-bold uppercase tracking-wide text-ink-400">Audio</span>
          <Select
            value={form.audioMode}
            onChange={(e) => update({ audioMode: e.target.value as any })}
            className="mt-1 px-2 py-1 text-xs"
          >
            <option value="per_question">{t('super.audioPerQuestion')}</option>
            <option value="per_group">{t('super.audioPerGroup')}</option>
            <option value="section">{t('super.audioPerSection')}</option>
          </Select>
        </label>

        <label className="block">
          <span className="text-[10px] font-bold uppercase tracking-wide text-ink-400">{t('super.poolMin')}</span>
          <Input
            type="number"
            min={0}
            value={form.poolMin}
            onChange={(e) => update({ poolMin: Number(e.target.value) })}
            className="mt-1 px-2 py-1 text-xs"
          />
        </label>

        <label className="block">
          <span className="text-[10px] font-bold uppercase tracking-wide text-ink-400">{t('super.shortfallLabel')}</span>
          <Select
            value={form.onShortfall}
            onChange={(e) => update({ onShortfall: e.target.value as any })}
            className="mt-1 px-2 py-1 text-xs"
          >
            <option value="fail">{t('super.shortfallFail')}</option>
            <option value="best_effort">{t('super.shortfallBestEffort')}</option>
          </Select>
        </label>
      </div>
    </div>
  )
}

/* -------------------------------- modals -------------------------------- */

function AddSectionModal({
  open,
  onClose,
  templateId,
  nextPosition,
  onDone,
}: {
  open: boolean
  onClose: () => void
  templateId: string
  nextPosition: number
  onDone: () => void
}) {
  const { t } = useI18n()
  const [form, setForm] = useState({ skill: 'listening', durationMin: 35, instructions: '' })
  const [error, setError] = useState('')

  const create = useMutation({
    mutationFn: () => api.post(`/api/admin/templates/${templateId}/sections`, { ...form, position: nextPosition }),
    onSuccess: () => {
      onDone()
      onClose()
      setError('')
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('super.addSectionError')),
  })

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('super.addSection')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => create.mutate()} disabled={create.isPending}>
            {t('common.create')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('super.skillLabel')}>
          <Select value={form.skill} onChange={(e) => setForm((prev) => ({ ...prev, skill: e.target.value }))}>
            {Object.entries(skillLabel).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('super.durationMinLabel')}>
          <Input
            type="number"
            min={1}
            max={240}
            value={form.durationMin}
            onChange={(e) => setForm((prev) => ({ ...prev, durationMin: Number(e.target.value) }))}
          />
        </Field>
        <Field label={t('super.instructionsOptional')}>
          <Textarea value={form.instructions} onChange={(e) => setForm((prev) => ({ ...prev, instructions: e.target.value }))} />
        </Field>
        {error ? <Alert tone="error">{error}</Alert> : null}
      </div>
    </Modal>
  )
}

function AddPartModal({
  open,
  onClose,
  section,
  examType,
  families,
  onDone,
}: {
  open: boolean
  onClose: () => void
  section: Section | null
  examType: string
  families: Family[]
  onDone: () => void
}) {
  const { t } = useI18n()
  const available = families.filter((family) => family.examType === examType && family.skill === section?.skill)
  const groupModeLabel: Record<string, string> = {
    single: t('super.gmGroup'),
    passage: t('super.gmPassage'),
    conversation: t('super.gmConversation'),
    talk: t('super.gmTalk'),
  }

  const [form, setForm] = useState({
    familyId: '',
    questionCount: 6,
    groupMode: 'single' as Part['groupMode'],
    groupCount: 1,
    questionsPerGroup: 2,
    audioMode: 'per_question' as Part['audioMode'],
    poolMin: 0,
    onShortfall: 'fail' as Part['onShortfall'],
  })
  const [error, setError] = useState('')

  useEffect(() => {
    if (available.length && !form.familyId) setForm((prev) => ({ ...prev, familyId: available[0].id }))
  }, [available, form.familyId])

  const create = useMutation({
    mutationFn: () =>
      api.post(`/api/admin/sections/${section?.id}/parts`, { ...form, position: section?.parts.length ?? 0 }),
    onSuccess: () => {
      onDone()
      onClose()
      setError('')
      setForm((prev) => ({ ...prev, familyId: '', questionCount: 6, groupCount: 1, questionsPerGroup: 2 }))
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('super.addPartError')),
  })

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${t('super.addPart')} — ${skillLabel[section?.skill ?? ''] ?? ''}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => create.mutate()} disabled={!form.familyId || create.isPending}>
            {t('common.create')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('super.family')} hint={t('super.familyHint')}>
          <Select value={form.familyId} onChange={(e) => setForm((prev) => ({ ...prev, familyId: e.target.value }))}>
            <option value="">{t('super.choosePartType')}</option>
            {available.map((family) => (
              <option key={family.id} value={family.id}>
                {family.name} ({family.code})
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('super.groupMode')}>
          <Select value={form.groupMode} onChange={(e) => setForm((prev) => ({ ...prev, groupMode: e.target.value as any }))}>
            {Object.entries(groupModeLabel).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>

        {form.groupMode === 'single' ? (
          <Field label={t('super.questionCount')}>
            <Input
              type="number"
              min={0}
              value={form.questionCount}
              onChange={(e) => setForm((prev) => ({ ...prev, questionCount: Number(e.target.value) }))}
            />
          </Field>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('super.groupCount')}>
              <Input
                type="number"
                min={0}
                value={form.groupCount}
                onChange={(e) => setForm((prev) => ({ ...prev, groupCount: Number(e.target.value) }))}
              />
            </Field>
            <Field label={t('super.perGroup')}>
              <Input
                type="number"
                min={0}
                value={form.questionsPerGroup}
                onChange={(e) => setForm((prev) => ({ ...prev, questionsPerGroup: Number(e.target.value) }))}
              />
            </Field>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Audio">
            <Select value={form.audioMode} onChange={(e) => setForm((prev) => ({ ...prev, audioMode: e.target.value as any }))}>
              <option value="per_question">{t('super.audioPerQuestion')}</option>
              <option value="per_group">{t('super.audioPerGroup')}</option>
              <option value="section">{t('super.audioPerSection')}</option>
            </Select>
          </Field>
          <Field label={t('super.poolMin')}>
            <Input
              type="number"
              min={0}
              value={form.poolMin}
              onChange={(e) => setForm((prev) => ({ ...prev, poolMin: Number(e.target.value) }))}
            />
          </Field>
        </div>

        <div className="rounded-xl bg-ink-50 px-3 py-2.5 text-xs text-ink-500">
          {t('super.partQuota')}{' '}
          <span className="font-bold text-ink-800">
            {form.groupMode === 'single' ? form.questionCount : form.groupCount * (form.questionsPerGroup || 1)}
          </span>{' '}
          {t('super.questionsCount')}
        </div>

        {error ? <Alert tone="error">{error}</Alert> : null}
      </div>
    </Modal>
  )
}
