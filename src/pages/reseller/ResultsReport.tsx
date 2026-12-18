import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Download, Printer } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Badge, Spinner, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { useI18n } from '../../lib/i18n'

interface ResultRow {
  id: string
  name: string
  email: string
  examId: string
  examTitle: string
  examType: string
  status: string
  startedAt: string
  submittedAt: string | null
  totalScore: number | null
  band: number | null
  level: string | null
  sections: Record<string, number | null>
  integrityScore: number
  flagged: boolean
  flagReasons: string[]
}

interface ReportResponse {
  results: ResultRow[]
  summary: {
    total: number
    graded: number
    pending: number
    flagged: number
    average: number
    highest: number
    lowest: number
  }
}

const SKILLS = [
  { key: 'listening', label: 'Listening' },
  { key: 'structure', label: 'Structure' },
  { key: 'reading', label: 'Reading' },
  { key: 'writing', label: 'Writing' },
  { key: 'speaking', label: 'Speaking' },
]

function formatDateTime(value: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
}

function formatScore(row: ResultRow) {
  if (row.examType === 'ielts_academic') {
    return row.band != null ? `Band ${(row.band / 10).toFixed(1)}` : '—'
  }
  return row.totalScore != null ? String(row.totalScore) : '—'
}

function formatSection(examType: string, score: number | null | undefined) {
  if (score == null) return '—'
  return examType === 'ielts_academic' ? (score / 10).toFixed(1) : String(score)
}

