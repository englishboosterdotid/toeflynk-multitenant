import { useEffect, useRef, useState } from 'react'
import { Activity, AlertTriangle, Clock3, MessageSquare, MonitorSmartphone, Pause, Play, PlusCircle, Radio, ShieldAlert } from 'lucide-react'
import { Badge, Button, EmptyState, Input, Modal, Stat, Textarea } from '../../components/ui'
import { api } from '../../lib/api'
import { locale, useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

interface ActiveAttempt {
  id: string
  status: string
  startedAt: string
  deadlineAt: string
  pausedAt: string | null
  lastSeenAt: string
  flagged: boolean
  flagReasons: string[]
  integrityScore: number
  deviceFingerprint: string | null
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

interface ProctorHistory {
  status: string
  deadlineAt: string
  paused: boolean
  pausedAt: string | null
  messages: { id: string; text: string; at: string }[]
  extensions: { id: string; minutes: number; deadlineAt: string; at: string }[]
  pauses: { id: string; type: 'paused' | 'resumed'; at: string }[]
  resets: { id: string; at: string }[]
}

export default function SuperMonitoring() {
  const { t, lang } = useI18n()
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')
  /** Kontrol pengawas: perpanjang waktu atau kirim pesan ke peserta aktif. */
  const [target, setTarget] = useState<ActiveAttempt | null>(null)
  const [mode, setMode] = useState<'extend' | 'message' | null>(null)
  const [minutes, setMinutes] = useState('15')
  const [messageText, setMessageText] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [toast, setToast] = useState('')
  const [history, setHistory] = useState<ProctorHistory | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [pauseBusyId, setPauseBusyId] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = (message: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast(message)
    toastTimer.current = setTimeout(() => {
      toastTimer.current = null
      setToast('')
    }, 4000)
  }

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
  }, [])

  const openAction = (row: ActiveAttempt, next: 'extend' | 'message') => {
    setTarget(row)
    setMode(next)
    setActionError('')
    setMinutes('15')
    setMessageText('')
    setHistory(null)
    setHistoryLoading(true)
    api
      .get<ProctorHistory>(`/api/admin/monitoring/attempts/${row.id}/history`)
      .then((data) => setHistory(data))
      .catch(() => setHistory(null))
      .finally(() => setHistoryLoading(false))
  }

  const closeAction = () => {
    if (busy) return
    setMode(null)
    setTarget(null)
  }

  const submitExtend = async () => {
    if (!target) return
    const value = Number(minutes)
    if (!Number.isInteger(value) || value < 1) {
      setActionError(t('super.extendMinutes'))
      return
    }
    setBusy(true)
    setActionError('')
    try {
      await api.post(`/api/admin/monitoring/attempts/${target.id}/extend`, { minutes: value })
      showToast(t('super.extendSuccess', { minutes: value }))
      setMode(null)
      setTarget(null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('super.actionFailed'))
    } finally {
      setBusy(false)
    }
  }

  const submitMessage = async () => {
    if (!target) return
    if (!messageText.trim()) {
      setActionError(t('super.messagePlaceholder'))
      return
    }
    setBusy(true)
    setActionError('')
    try {
      await api.post(`/api/admin/monitoring/attempts/${target.id}/message`, { text: messageText })
      showToast(t('super.messageSuccess'))
      setMode(null)
      setTarget(null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('super.actionFailed'))
    } finally {
      setBusy(false)
    }
  }

  const togglePause = async (row: ActiveAttempt) => {
    const paused = !row.pausedAt
    setPauseBusyId(row.id)
    try {
      await api.post(`/api/admin/monitoring/attempts/${row.id}/pause`, { paused })
      showToast(paused ? t('super.pauseSuccess') : t('super.resumeSuccess'))
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('super.actionFailed'))
    } finally {
      setPauseBusyId(null)
    }
  }

  const resetDevice = async (row: ActiveAttempt) => {
    setPauseBusyId(row.id)
    try {
      await api.post(`/api/admin/monitoring/attempts/${row.id}/reset-device`)
      showToast(t('super.deviceResetSuccess'))
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('super.actionFailed'))
    } finally {
      setPauseBusyId(null)
    }
  }

  const historyBlock = () => {
    const entries = history
      ? [
          ...history.extensions.map((row) => ({
            id: row.id,
            at: row.at,
            label: t('super.historyExtended', { minutes: row.minutes }),
            detail: '',
          })),
          ...history.messages.map((row) => ({
            id: row.id,
            at: row.at,
            label: t('super.historyMessage'),
            detail: row.text,
          })),
          ...(history.pauses ?? []).map((row) => ({
            id: row.id,
            at: row.at,
            label: row.type === 'paused' ? t('super.historyPaused') : t('super.historyResumed'),
            detail: '',
          })),
          ...(history.resets ?? []).map((row) => ({
            id: row.id,
            at: row.at,
            label: t('super.historyDeviceReset'),
            detail: '',
          })),
        ].sort((a, b) => b.at.localeCompare(a.at))
      : []
    return (
      <div className="mt-5 border-t border-ink-100 pt-4">
        <p className="text-xs font-bold uppercase tracking-wide text-ink-500">{t('super.historyTitle')}</p>
        {historyLoading ? (
          <p className="mt-2 text-xs text-ink-400">{t('common.loading')}</p>
        ) : entries.length === 0 ? (
          <p className="mt-2 text-xs text-ink-400">{t('super.historyEmpty')}</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-start gap-2 text-xs">
                <span className="shrink-0 font-mono text-[11px] text-ink-400">{time(entry.at)}</span>
                <span className="font-semibold text-ink-700">{entry.label}</span>
                {entry.detail ? <span className="text-ink-500">— {entry.detail}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  const violationLabel = (type: string): string => {
    const map: Record<string, string> = {
      fullscreen_exit: t('super.vFullscreenExit'),
      tab_blur: t('super.vTabBlur'),
      copy_attempt: t('super.vCopy'),
      paste_attempt: t('super.vPaste'),
      context_menu: t('super.vContextMenu'),
      devtools_shortcut: t('super.vDevtools'),
      print_shortcut: t('super.vPrint'),
      audio_replay: t('super.vAudioReplay'),
      back_navigation: t('super.vBack'),
      network_offline: t('super.vOffline'),
      multiple_sessions: t('super.vMultiSession'),
      ip_change: t('super.vIpChange'),
      deadline_extended: t('super.vDeadlineExtended'),
      proctor_message: t('super.vProctorMessage'),
      started: t('super.vStarted'),
      paused: t('super.vPaused'),
      resumed: t('super.vResumed'),
      device_reset: t('super.vDeviceReset'),
    }
    return map[type] ?? type
  }

  /** Ringkasan payload untuk event pengawas (menit tambahan / isi pesan). */
  const eventDetail = (item: FeedItem): string => {
    const payload = item.payloadJson ?? {}
    if (item.type === 'deadline_extended') {
      const minutes = Number(payload.minutes)
      return Number.isFinite(minutes) && minutes > 0 ? t('super.vMinutesAdded', { minutes }) : ''
    }
    if (item.type === 'proctor_message') {
      const text = String(payload.text ?? '')
      return text.length > 70 ? `${text.slice(0, 70)}…` : text
    }
    return ''
  }

  const time = (value: string) => new Date(value).toLocaleTimeString(locale(lang), { hour12: false })
  const ago = (value: string) => {
    const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000))
    if (seconds < 60) return t('super.agoSeconds', { n: seconds })
    return t('super.agoMinutes', { n: Math.floor(seconds / 60) })
  }

  useEffect(() => {
    let alive = true
    api
      .get<Snapshot>('/api/admin/monitoring')
      .then((data) => alive && setSnapshot(data))
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'monitoring load failed'))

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
    <SuperLayout title={t('nav.monitoring')} subtitle={t('super.monitoringSubtitle')}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-500">{t('super.monitoringRefresh')}</p>
        <span
          className={`flex items-center gap-2 text-xs font-semibold ${connected ? 'text-emerald-700' : 'text-amber-700'}`}
        >
          <Radio size={14} className={connected ? 'animate-pulse' : ''} />
          {connected ? t('super.connected') : t('super.connecting')}
        </span>
      </div>
      {error ? <p className="mt-2 text-xs text-rose-600">{t('super.monitoringLoadError')}</p> : null}
      {toast ? (
        <div className="fixed left-1/2 top-6 z-50 -translate-x-1/2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-lg" role="status">
          {toast}
        </div>
      ) : null}

      {snapshot ? (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label={t('super.activeSessions')} value={snapshot.stats.active} icon={<Activity size={18} />} />
            <Stat label={t('super.flagged')} value={snapshot.stats.flagged} icon={<ShieldAlert size={18} />} />
            <Stat label={t('super.stale')} value={snapshot.stats.stale} hint={t('super.staleHint')} icon={<Clock3 size={18} />} />
            <Stat label={t('super.violations24h')} value={snapshot.stats.violations24h} icon={<AlertTriangle size={18} />} />
          </div>

          <section className="mt-8">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">{t('super.runningSessions')}</h2>
            {snapshot.active.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('super.tenant')}</th>
                      <th>{t('super.participant')}</th>
                      <th>{t('super.exam')}</th>
                      <th>{t('super.started')}</th>
                      <th>{t('super.ends')}</th>
                      <th>{t('super.lastActive')}</th>
                      <th>{t('super.integrity')}</th>
                      <th>{t('common.status')}</th>
                      <th>{t('super.proctorControls')}</th>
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
                          <div className="flex flex-wrap gap-1">
                            {row.flagged ? <Badge tone="red">{t('super.flagged')}</Badge> : <Badge tone="green">{t('super.normal')}</Badge>}
                            {row.pausedAt ? <Badge tone="amber">{t('super.pausedBadge')}</Badge> : null}
                          </div>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              variant={row.pausedAt ? 'primary' : 'ghost'}
                              className="px-2 py-1 text-[11px]"
                              disabled={pauseBusyId === row.id}
                              onClick={() => togglePause(row)}
                            >
                              {row.pausedAt ? <Play size={13} /> : <Pause size={13} />}
                              {row.pausedAt ? t('super.resume') : t('super.pause')}
                            </Button>
                            <Button variant="soft" className="px-2 py-1 text-[11px]" onClick={() => openAction(row, 'extend')}>
                              <PlusCircle size={13} /> {t('super.extendTime')}
                            </Button>
                            <Button variant="ghost" className="px-2 py-1 text-[11px]" onClick={() => openAction(row, 'message')}>
                              <MessageSquare size={13} /> {t('super.sendMessage')}
                            </Button>
                            {row.deviceFingerprint ? (
                              <Button
                                variant="ghost"
                                className="px-2 py-1 text-[11px]"
                                disabled={pauseBusyId === row.id}
                                onClick={() => resetDevice(row)}
                              >
                                <MonitorSmartphone size={13} /> {t('super.resetDevice')}
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title={t('super.noRunning')} description={t('super.noRunningHint')} />
            )}
          </section>

          <section className="mt-8">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">{t('super.recentEvents')}</h2>
            {snapshot.feed.length ? (
              <ul className="card divide-y divide-ink-100">
                {snapshot.feed.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-xs">
                    <span className="w-16 shrink-0 font-mono text-[11px] text-ink-400">{time(item.at)}</span>
                    <Badge tone={item.kind === 'violation' ? (item.severity === 'major' ? 'red' : 'amber') : 'blue'}>
                      {item.kind === 'violation' ? t('super.violation') : t('super.session')}
                    </Badge>
                    <span className="font-semibold text-ink-800">
                      {violationLabel(item.type.replace(/^violation:/, ''))}
                    </span>
                    {eventDetail(item) ? (
                      <span className="rounded-md bg-ink-100 px-1.5 py-0.5 text-[11px] text-ink-600">
                        {eventDetail(item)}
                      </span>
                    ) : null}
                    <span className="text-ink-500">
                      {item.userName ?? t('super.participant')} · {item.tenantName ?? '—'}
                    </span>
                    <span className="ml-auto font-mono text-[10px] text-ink-400">{item.attemptId.slice(-8)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title={t('super.noEvents')} description={t('super.noEventsHint')} />
            )}
          </section>
        </>
      ) : (
        <p className="mt-6 text-sm text-ink-500">{t('super.monitoringLoading')}</p>
      )}

      <Modal
        open={mode === 'extend'}
        onClose={closeAction}
        title={t('super.extendTimeTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={closeAction} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button onClick={submitExtend} disabled={busy}>
              {t('super.extendTime')}
            </Button>
          </>
        }
      >
        <p className="text-xs text-ink-500">
          {target?.userName ?? t('super.participant')} · {target?.examTitle ?? '—'}
        </p>
        <label className="mt-4 block text-xs font-semibold text-ink-600">
          {t('super.extendMinutes')}
          <Input
            type="number"
            min={1}
            max={120}
            className="mt-1"
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[5, 10, 15, 30].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setMinutes(String(value))}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                Number(minutes) === value ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200'
              }`}
            >
              +{value}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-ink-400">{t('super.extendHint')}</p>
        {actionError ? <p className="mt-3 text-xs font-semibold text-rose-600">{actionError}</p> : null}
        {historyBlock()}
      </Modal>

      <Modal
        open={mode === 'message'}
        onClose={closeAction}
        title={t('super.messageTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={closeAction} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button onClick={submitMessage} disabled={busy}>
              {t('super.sendMessage')}
            </Button>
          </>
        }
      >
        <p className="text-xs text-ink-500">
          {target?.userName ?? t('super.participant')} · {target?.examTitle ?? '—'}
        </p>
        <Textarea
          className="mt-4"
          maxLength={500}
          placeholder={t('super.messagePlaceholder')}
          value={messageText}
          onChange={(event) => setMessageText(event.target.value)}
        />
        {actionError ? <p className="mt-3 text-xs font-semibold text-rose-600">{actionError}</p> : null}
        {historyBlock()}
      </Modal>
    </SuperLayout>
  )
}
