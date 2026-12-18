import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2, Trash2, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Spinner } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface StaffRow {
  userId: string
  name: string
  email: string
  role: 'owner' | 'staff'
  joinedAt: string
}

export default function ResellerTeam() {
  const { slug = '' } = useParams()
  const { lang } = useI18n()
  const tr = (id: string, en: string) => (lang === 'en' ? en : id)
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const list = useQuery({
    queryKey: ['reseller-staff', slug],
    queryFn: () => api.get<{ staff: StaffRow[] }>(`/api/t/${slug}/admin/staff`),
    retry: false,
  })

  const add = useMutation({
    mutationFn: () =>
      api.post<{ created: boolean; member: { name: string } }>(`/api/t/${slug}/admin/staff`, {
        name: name.trim(),
        email: email.trim(),
      }),
    onSuccess: (result) => {
      setNotice(
        result.created
          ? tr(
              `Staf ${result.member.name} ditambahkan. Tautan pembuatan kata sandi dikirim ke emailnya.`,
              `Staff ${result.member.name} added. A password setup link has been emailed.`,
            )
          : tr('Akun yang sudah ada ditambahkan sebagai staf tenant.', 'Existing account added as tenant staff.'),
      )
      setName('')
      setEmail('')
      setError('')
      void queryClient.invalidateQueries({ queryKey: ['reseller-staff', slug] })
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : tr('Gagal menambah staf', 'Failed to add staff')),
  })

  const remove = useMutation({
    mutationFn: (userId: string) => api.del(`/api/t/${slug}/admin/staff/${userId}`),
    onSuccess: () => {
      setNotice(tr('Akses staf dihapus.', 'Staff access removed.'))
      void queryClient.invalidateQueries({ queryKey: ['reseller-staff', slug] })
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : tr('Gagal menghapus staf', 'Failed to remove staff')),
  })

  const rows = list.data?.staff ?? []

  return (
    <ResellerLayout
      slug={slug}
      title={tr('Tim & staf', 'Team & staff')}
      subtitle={tr('Kelola siapa saja yang dapat mengakses dasbor tenant ini.', 'Manage who can access this tenant dashboard.')}
    >
      <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
        <section className="card h-fit p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <UserPlus size={16} className="text-brand-600" /> {tr('Tambah staf', 'Add staff')}
          </h2>
          <p className="mt-1 text-xs text-ink-500">
            {tr(
              'Staf bisa mengelola peserta, ujian, pesanan, dan dukungan. Hanya pemilik tenant yang dapat menambah atau menghapus staf.',
              'Staff can manage students, exams, orders, and support. Only the tenant owner can add or remove staff.',
            )}
          </p>
          <div className="mt-4 space-y-3">
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Field label={tr('Nama lengkap', 'Full name')}>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rina Admin" maxLength={80} />
            </Field>
            <Field
              label="Email"
              hint={tr('Jika email belum terdaftar, akun baru dibuat dan undangan dikirim.', 'If the email is not registered, a new account is created and invited.')}
            >
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="rina@lembaga.id" />
            </Field>
            <Button
              className="w-full"
              disabled={add.isPending || name.trim().length < 2 || !email.trim()}
              onClick={() => add.mutate()}
            >
              {add.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              {tr('Tambah staf', 'Add staff')}
            </Button>
            {notice ? <Alert tone="success">{notice}</Alert> : null}
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">{tr('Anggota tim', 'Team members')}</h2>
          {list.isLoading ? (
            <Spinner />
          ) : list.error ? (
            <Alert tone="error">{list.error instanceof ApiError ? list.error.message : tr('Gagal memuat daftar staf', 'Failed to load staff')}</Alert>
          ) : rows.length === 0 ? (
            <EmptyState title={tr('Belum ada staf', 'No staff yet')} description={tr('Tambahkan staf untuk membantu mengelola tenant.', 'Add staff to help manage the tenant.')} />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{tr('Nama', 'Name')}</th>
                    <th>{tr('Peran', 'Role')}</th>
                    <th>{tr('Bergabung', 'Joined')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.userId}>
                      <td>
                        <p className="font-semibold">{row.name}</p>
                        <p className="text-[11px] text-ink-400">{row.email}</p>
                      </td>
                      <td>
                        <Badge tone={row.role === 'owner' ? 'purple' : 'blue'}>{row.role === 'owner' ? tr('Pemilik', 'Owner') : tr('Staf', 'Staff')}</Badge>
                      </td>
                      <td className="text-xs text-ink-500">{dateTime(row.joinedAt)}</td>
                      <td className="text-right">
                        {row.role === 'staff' ? (
                          <Button
                            variant="ghost"
                            className="px-2 py-1 text-[11px] text-rose-600"
                            disabled={remove.isPending}
                            onClick={() => remove.mutate(row.userId)}
                          >
                            <Trash2 size={13} /> {tr('Hapus', 'Remove')}
                          </Button>
                        ) : (
                          <span className="text-[11px] text-ink-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </ResellerLayout>
  )
}
