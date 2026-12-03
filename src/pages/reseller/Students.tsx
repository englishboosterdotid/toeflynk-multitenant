import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { EmptyState, Spinner, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime, initials } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface Student {
  id: string
  name: string
  email: string
  phone: string | null
  status: string
  joinedAt: string
  attempts: number
  lastAttemptAt: string | null
}

export default function ResellerStudents() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const { data, isLoading } = useQuery({
    queryKey: ['reseller-students', slug],
    queryFn: () => api.get<{ students: Student[] }>(`/api/t/${slug}/admin/students`),
  })

  if (isLoading) return <Spinner label={t('common.loading')} />
  const students = data?.students ?? []

  return (
    <ResellerLayout slug={slug} title={`${t('nav.students')} · ${slug}`} subtitle={`${students.length} siswa`}>
      {students.length === 0 ? (
        <EmptyState title={t('reseller.noStudents')} description="Siswa akan muncul setelah mendaftar melalui halaman publik Anda." />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('common.name')}</th>
                <th>{t('common.email')}</th>
                <th>{t('common.phone')}</th>
                <th>{t('reseller.attempts')}</th>
                <th>{t('common.status')}</th>
                <th>Terakhir</th>
              </tr>
            </thead>
            <tbody>
              {students.map((student) => (
                <tr key={student.id}>
                  <td>
                    <div className="flex items-center gap-2.5">
                      <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink-100 text-[11px] font-bold text-ink-600">
                        {initials(student.name)}
                      </span>
                      <span className="font-semibold">{student.name}</span>
                    </div>
                  </td>
                  <td className="text-xs text-ink-500">{student.email}</td>
                  <td className="text-xs text-ink-500">{student.phone ?? '—'}</td>
                  <td className="font-semibold">{student.attempts}</td>
                  <td><StatusBadge status={student.status} label={student.status === 'active' ? t('common.active') : student.status} /></td>
                  <td className="text-xs text-ink-500">{student.lastAttemptAt ? dateTime(student.lastAttemptAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ResellerLayout>
  )
}
