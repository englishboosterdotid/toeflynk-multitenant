import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Layers, Plus, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Badge, Button, Field, Input, Modal, Select, Spinner, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

interface TemplateRow {
  id: string
  examType: string
  name: string
  version: number
  status: string
  sectionCount: number
  partCount: number
  publishedAt: string | null
}

const examLabel: Record<string, string> = {
  toefl_itp: 'TOEFL ITP',
  toeic_lr: 'TOEIC L&R',
  ielts_academic: 'IELTS Academic',
  marlins: 'Marlins (Seafarers)',
}

export default function SuperTemplates() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ examType: 'toefl_itp', name: '' })
  const [error, setError] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['super-templates'],
    queryFn: () => api.get<{ templates: TemplateRow[] }>('/api/admin/templates'),
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['super-templates'] })

  const create = useMutation({
    mutationFn: () => api.post('/api/admin/templates', form),
    onSuccess: () => {
      setCreating(false)
      setForm({ examType: 'toefl_itp', name: '' })
      setError('')
      void refresh()
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('super.createTemplateError')),
  })

  const clone = useMutation({
    mutationFn: (id: string) => api.post(`/api/admin/templates/${id}/clone`, {}),
    onSuccess: () => void refresh(),
    onError: (err) => setError(err instanceof Error ? err.message : t('super.cloneError')),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  const templates = data?.templates ?? []

  const grouped = ['toefl_itp', 'toeic_lr', 'ielts_academic', 'marlins'].map((examType) => ({
    examType,
    rows: templates.filter((template) => template.examType === examType),
  }))

  return (
    <SuperLayout title={t('nav.templates')} subtitle={t('super.templatesSubtitle')}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-xs font-semibold text-ink-500">
          {t('super.templatesCount', { count: templates.length, active: templates.filter((row) => row.status === 'active').length })}
        </p>
        <Button onClick={() => setCreating(true)}>
          <Plus size={15} /> {t('super.newTemplate')}
        </Button>
      </div>

      {error && !creating ? <Alert tone="error">{error}</Alert> : null}

      <div className="mt-4 space-y-6">
        {grouped.map((group) => (
          <div key={group.examType}>
            <div className="mb-2 flex items-center gap-2">
              <h2 className="text-sm font-bold text-ink-800">{examLabel[group.examType]}</h2>
              <span className="text-xs text-ink-400">{t('super.versions', { n: group.rows.length })}</span>
            </div>

            {group.rows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-ink-200 px-4 py-6 text-center text-xs text-ink-400">
                {t('super.noTemplates')}
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {group.rows.map((template) => (
                  <div key={template.id} className="card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-ink-900">{template.name}</p>
                        <p className="mt-0.5 text-[11px] text-ink-400">
                          {t('super.templateMeta', { v: template.version, sections: template.sectionCount, parts: template.partCount })}
                        </p>
                      </div>
                      <StatusBadge status={template.status} label={t(`status.${template.status}`)} />
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {template.status === 'active' ? <Badge tone="green">{t('super.live')}</Badge> : null}
                      {template.publishedAt ? <Badge tone="slate">{t('super.published')}</Badge> : null}
                    </div>

                    <div className="mt-3 flex items-center gap-2">
                      <Link to={`/admin/template/${template.id}`} className="btn-primary flex-1 justify-center px-2.5 py-1.5 text-xs">
                        <Settings2 size={13} /> {t('super.templateEditor')}
                      </Link>
                      <Button
                        variant="ghost"
                        className="px-2.5 py-1.5 text-xs"
                        onClick={() => clone.mutate(template.id)}
                        disabled={clone.isPending}
                        title={t('super.clone')}
                      >
                        <Copy size={13} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title={t('super.newTemplateTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => create.mutate()} disabled={form.name.trim().length < 2 || create.isPending}>
              {t('common.create')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label={t('reseller.exam')}>
            <Select value={form.examType} onChange={(e) => setForm((prev) => ({ ...prev, examType: e.target.value }))}>
              <option value="toefl_itp">TOEFL ITP</option>
              <option value="toeic_lr">TOEIC L&amp;R</option>
              <option value="ielts_academic">IELTS Academic</option>
              <option value="marlins">Marlins (Seafarers)</option>
            </Select>
          </Field>
          <Field label={t('common.name')} hint={t('super.templateNameHint')}>
            <Input value={form.name} onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))} />
          </Field>
          <div className="flex items-start gap-2 rounded-xl bg-ink-50 px-3 py-2.5 text-xs text-ink-500">
            <Layers size={14} className="mt-0.5 shrink-0" />
            <span>{t('super.newTemplateNote')}</span>
          </div>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>
    </SuperLayout>
  )
}