export default function ResellerResultsReport() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const examId = params.get('examId') ?? ''
  const classId = params.get('classId') ?? ''

  const tenant = useQuery({
    queryKey: ['public-tenant', slug],
    queryFn: () => api.get<{ tenant: { name: string; brand?: any } }>(`/api/public/tenants/${slug}`),
  })
  const exams = useQuery({
    queryKey: ['reseller-exams', slug],
    queryFn: () => api.get<{ exams: { id: string; title: string; examType: string }[] }>(`/api/t/${slug}/admin/exams`),
  })
  const classesQuery = useQuery({
    queryKey: ['reseller-classes', slug],
    queryFn: () => api.get<{ classes: { id: string; name: string }[] }>(`/api/t/${slug}/admin/classes`),
  })
  const reportParams = new URLSearchParams()
  if (examId) reportParams.set('examId', examId)
  if (classId) reportParams.set('classId', classId)
  const reportQuery = reportParams.toString() ? `?${reportParams.toString()}` : ''

  const report = useQuery({
    queryKey: ['reseller-results', slug, examId, classId],
    queryFn: () => api.get<ReportResponse>(`/api/t/${slug}/admin/results${reportQuery}`),
  })

  const rows = report.data?.results ?? []
  const summary = report.data?.summary
  const selectedExam = exams.data?.exams.find((exam) => exam.id === examId)
  const selectedClass = classesQuery.data?.classes.find((cls) => cls.id === classId)
  const exportQuery = reportQuery
  const avgLabel = selectedExam?.examType === 'ielts_academic' && summary ? (summary.average / 10).toFixed(1) : (summary?.average ?? 0)

  return (
    <div className="min-h-screen bg-white px-5 py-6 text-ink-900 print:p-0">
      <style>{`
        @page { size: A4 landscape; margin: 10mm; }
        @media print {
          .no-print { display: none !important; }
          body { background: #fff !important; }
          .print-table th, .print-table td { font-size: 9px !important; padding: 4px 6px !important; }
        }
      `}</style>

      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link to={`/${slug}/admin/attempt`} className="btn-ghost px-3 py-1.5 text-xs">
          <ArrowLeft size={14} /> Kembali ke daftar attempt
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter ujian"
            className="input w-auto py-1.5 text-xs"
            value={examId}
            onChange={(event) => {
              const next = new URLSearchParams(params)
              if (event.target.value) next.set('examId', event.target.value)
              else next.delete('examId')
              setParams(next)
            }}
          >
            <option value="">Semua ujian</option>
            {(exams.data?.exams ?? []).map((exam) => (
              <option key={exam.id} value={exam.id}>
                {exam.title}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter kelas"
            className="input w-auto py-1.5 text-xs"
            value={classId}
            onChange={(event) => {
              const next = new URLSearchParams(params)
              if (event.target.value) next.set('classId', event.target.value)
              else next.delete('classId')
              setParams(next)
            }}
          >
            <option value="">Semua kelas</option>
            {(classesQuery.data?.classes ?? []).map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name}
              </option>
            ))}
          </select>
          <a href={`/api/t/${slug}/admin/results/export${exportQuery}`} className="btn-ghost px-3 py-1.5 text-xs" download>
            <Download size={14} /> Ekspor CSV
          </a>
          <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => window.print()}>
            <Printer size={14} /> Cetak / Simpan PDF
          </button>
        </div>
      </div>

      <header className="mb-5 border-b border-ink-200 pb-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-brand-600">{tenant.data?.tenant.name ?? slug}</p>
            <h1 className="mt-1 text-2xl font-extrabold">Laporan Hasil Ujian</h1>
            <p className="mt-1 text-sm text-ink-500">
              {selectedExam ? selectedExam.title : 'Semua ujian'}
              {selectedClass ? ` · Kelas ${selectedClass.name}` : ''} · dicetak {formatDateTime(new Date().toISOString())}
            </p>
          </div>
          <p className="text-[11px] text-ink-400">Dokumen ini dihasilkan otomatis oleh Toeflynk.</p>
        </div>
      </header>

      {report.isLoading ? (
        <Spinner label="Memuat laporan…" />
      ) : report.error ? (
        <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">Gagal memuat laporan.</p>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              { label: 'Total attempt', value: summary?.total ?? 0 },
              { label: 'Dinilai', value: summary?.graded ?? 0 },
              { label: 'Rata-rata', value: avgLabel },
              { label: 'Tertinggi', value: summary?.highest ?? 0 },
              { label: 'Ditandai', value: summary?.flagged ?? 0 },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-ink-200 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">{item.label}</p>
                <p className="mt-1 text-xl font-extrabold">{item.value}</p>
              </div>
            ))}
          </div>

          {rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-ink-200 px-4 py-10 text-center text-sm text-ink-500">
              Belum ada hasil ujian untuk filter ini.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-ink-200">
              <table className="print-table w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-ink-200 bg-ink-50 text-[10px] uppercase tracking-wide text-ink-500">
                    <th className="px-3 py-2">No</th>
                    <th className="px-3 py-2">Peserta</th>
                    <th className="px-3 py-2">Ujian</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Skor</th>
                    {SKILLS.map((skill) => (
                      <th key={skill.key} className="px-2 py-2 text-center">
                        {skill.label}
                      </th>
                    ))}
                    <th className="px-2 py-2 text-center">Integritas</th>
                    <th className="px-3 py-2">Flag</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={row.id} className="border-b border-ink-100 last:border-0">
                      <td className="px-3 py-2 text-ink-400">{index + 1}</td>
                      <td className="px-3 py-2">
                        <p className="font-semibold">{row.name}</p>
                        <p className="text-[10px] text-ink-400">{row.email}</p>
                      </td>
                      <td className="px-3 py-2">
                        {row.examTitle}
                        <p className="text-[10px] text-ink-400">{formatDateTime(row.submittedAt ?? row.startedAt)}</p>
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={row.status} label={t(`status.${row.status}`)} />
                      </td>
                      <td className="px-3 py-2 font-bold">{formatScore(row)}</td>
                      {SKILLS.map((skill) => (
                        <td key={skill.key} className="px-2 py-2 text-center">
                          {formatSection(row.examType, row.sections[skill.key])}
                        </td>
                      ))}
                      <td className="px-2 py-2 text-center font-semibold">{row.integrityScore}</td>
                      <td className="px-3 py-2">
                        {row.flagged ? <Badge tone="red">Ya</Badge> : <span className="text-ink-400">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-[10px] text-ink-400">
            Skor section IELTS ditampilkan dalam skala band 0–9; TOEFL ITP/TOEIC dalam skala section masing-masing. Integritas di bawah 70 menandakan banyak pelanggaran.
          </p>
        </>
      )}
    </div>
  )
}
