import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, Clock3, Radio, ShieldAlert } from 'lucide-react'
import { Badge, EmptyState, Stat } from '../../components/ui'
import { api } from '../../lib/api'
import { SuperLayout } from './SuperLayout'

interface ActiveAttempt {
  id: string
  status: string
  startedAt: string
  deadlineAt: string
  lastSeenAt: string
  flagged: boolean
  flagReasons: string[]
  integrityScore: number
  tenantName: string | null
  tenantSlug: string | null
  userName: string | null
  userEmail: string | null
  examTitle: string | null
}

interface FeedItem {
  id: string
  attemptId: string
  kind: 'event' | 'violation'
  type: string
  severity: string | null
  payloadJson: Record<string, any> | null
  at: string
  tenantName: string | null
  userName: string | null
  examTitle: string | null
}

interface Snapshot {
  at: string
  active: ActiveAttempt[]
  feed: FeedItem[]
  stats: { active: number; flagged: number; stale: number; violations24h: number }
}

const VIOLATION_LABEL: Record<string, string> = {
  fullscreen_exit: 'Keluar layar penuh',
  tab_blur: 'Berpindah tab',
  copy_attempt: 'Menyalin teks',
  paste_attempt: 'Menempel teks',
  context_menu: 'Klik kanan',
  devtools_shortcut: 'Pintasan devtools',
  print_shortcut: 'Pintasan cetak',
  audio_replay: 'Memutar ulang audio',
  back_navigation: 'Navigasi mundur',
  network_offline: 'Koneksi terputus',
  multiple_sessions: 'Sesi ganda',
  ip_change: 'Perubahan IP',
}

const time = (value: string) => new Date(value).toLocaleTimeString('id-ID', { hour12: false })
const ago = (value: string) => {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000))
  if (seconds < 60) return `${seconds} dtk lalu`
  return `${Math.floor(seconds / 60)} mnt lalu`
}

export default function SuperMonitoring() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    api
      .get<Snapshot>('/api/admin/monitoring')
      .then((data) => alive && setSnapshot(data))
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Gagal memuat monitoring'))

    const source = new EventSource('/api/admin/monitoring/stream')
    source.addEventListener('snapshot', (event) => {
      if (!alive) return
      try {
        setSnapshot(JSON.parse((event as MessageEvent).data) as Snapshot)
        setConnected(true)
        setError('')
      } catch {
        // Snapshot rusak diabaikan; yang berikutnya akan segera tiba.
      }
    })
    source.onerror = () => alive && setConnected(false)
    return () => {
      alive = false
      source.close()
    }
  }, [])

  return (
    <SuperLayout title="Monitoring ujian" subtitle="Aktivitas sesi ujian secara langsung di semua tenant.">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-500">Data diperbarui setiap 3 detik.</p>
        <span
          className={`flex items-center gap-2 text-xs font-semibold ${connected ? 'text-emerald-700' : 'text-amber-700'}`}
        >
          <Radio size={14} className={connected ? 'animate-pulse' : ''} />
          {connected ? 'Terhubung' : 'Menghubungkan…'}
        </span>
      </div>
      {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}

      {snapshot ? (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Sesi aktif" value={snapshot.stats.active} icon={<Activity size={18} />} />
            <Stat label="Berflag" value={snapshot.stats.flagged} icon={<ShieldAlert size={18} />} />
            <Stat label="Tidak responsif" value={snapshot.stats.stale} hint="Tidak ada aktivitas 2 menit" icon={<Clock3 size={18} />} />
            <Stat label="Pelanggaran 24 jam" value={snapshot.stats.violations24h} icon={<AlertTriangle size={18} />} />
          </div>

          <section className="mt-8">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">Sesi berjalan</h2>
            {snapshot.active.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Tenant</th>
                      <th>Peserta</th>
                      <th>Ujian</th>
                      <th>Mulai</th>
                      <th>Berakhir</th>
                      <th>Terakhir aktif</th>
                      <th>Integritas</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.active.map((row) => (
                      <tr key={row.id}>
                        <td className="text-xs font-semibold">{row.tenantName ?? '—'}</td>
                        <td className="text-xs">
                          {row.userName ?? '—'}
                          <span className="block text-[11px] text-ink-400">{row.userEmail ?? ''}</span>
                        </td>
                        <td className="text-xs">{row.examTitle ?? '—'}</td>
                        <td className="text-xs text-ink-500">{time(row.startedAt)}</td>
                        <td className="text-xs text-ink-500">{time(row.deadlineAt)}</td>
                        <td className="text-xs text-ink-500">{ago(row.lastSeenAt)}</td>
                        <td className="text-xs font-semibold">{row.integrityScore}</td>
                        <td>
                          {row.flagged ? <Badge tone="red">Berflag</Badge> : <Badge tone="green">Normal</Badge>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="Tidak ada ujian berjalan" description="Sesi aktif akan muncul di sini secara otomatis." />
            )}
          </section>

          <section className="mt-8">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">Kejadian terbaru</h2>
            {snapshot.feed.length ? (
              <ul className="card divide-y divide-ink-100">
                {snapshot.feed.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-xs">
                    <span className="w-16 shrink-0 font-mono text-[11px] text-ink-400">{time(item.at)}</span>
                    <Badge tone={item.kind === 'violation' ? (item.severity === 'major' ? 'red' : 'amber') : 'blue'}>
                      {item.kind === 'violation' ? 'Pelanggaran' : 'Sesi'}
                    </Badge>
                    <span className="font-semibold text-ink-800">
                      {VIOLATION_LABEL[item.type.replace(/^violation:/, '')] ?? item.type}
                    </span>
                    <span className="text-ink-500">
                      {item.userName ?? 'Peserta'} · {item.tenantName ?? '—'}
                    </span>
                    <span className="ml-auto font-mono text-[10px] text-ink-400">{item.attemptId.slice(-8)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="Belum ada kejadian" description="Mulai ujian atau pelanggaran akan tampil di sini." />
            )}
          </section>
        </>
      ) : (
        <p className="mt-6 text-sm text-ink-500">Memuat data monitoring…</p>
      )}
    </SuperLayout>
  )
}
