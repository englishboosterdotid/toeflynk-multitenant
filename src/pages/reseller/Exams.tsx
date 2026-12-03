import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Button, EmptyState, Field, Input, Modal, Select, Spinner, StatusBadge } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout, examLabel } from './ResellerLayout'

interface Offering {
  id: string
  title: string
  description: string | null
  examType: string
  templateName: string
  templateVersion: number
  isActive: boolean
  createdAt: string
}

interface Template {
  id: string
  examType: string
  name: string
  version: number
  status: string
}

export default function ResellerExams() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ templateVersionId: '', title: '', description: '' })

  const exams = useQuery({ queryKey: ['reseller-exams', slug], queryFn: () => api.get<{ exams: Offering[] }>(`/api/t/${slug}/admin/exams`) })
  const templates = useQuery({ queryKey: ['reseller-templates'], queryFn: () => api.get<{ templates: Template[] }>(`/api/t/${slug}/admin/templates`) })

  const create = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/admin/exams`, form),
    onSuccess: () => {
      setOpen(false)
      setForm({ templateVersionId: '', title: '', description: '' })
      queryClient.invalidateQueries({ queryKey: ['reseller-exams', slug] })
    },
  })

  const toggle = useMutation({
    mutationFn: (exam: Offering) => api.patch(`/api/t/${slug}/admin/exams/${exam.id}`, { isActive: !exam.isActive }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reseller-exams', slug] }),
  })

  const list = exams.data?.exams ?? []

  return (
    <ResellerLayout slug={slug} title={`${t('nav.exams')} · ${slug}`} subtitle={t('reseller.offering')}>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-ink-500">Struktur ujian dikelola admin platform. Anda hanya memilih template resmi.</p>
        <Button onClick={() => setOpen(true)}><Plus size={16} /> {t('reseller.addOffering')}</Button>
      </div>

      {list.length === 0 ? (
        <EmptyState title={t('common.empty')} description="Aktifkan program ujian untuk mulai menjual paket." action={<Button onClick={() => setOpen(true)}>{t('reseller.addOffering')}</Button>} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('reseller.title')}</th>
                <th>{t('reseller.template')}</th>
                <th>{t('common.status')}</th>
                <th>{t('common.date')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((exam) => (
                <tr key={exam.id}>
                  <td>
                    <p className="font-semibold">{exam.title}</p>
                    <p className="text-xs text-ink-400">{examLabel(exam.examType)}</p>
                  </td>
                  <td className="text-sm">
                    {exam.templateName}
                    <span className="ml-1 text-xs text-ink-400">v{exam.templateVersion}</span>
                  </td>
                  <td><StatusBadge status={exam.isActive ? 'active' : 'inactive'} label={exam.isActive ? t('common.active') : t('common.inactive')} /></td>
                  <td className="text-xs text-ink-500">{dateTime(exam.createdAt)}</td>
                  <td className="text-right">
                    <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => toggle.mutate(exam)}>
                      {exam.isActive ? t('common.inactive') : t('common.activate')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('reseller.addOffering')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button disabled={!form.templateVersionId || !form.title || create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? t('common.loading') : t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('reseller.chooseTemplate')}>
            <Select value={form.templateVersionId} onChange={(e) => setForm({ ...form, templateVersionId: e.target.value })}>
              <option value="">—</option>
              {(templates.data?.templates ?? []).map((template) => (
                <option key={template.id} value={template.id}>
                  {examLabel(template.examType)} · {template.name} (v{template.version})
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('reseller.title')}>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="TOEFL ITP Simulation Test" />
          </Field>
          <Field label="Deskripsi">
            <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          {create.error ? <Alert tone="error">{create.error instanceof ApiError ? create.error.message : 'Gagal menyimpan'}</Alert> : null}
        </div>
      </Modal>
    </ResellerLayout>
  )
}
