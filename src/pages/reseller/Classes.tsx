import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2, Plus, School, Trash2, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Field, Input, Modal, Spinner, Textarea } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { ResellerLayout } from './ResellerLayout'

interface ClassRow {
  id: string
  name: string
  description: string | null
  createdAt: string
  memberCount: number
  examCount: number
}

interface ClassDetail {
  class: { id: string; name: string; description: string | null; createdAt: string }
  members: { userId: string; name: string; email: string; joinedAt: string }[]
  examIds: string[]
}

interface StudentOption {
  id: string
  name: string
  email: string
}

interface ExamOption {
  id: string
  title: string
  examType: string
}

export default function ResellerClasses() {
  const { slug = '' } = useParams()
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState({ name: '', description: '' })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [addStudentId, setAddStudentId] = useState('')

  const list = useQuery({
    queryKey: ['reseller-classes', slug],
    queryFn: () => api.get<{ classes: ClassRow[] }>(`/api/t/${slug}/admin/classes`),
  })
  const classes = list.data?.classes ?? []

  useEffect(() => {
    if (!selectedId && classes.length) setSelectedId(classes[0].id)
  }, [classes, selectedId])

  const detail = useQuery({
    queryKey: ['reseller-class', slug, selectedId],
    queryFn: () => api.get<ClassDetail>(`/api/t/${slug}/admin/classes/${selectedId}`),
    enabled: Boolean(selectedId),
  })

  const students = useQuery({
    queryKey: ['reseller-students-all', slug],
    queryFn: () => api.get<{ students: StudentOption[] }>(`/api/t/${slug}/admin/students?limit=200`),
  })

  const exams = useQuery({
    queryKey: ['reseller-exams', slug],
    queryFn: () => api.get<{ exams: ExamOption[] }>(`/api/t/${slug}/admin/exams`),
  })

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['reseller-classes', slug] })
    void queryClient.invalidateQueries({ queryKey: ['reseller-class', slug, selectedId] })
  }

  const create = useMutation({
    mutationFn: () => api.post<{ class: ClassRow }>(`/api/t/${slug}/admin/classes`, { name: form.name.trim(), description: form.description.trim() || undefined }),
    onSuccess: (data) => {
      setCreateOpen(false)
      setForm({ name: '', description: '' })
      setError('')
      setNotice(`Kelas ${data.class.name} dibuat.`)
      void queryClient.invalidateQueries({ queryKey: ['reseller-classes', slug] })
      if (data.class?.id) setSelectedId(data.class.id)
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal membuat kelas'),
  })

  const removeClass = useMutation({
    mutationFn: () => api.del(`/api/t/${slug}/admin/classes/${selectedId}`),
    onSuccess: () => {
      setSelectedId(null)
      setNotice('Kelas dihapus.')
      void queryClient.invalidateQueries({ queryKey: ['reseller-classes', slug] })
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal menghapus kelas'),
  })

  const addMember = useMutation({
    mutationFn: (userId: string) => api.post(`/api/t/${slug}/admin/classes/${selectedId}/members`, { userIds: [userId] }),
    onSuccess: () => {
      setAddStudentId('')
      invalidate()
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal menambah anggota'),
  })

  const removeMember = useMutation({
    mutationFn: (userId: string) => api.del(`/api/t/${slug}/admin/classes/${selectedId}/members/${userId}`),
    onSuccess: invalidate,
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal mengeluarkan anggota'),
  })

  const assignExam = useMutation({
    mutationFn: ({ examId, assign }: { examId: string; assign: boolean }) =>
      assign
        ? api.post(`/api/t/${slug}/admin/classes/${selectedId}/exams`, { examId })
        : api.del(`/api/t/${slug}/admin/classes/${selectedId}/exams/${examId}`),
    onSuccess: invalidate,
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal mengubah ujian kelas'),
  })

  const selected = classes.find((row) => row.id === selectedId) ?? null
  const detailData = detail.data
  const memberIds = new Set((detailData?.members ?? []).map((m) => m.userId))
  const availableStudents = (students.data?.students ?? []).filter((s) => !memberIds.has(s.id))
  const examIds = new Set(detailData?.examIds ?? [])

  return (
    <ResellerLayout slug={slug} title="Kelas" subtitle="Kelompokkan peserta, atur ujian per kelas, dan filter laporan.">
      {notice ? (
        <div className="mb-4">
          <Alert tone="success">{notice}</Alert>
        </div>
      ) : null}
      {error ? (
        <div className="mb-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">Daftar kelas</h2>
            <Button className="px-3 py-1.5 text-xs" onClick={() => { setError(''); setCreateOpen(true) }}>
              <Plus size={14} /> Buat kelas
            </Button>
          </div>
          {list.isLoading ? (
            <Spinner />
          ) : classes.length === 0 ? (
            <EmptyState
              title="Belum ada kelas"
              description="Buat kelas untuk mengelompokkan peserta, misalnya per angkatan atau program."
              action={<Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Buat kelas</Button>}
            />
          ) : (
            <div className="space-y-2">
              {classes.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => setSelectedId(row.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    row.id === selectedId ? 'border-brand-500 bg-brand-50/60' : 'border-ink-200 bg-white hover:border-ink-300'
                  }`}
                >
                  <p className="flex items-center gap-2 text-sm font-bold">
                    <School size={15} className="text-brand-600" /> {row.name}
                  </p>
                  {row.description ? <p className="mt-1 line-clamp-2 text-xs text-ink-500">{row.description}</p> : null}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge tone="blue">{row.memberCount} peserta</Badge>
                    <Badge tone={row.examCount ? 'green' : 'slate'}>{row.examCount} ujian</Badge>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section>
          {!selected ? (
            <div className="card p-10 text-center text-sm text-ink-400">Pilih kelas di sebelah kiri untuk mengelola anggota dan ujiannya.</div>
          ) : detail.isLoading || !detailData ? (
            <Spinner label="Memuat kelas…" />
          ) : (
            <div className="space-y-5">
              <div className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-extrabold">{detailData.class.name}</h2>
                    {detailData.class.description ? <p className="mt-1 text-sm text-ink-500">{detailData.class.description}</p> : null}
                    <p className="mt-1 text-[11px] text-ink-400">Dibuat {dateTime(detailData.class.createdAt)}</p>
                  </div>
                  <Button
                    variant="ghost"
                    className="px-2.5 py-1.5 text-xs text-rose-600"
                    disabled={removeClass.isPending}
                    onClick={() => removeClass.mutate()}
                  >
                    <Trash2 size={13} /> Hapus kelas
                  </Button>
                </div>
              </div>

              <div className="card p-5">
                <h3 className="text-sm font-bold">Anggota kelas ({detailData.members.length})</h3>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Pilih peserta"
                    className="input w-auto min-w-56 py-1.5 text-xs"
                    value={addStudentId}
                    onChange={(e) => setAddStudentId(e.target.value)}
                  >
                    <option value="">— Pilih peserta —</option>
                    {availableStudents.map((student) => (
                      <option key={student.id} value={student.id}>
                        {student.name} · {student.email}
                      </option>
                    ))}
                  </select>
                  <Button
                    className="px-3 py-1.5 text-xs"
                    disabled={!addStudentId || addMember.isPending}
                    onClick={() => addMember.mutate(addStudentId)}
                  >
                    {addMember.isPending ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
                    Tambah ke kelas
                  </Button>
                </div>
                {detailData.members.length === 0 ? (
                  <p className="mt-3 text-xs text-ink-400">Belum ada anggota di kelas ini.</p>
                ) : (
                  <div className="table-wrap mt-3">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Nama</th>
                          <th>Email</th>
                          <th>Bergabung</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {detailData.members.map((member) => (
                          <tr key={member.userId}>
                            <td className="text-xs font-semibold">{member.name}</td>
                            <td className="text-xs text-ink-500">{member.email}</td>
                            <td className="text-xs text-ink-400">{dateTime(member.joinedAt)}</td>
                            <td className="text-right">
                              <button
                                type="button"
                                className="text-[11px] font-semibold text-rose-600 hover:underline disabled:opacity-40"
                                disabled={removeMember.isPending}
                                onClick={() => removeMember.mutate(member.userId)}
                              >
                                Keluarkan
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="card p-5">
                <h3 className="text-sm font-bold">Ujian untuk kelas ini</h3>
                <p className="mt-1 text-xs text-ink-500">
                  Bila sebuah ujian ditugaskan ke satu atau lebih kelas, hanya peserta di kelas tersebut yang dapat memulai ujian itu.
                  Ujian tanpa kelas bisa dikerjakan semua peserta yang punya paket.
                </p>
                {(exams.data?.exams ?? []).length === 0 ? (
                  <p className="mt-3 text-xs text-ink-400">Belum ada ujian di tenant ini.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {(exams.data?.exams ?? []).map((exam) => {
                      const assigned = examIds.has(exam.id)
                      return (
                        <li key={exam.id} className="flex items-center justify-between gap-3 rounded-xl border border-ink-100 px-3 py-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold">{exam.title}</p>
                            <p className="text-[10px] text-ink-400">{exam.examType.replace(/_/g, ' ')}</p>
                          </div>
                          <label className="flex shrink-0 items-center gap-2 text-[11px] font-semibold text-ink-600">
                            <input
                              type="checkbox"
                              checked={assigned}
                              disabled={assignExam.isPending}
                              onChange={(e) => assignExam.mutate({ examId: exam.id, assign: e.target.checked })}
                            />
                            {assigned ? <span className="flex items-center gap-1 text-emerald-700"><Check size={12} /> Ditugaskan</span> : 'Tugaskan'}
                          </label>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Buat kelas"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>Batal</Button>
            <Button disabled={create.isPending || form.name.trim().length < 2} onClick={() => create.mutate()}>
              {create.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field label="Nama kelas">
            <Input value={form.name} onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))} placeholder="TOEFL Intensif — Angkatan Januari" maxLength={80} />
          </Field>
          <Field label="Deskripsi" hint="Opsional.">
            <Textarea value={form.description} onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))} maxLength={300} />
          </Field>
        </div>
      </Modal>
    </ResellerLayout>
  )
}
