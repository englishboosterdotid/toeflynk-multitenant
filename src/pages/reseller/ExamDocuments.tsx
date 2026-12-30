import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ClipboardList, CreditCard, FileText, Printer } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { EmptyState, Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { useI18n, useTr } from '../../lib/i18n'

interface Participant {
  attemptId: string
  name: string
  email: string
  startedAt: string
  submittedAt: string | null
  deadlineAt: string
  status: string
  flagged: boolean
}

interface DocumentsData {
  exam: {
    id: string
    title: string
    examType: string
    scheduleStart: string | null
    scheduleEnd: string | null
  }
  tenant: { name: string; slug: string; logoUrl: string | null }
  generatedAt: string
  participants: Participant[]
  stats: { total: number; inProgress: number; submitted: number; graded: number; flagged: number }
}

type DocKind = 'cards' | 'attendance' | 'minutes'

function formatDateTime(value: string | null, lang: string) {
  if (!value) return '—'
  return new Date(value).toLocaleString(lang === 'en' ? 'en-US' : 'id-ID', { dateStyle: 'medium', timeStyle: 'short' })
}

function formatDate(value: string | null, lang: string) {
  if (!value) return '—'
  return new Date(value).toLocaleDateString(lang === 'en' ? 'en-US' : 'id-ID', { dateStyle: 'long' })
}

function formatSchedule(exam: DocumentsData['exam'], lang: string) {
  if (!exam.scheduleStart && !exam.scheduleEnd) return lang === 'en' ? 'According to the schedule' : 'Sesuai jadwal'
  return `${formatDateTime(exam.scheduleStart, lang)} – ${formatDateTime(exam.scheduleEnd, lang)}`
}

function participantNumber(index: number, attemptId: string) {
  return `${String(index + 1).padStart(3, '0')}-${attemptId.slice(-5).toUpperCase()}`
}

export default function ResellerExamDocuments() {
  const { slug = '' } = useParams()
  const { t, lang } = useI18n()
  const tr = useTr()
  const [params, setParams] = useSearchParams()
  const examId = params.get('examId') ?? ''
  const doc = (params.get('doc') as DocKind | null) ?? 'cards'

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  const exams = useQuery({
    queryKey: ['reseller-exams', slug],
    queryFn: () => api.get<{ exams: { id: string; title: string; examType: string }[] }>(`/api/t/${slug}/admin/exams`),
  })

  const documents = useQuery({
    queryKey: ['reseller-exam-documents', slug, examId],
    queryFn: () => api.get<DocumentsData>(`/api/t/${slug}/admin/exams/${examId}/documents`),
    enabled: Boolean(examId),
  })

  if (exams.isLoading) return <Spinner label={t('common.loading')} />
  const data = documents.data
  const participants = data?.participants ?? []

  const tabs: { key: DocKind; label: string; icon: React.ReactNode }[] = [
    { key: 'cards', label: tr('Kartu ujian', 'Exam cards'), icon: <CreditCard size={14} /> },
    { key: 'attendance', label: tr('Daftar hadir', 'Attendance list'), icon: <ClipboardList size={14} /> },
    { key: 'minutes', label: tr('Berita acara', 'Exam minutes'), icon: <FileText size={14} /> },
  ]

  const docTitle =
    doc === 'cards'
      ? tr('Kartu Ujian Peserta', 'Participant Exam Cards')
      : doc === 'attendance'
        ? tr('Daftar Hadir Peserta', 'Participant Attendance List')
        : tr('Berita Acara Pelaksanaan Ujian', 'Exam Minutes')

  return (
    <div className="min-h-screen bg-white px-5 py-6 text-ink-900 print:p-0">
      <style>{`
        @page { size: A4 portrait; margin: 12mm; }
        @media print {
          .no-print { display: none !important; }
          body { background: #fff !important; }
          .doc-card { break-inside: avoid; }
          .doc-table th, .doc-table td { font-size: 9px !important; padding: 4px 6px !important; }
        }
      `}</style>

      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link to={`/${slug}/admin/laporan${examId ? `?examId=${examId}` : ''}`} className="btn-ghost px-3 py-1.5 text-xs">
          <ArrowLeft size={14} /> {tr('Kembali ke laporan', 'Back to report')}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={tr('Pilih ujian', 'Select exam')}
            className="input w-auto py-1.5 text-xs"
            value={examId}
            onChange={(event) => setParam('examId', event.target.value)}
          >
            <option value="">{tr('Pilih ujian…', 'Select exam…')}</option>
            {(exams.data?.exams ?? []).map((exam) => (
              <option key={exam.id} value={exam.id}>
                {exam.title}
              </option>
            ))}
          </select>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setParam('doc', tab.key)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                doc === tab.key ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200'
              }`}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
          <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => window.print()}>
            <Printer size={14} /> {tr('Cetak / Simpan PDF', 'Print / Save PDF')}
          </button>
        </div>
      </div>

      {!examId ? (
        <EmptyState
          title={tr('Pilih ujian terlebih dahulu', 'Select an exam first')}
          description={tr(
            'Dokumen kartu ujian, daftar hadir, dan berita acara dibuat per ujian.',
            'Exam cards, attendance lists, and minutes are generated per exam.',
          )}
        />
      ) : documents.isLoading ? (
        <Spinner label={t('common.loading')} />
      ) : !data ? (
        <EmptyState title={tr('Dokumen tidak tersedia', 'Documents not available')} />
      ) : (
        <div className="mx-auto max-w-4xl">
          <header className="mb-5 border-b border-ink-200 pb-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-brand-600">{data.tenant.name}</p>
                <h1 className="mt-1 text-xl font-extrabold">{docTitle}</h1>
                <p className="mt-1 text-xs text-ink-500">
                  {data.exam.title} · {tr('dicetak', 'printed')} {formatDateTime(data.generatedAt, lang)}
                </p>
              </div>
              <p className="text-[10px] text-ink-400">
                {tr('Dihasilkan otomatis oleh Toeflynk.', 'Generated automatically by Toeflynk.')}
              </p>
            </div>
          </header>

          {participants.length === 0 ? (
            <p className="text-sm text-ink-500">
              {tr('Belum ada peserta dengan attempt pada ujian ini.', 'No participants with an attempt for this exam yet.')}
            </p>
          ) : doc === 'cards' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {participants.map((row, index) => (
                <div key={row.attemptId} className="doc-card rounded-lg border border-ink-300 p-3 text-xs">
                  <div className="flex items-center justify-between border-b border-ink-200 pb-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-brand-700">{data.tenant.name}</span>
                    <span className="text-[10px] font-bold uppercase tracking-wide">{tr('Kartu Ujian', 'Exam Card')}</span>
                  </div>
                  <p className="mt-2 text-sm font-extrabold leading-snug">{data.exam.title}</p>
                  <dl className="mt-2 grid grid-cols-[86px_1fr] gap-y-1">
                    <dt className="text-ink-500">{tr('No. Peserta', 'Participant No.')}</dt>
                    <dd className="font-mono font-bold">{participantNumber(index, row.attemptId)}</dd>
                    <dt className="text-ink-500">{tr('Nama', 'Name')}</dt>
                    <dd className="font-semibold">{row.name}</dd>
                    <dt className="text-ink-500">Email</dt>
                    <dd className="break-all">{row.email}</dd>
                    <dt className="text-ink-500">{tr('Jadwal', 'Schedule')}</dt>
                    <dd>{formatSchedule(data.exam, lang)}</dd>
                  </dl>
                  <p className="mt-2 border-t border-dashed border-ink-200 pt-1.5 text-[10px] text-ink-400">
                    {tr(
                      'Tunjukkan kartu ini kepada pengawas sebelum ujian dimulai.',
                      'Show this card to the proctor before the exam starts.',
                    )}
                  </p>
                </div>
              ))}
            </div>
          ) : doc === 'attendance' ? (
            <table className="doc-table w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-ink-300">
                  <th className="py-1.5 pr-2">No</th>
                  <th className="py-1.5 pr-2">{tr('No. Peserta', 'Participant No.')}</th>
                  <th className="py-1.5 pr-2">{tr('Nama', 'Name')}</th>
                  <th className="py-1.5 pr-2">Email</th>
                  <th className="py-1.5 pr-2">{tr('Mulai', 'Started')}</th>
                  <th className="py-1.5 pr-2">{tr('Selesai', 'Finished')}</th>
                  <th className="py-1.5 pr-2">{tr('Status', 'Status')}</th>
                  <th className="py-1.5">{tr('Tanda tangan', 'Signature')}</th>
                </tr>
              </thead>
              <tbody>
                {participants.map((row, index) => (
                  <tr key={row.attemptId} className="border-b border-ink-100">
                    <td className="py-1.5 pr-2 font-semibold">{index + 1}</td>
                    <td className="py-1.5 pr-2 font-mono">{participantNumber(index, row.attemptId)}</td>
                    <td className="py-1.5 pr-2 font-semibold">{row.name}</td>
                    <td className="py-1.5 pr-2">{row.email}</td>
                    <td className="whitespace-nowrap py-1.5 pr-2">{formatDateTime(row.startedAt, lang)}</td>
                    <td className="whitespace-nowrap py-1.5 pr-2">{formatDateTime(row.submittedAt, lang)}</td>
                    <td className="py-1.5 pr-2">
                      {row.status === 'in_progress'
                        ? tr('Berlangsung', 'In progress')
                        : row.status === 'graded'
                          ? tr('Dinilai', 'Graded')
                          : tr('Selesai', 'Submitted')}
                      {row.flagged ? ' · flag' : ''}
                    </td>
                    <td className="w-28 py-1.5">
                      <div className="h-6 border-b border-ink-300" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="mx-auto max-w-3xl text-sm leading-relaxed">
              <h2 className="text-center text-base font-extrabold uppercase tracking-wide underline">
                {tr('Berita Acara Pelaksanaan Ujian', 'Exam Minutes')}
              </h2>
              <p className="mt-4">
                {tr('Pada hari ini', 'On this day')}, {formatDate(data.exam.scheduleStart ?? data.generatedAt, lang)},{' '}
                {tr('telah dilaksanakan ujian dengan rincian sebagai berikut:', 'an exam was held with the following details:')}
              </p>
              <table className="mt-3 w-full text-sm">
                <tbody>
                  {[
                    [tr('Nama Lembaga', 'Institution'), data.tenant.name],
                    [tr('Nama Ujian', 'Exam'), data.exam.title],
                    [tr('Jenis Ujian', 'Exam type'), data.exam.examType.toUpperCase()],
                    [tr('Jadwal', 'Schedule'), formatSchedule(data.exam, lang)],
                    [tr('Jumlah Peserta', 'Participants'), String(data.stats.total)],
                    [tr('Selesai / Dinilai', 'Submitted / Graded'), `${data.stats.submitted} / ${data.stats.graded}`],
                    [tr('Masih berlangsung', 'Still in progress'), String(data.stats.inProgress)],
                    [tr('Ditandai (flagged)', 'Flagged'), String(data.stats.flagged)],
                  ].map(([label, value]) => (
                    <tr key={label} className="border-b border-ink-100">
                      <td className="w-56 py-1.5 text-ink-500">{label}</td>
                      <td className="py-1.5 font-semibold">: {value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-4">{tr('Catatan pengawas:', 'Proctor notes:')}</p>
              <div className="mt-3 space-y-6">
                {[0, 1, 2].map((line) => (
                  <div key={line} className="h-5 border-b border-dotted border-ink-300" />
                ))}
              </div>
              <div className="mt-10 grid grid-cols-2 gap-10 text-center text-xs">
                {[tr('Pengawas Ujian', 'Exam Proctor'), tr('Kepala Lembaga', 'Institution Head')].map((role) => (
                  <div key={role}>
                    <p className="font-semibold">{role}</p>
                    <div className="mx-auto mt-16 w-48 border-b border-ink-400" />
                    <p className="mt-1 text-ink-500">{tr('Nama & tanda tangan', 'Name & signature')}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
