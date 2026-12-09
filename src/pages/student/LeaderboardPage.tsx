import { useQuery } from '@tanstack/react-query'
import { Crown, Medal, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Badge, Card, EmptyState, Select, Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { dateOnly } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { StudentShell } from '../../layouts/StudentShell'

interface Entry {
  rank: number
  attemptId: string
  userId: string
  name: string
  score: number
  examTitle: string
  submittedAt: string | null
  isMe?: boolean
}

interface LeaderboardData {
  entries: Entry[]
  me: Entry | null
  total: number
}

interface Catalog {
  packages: { id: string; examId: string; examTitle: string }[]
}

export default function LeaderboardPage() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const [examId, setExamId] = useState('')

  const catalog = useQuery({
    queryKey: ['student-catalog', slug],
    queryFn: () => api.get<Catalog>(`/api/t/${slug}/student/catalog`),
  })

  const { data, isLoading } = useQuery({
    queryKey: ['student-leaderboard', slug, examId],
    queryFn: () =>
      api.get<LeaderboardData>(`/api/t/${slug}/student/leaderboard${examId ? `?examId=${examId}` : ''}`),
  })

  if (isLoading || catalog.isLoading) return <Spinner label={t('common.loading')} />

  const exams = [...new Map((catalog.data?.packages ?? []).map((pkg) => [pkg.examId, pkg])).values()]

  return (
    <StudentShell slug={slug} title="Papan peringkat">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="w-full max-w-xs">
          <Select value={examId} onChange={(event) => setExamId(event.target.value)}>
            <option value="">Semua ujian</option>
            {exams.map((exam) => (
              <option key={exam.examId} value={exam.examId}>
                {exam.examTitle}
              </option>
            ))}
          </Select>
        </div>
        <p className="text-xs text-ink-500">{data?.total ?? 0} peserta terdaftar</p>
      </div>

      {data?.me ? (
        <Card className="mb-5 border-brand-200 bg-brand-50/60">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-600 text-white">
                <TrendingUp size={20} />
              </span>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Peringkat Anda</p>
                <p className="text-2xl font-extrabold text-ink-900">#{data.me.rank}</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs text-ink-500">Skor terbaik</p>
              <p className="text-xl font-bold text-brand-700">{data.me.score}</p>
              <p className="text-[11px] text-ink-400">{data.me.examTitle}</p>
            </div>
          </div>
        </Card>
      ) : null}

      {!data || data.entries.length === 0 ? (
        <EmptyState
          title="Belum ada peringkat"
          description="Papan peringkat akan terisi setelah peserta menyelesaikan ujian dan hasilnya dinilai."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th className="w-16">Peringkat</th>
                  <th>Peserta</th>
                  <th>Ujian</th>
                  <th>Skor</th>
                  <th>Tanggal</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry) => (
                  <tr key={entry.attemptId} className={entry.isMe ? 'bg-brand-50' : undefined}>
                    <td>
                      {entry.rank <= 3 ? (
                        <span className="inline-flex items-center gap-1 font-bold text-amber-600">
                          <Medal size={15} /> {entry.rank}
                        </span>
                      ) : (
                        <span className="font-semibold text-ink-500">#{entry.rank}</span>
                      )}
                    </td>
                    <td>
                      <span className="font-semibold">{entry.name}</span>
                      {entry.isMe ? <Badge tone="blue">Anda</Badge> : null}
                    </td>
                    <td className="text-xs text-ink-500">{entry.examTitle}</td>
                    <td className="font-bold">{entry.score}</td>
                    <td className="whitespace-nowrap text-xs text-ink-500">
                      {entry.submittedAt ? dateOnly(entry.submittedAt) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!data.me && data.total > data.entries.length ? (
            <p className="border-t border-ink-100 px-5 py-3 text-xs text-ink-500">
              Peringkat Anda belum masuk {data.entries.length} teratas.
            </p>
          ) : null}
        </Card>
      )}

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-ink-400">
        <Crown size={13} /> Peringkat memakai skor terbaik per peserta. Attempt dengan pelanggaran tidak dihitung.
      </p>
    </StudentShell>
  )
}
