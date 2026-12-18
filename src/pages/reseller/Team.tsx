import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2, Trash2, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Spinner } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateTime } from '../../lib/format'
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
          ? `Staf ${result.member.name} ditambahkan. Tautan pembuatan kata sandi dikirim ke emailnya.`
          : `Akun yang sudah ada ditambahkan sebagai staf tenant.`,
      )
      setName('')
      setEmail('')
      setError('')
      void queryClient.invalidateQueries({ queryKey: ['reseller-staff', slug] })
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal menambah staf'),
  })

  const remove = useMutation({
    mutationFn: (userId: string) => api.del(`/api/t/${slug}/admin/staff/${userId}`),
    onSuccess: () => {
      setNotice('Akses staf dihapus.')
      void queryClient.invalidateQueries({ queryKey: ['reseller-staff', slug] })
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal menghapus staf'),
  })

  const rows = list.data?.staff ?? []

  return (
    <ResellerLayout slug={slug} title="Tim & staf" subtitle="Kelola siapa saja yang dapat mengakses dasbor tenant ini.">
      <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
        <section className="card h-fit p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <UserPlus size={16} className="text-brand-600" /> Tambah staf
          </h2>
          <p className="mt-1 text-xs text-ink-500">
            Staf bisa mengelola peserta, ujian, pesanan, dan dukungan. Hanya pemilik tenant yang dapat menambah atau menghapus staf.
          </p>
          <div className="mt-4 space-y-3">
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Field label="Nama lengkap">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rina Admin" maxLength={80} />
            </Field>
            <Field label="Email" hint="Jika email belum terdaftar, akun baru dibuat dan undangan dikirim.">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="rina@lembaga.id" />
            </Field>
            <Button
              className="w-full"
              disabled={add.isPending || name.trim().length < 2 || !email.trim()}
              onClick={() => add.mutate()}
            >
              {add.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              Tambah staf
            </Button>
            {notice ? <Alert tone="success">{notice}</Alert> : null}
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">Anggota tim</h2>
          {list.isLoading ? (
            <Spinner />
          ) : list.error ? (
            <Alert tone="error">{list.error instanceof ApiError ? list.error.message : 'Gagal memuat daftar staf'}</Alert>
          ) : rows.length === 0 ? (
            <EmptyState title="Belum ada staf" description="Tambahkan staf untuk membantu mengelola tenant." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Nama</th>
                    <th>Peran</th>
                    <th>Bergabung</th>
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
                        <Badge tone={row.role === 'owner' ? 'purple' : 'blue'}>{row.role === 'owner' ? 'Pemilik' : 'Staf'}</Badge>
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
                            <Trash2 size={13} /> Hapus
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
