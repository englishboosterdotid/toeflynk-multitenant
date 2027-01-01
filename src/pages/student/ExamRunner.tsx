import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, CloudOff, Flag, Loader2, Maximize, Mic, Play, Send, Square, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Alert, Button, Modal, Spinner } from '../../components/ui'
import { ClozeInput, MatchingInput, OrderingInput } from '../../components/QuestionAnswer'
import { ListeningPlayer } from '../../components/ListeningPlayer'
import { initialOrderingKeys, listeningTranscript, questionPrompt } from '../../../shared/questions'
import { api, ApiError } from '../../lib/api'
import { getDeviceFingerprint } from '../../lib/device'
import { duration } from '../../lib/format'
import { useI18n } from '../../lib/i18n'

interface Item {
  id: string
  partId: string
  groupId: string | null
  position: number
  type: 'mc' | 'multi' | 'essay' | 'speaking' | 'matching' | 'cloze' | 'ordering'
  stem: string
  options: { key: string; text: string }[]
  extra?: { right?: { key: string; text: string }[]; transcript?: string; prompt?: string } | null
  audioUrl: string | null
  imageUrl: string | null
  points: number
  response: any
}

interface Group {
  id: string
  templatePartId: string
  title: string | null
  body: string | null
  audioUrl: string | null
  imageUrl: string | null
  position: number
}

interface Section {
  id: string
  skill: string
  position: number
  durationMin: number
  instructions: string | null
  parts: { id: string; code: string; name: string; position: number; instructions: string | null; audioMode: string }[]
}

interface Payload {
  attempt: {
    id: string
    examTitle: string
    examType: string
    status: string
    deadlineAt: string
    token: string
    integrityScore: number
    flagged: boolean
  }
  sections: Section[]
  groups: Group[]
  items: Item[]
  policy?: {
    maxViolations: number
    blockCopy: boolean
    blockPaste: boolean
    blockContextMenu: boolean
  }
}

export default function ExamRunner() {
  const { slug = '', attemptId = '' } = useParams()
  const navigate = useNavigate()
  const { t } = useI18n()

  const { data, isLoading, error } = useQuery({
    queryKey: ['attempt', slug, attemptId],
    queryFn: () => api.get<Payload>(`/api/t/${slug}/student/attempts/${attemptId}`),
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  })

  const [started, setStarted] = useState(false)
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string[]>>({})
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({})
  const [blankAnswers, setBlankAnswers] = useState<Record<string, string[]>>({})
  const [audioAnswers, setAudioAnswers] = useState<Record<string, string>>({})
  /** Penanda siswa sudah menyentuh jawaban (dipakai untuk ordering yang urutan awalnya sudah terisi). */
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [recordingItemId, setRecordingItemId] = useState<string | null>(null)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [uploadingAudio, setUploadingAudio] = useState(false)
  const [audioError, setAudioError] = useState('')
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const [flags, setFlags] = useState<Record<string, boolean>>({})
  const [violations, setViolations] = useState(0)
  const [integrity, setIntegrity] = useState(100)
  const [now, setNow] = useState(Date.now())
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const [fullscreenLost, setFullscreenLost] = useState(false)
  const [playedGroups, setPlayedGroups] = useState<Record<string, boolean>>({})
  const [notice, setNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)
  /** Status antrean jawaban lokal: saved | pending | saving | offline. */
  const [syncState, setSyncState] = useState<'saved' | 'pending' | 'saving' | 'offline'>('saved')
  /** Kontrol pengawas: deadline bisa diperpanjang & pesan tampil di layar ujian. */
  const [liveDeadline, setLiveDeadline] = useState<number | null>(null)
  /** Terisi saat pengawas menjeda ujian: jam berhenti dan layar terkunci. */
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const [proctorMessage, setProctorMessage] = useState<string | null>(null)
  const [extensionNotice, setExtensionNotice] = useState('')
  const seenMessages = useRef<Set<string>>(new Set())
  const seenExtensions = useRef<Set<string>>(new Set())
  const extensionsInit = useRef(false)

  // Antrean offline: perubahan jawaban disimpan di localStorage per attempt dan
  // dikirim ulang otomatis saat koneksi kembali (pola yang sama dengan Nalar CBT).
  const pending = useRef(false)
  const changeSeq = useRef(0)
  const hydrated = useRef(false)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryDelay = useRef(2000)
  const saveRef = useRef<(force?: boolean) => Promise<boolean>>(async () => true)
  const submittingRef = useRef(false)

  const attempt = data?.attempt
  const draftKey = attempt ? `toeflynk:attempt-draft:${attempt.id}` : ''
  const items = data?.items ?? []
  const current = items[index]
  const deadline = liveDeadline ?? (attempt ? new Date(attempt.deadlineAt).getTime() : 0)

  // Saat berpindah attempt (komponen dipakai ulang), mulai ulang status antrean.
  useEffect(() => {
    hydrated.current = false
    pending.current = false
    changeSeq.current = 0
    retryDelay.current = 2000
    if (retryTimer.current) {
      clearTimeout(retryTimer.current)
      retryTimer.current = null
    }
    setSyncState('saved')
  }, [attemptId])

  // Muat jawaban dari server, lalu timpa dengan draf lokal yang belum sempat
  // terkirim (mis. koneksi putus saat menjawab) agar tidak ada jawaban hilang.
  useEffect(() => {
    if (!data || hydrated.current) return
    hydrated.current = true
    const initial: Record<string, string[]> = {}
    const texts: Record<string, string> = {}
    const blanks: Record<string, string[]> = {}
    const audios: Record<string, string> = {}
    const initialTouched: Record<string, boolean> = {}
    for (const item of data.items) {
      if (item.response?.selected?.length) {
        initial[item.id] = item.response.selected
        initialTouched[item.id] = true
      } else if (item.type === 'ordering') {
        initial[item.id] = initialOrderingKeys({ optionsJson: item.options })
      }
      if (item.response?.text) texts[item.id] = item.response.text
      if (item.response?.blanks) blanks[item.id] = item.response.blanks
      if (item.response?.audioUrl) audios[item.id] = item.response.audioUrl
    }
    if (data.attempt.status === 'in_progress' && draftKey) {
      try {
        const raw = localStorage.getItem(draftKey)
        if (raw) {
          const draft = JSON.parse(raw) as {
            answers?: Record<string, string[]>
            textAnswers?: Record<string, string>
            blankAnswers?: Record<string, string[]>
            audioAnswers?: Record<string, string>
            touched?: Record<string, boolean>
          }
          Object.assign(initial, draft.answers ?? {})
          Object.assign(texts, draft.textAnswers ?? {})
          Object.assign(blanks, draft.blankAnswers ?? {})
          Object.assign(audios, draft.audioAnswers ?? {})
          Object.assign(initialTouched, draft.touched ?? {})
          for (const item of data.items) {
            if (item.type !== 'ordering' && (draft.answers?.[item.id]?.length ?? 0) > 0) initialTouched[item.id] = true
          }
          pending.current = true
          setSyncState('pending')
        }
      } catch {
        /* draf rusak — abaikan, jawaban server tetap dipakai */
      }
    }
    setAnswers(initial)
    setTextAnswers(texts)
    setBlankAnswers(blanks)
    setAudioAnswers(audios)
    setTouched(initialTouched)
    setIntegrity(data.attempt.integrityScore)
  }, [data, draftKey])

  // Setiap perubahan jawaban langsung ditulis ke perangkat supaya tetap aman
  // bila tab tertutup atau koneksi putus sebelum sempat tersimpan ke server.
  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress' || !hydrated.current || !draftKey) return
    try {
      localStorage.setItem(draftKey, JSON.stringify({ answers, textAnswers, blankAnswers, audioAnswers, touched, savedAt: Date.now() }))
    } catch {
      /* penyimpanan penuh / mode privat */
    }
  }, [answers, textAnswers, blankAnswers, audioAnswers, touched, attempt, draftKey])

  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [attempt])

  // Jam berhenti saat dijeda: sisa waktu dihitung dari pausedAt, bukan waktu berjalan.
  const remaining = Math.max(0, Math.floor((deadline - (pausedAt ?? now)) / 1000))

  // Polling ringan ke server: pengawas bisa menambah waktu, menjeda, atau mengirim pesan.
  useEffect(() => {
    if (!started || !attempt || attempt.status !== 'in_progress') return
    let alive = true
    const poll = async () => {
      try {
        const res = await api.get<{
          status: string
          deadlineAt: string
          paused: boolean
          pausedAt: string | null
          messages: { id: string; text: string; at: string }[]
          extensions: { id: string; minutes: number; deadlineAt: string; at: string }[]
        }>(`/api/t/${slug}/student/attempts/${attempt.id}/live`)
        if (!alive) return
        setLiveDeadline(new Date(res.deadlineAt).getTime())
        setPausedAt(res.paused && res.pausedAt ? new Date(res.pausedAt).getTime() : null)
        const freshMessages = res.messages.filter((row) => !seenMessages.current.has(row.id))
        for (const row of res.messages) seenMessages.current.add(row.id)
        if (freshMessages.length) setProctorMessage(freshMessages[freshMessages.length - 1].text)
        if (!extensionsInit.current) {
          for (const row of res.extensions) seenExtensions.current.add(row.id)
          extensionsInit.current = true
        } else {
          const freshExtensions = res.extensions.filter((row) => !seenExtensions.current.has(row.id))
          for (const row of res.extensions) seenExtensions.current.add(row.id)
          const latest = freshExtensions[freshExtensions.length - 1]
          if (latest) {
            setExtensionNotice(t('student.timeExtended', { minutes: latest.minutes }))
            setTimeout(() => setExtensionNotice(''), 6000)
          }
        }
        if (res.status !== 'in_progress' && !submittingRef.current) {
          navigate(`/${slug}/app/hasil/${attempt.id}`)
        }
      } catch {
        /* offline atau server sibuk — coba lagi di polling berikutnya */
      }
    }
    void poll()
    const timer = setInterval(() => void poll(), 5_000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [started, attempt, navigate, slug, t])

  const markPending = useCallback(() => {
    pending.current = true
    changeSeq.current += 1
    setSyncState((state) => (state === 'saving' ? state : 'pending'))
  }, [])

  const clearDraft = useCallback(() => {
    if (!draftKey) return
    try {
      localStorage.removeItem(draftKey)
    } catch {
      /* abaikan */
    }
  }, [draftKey])

  /** Jadwalkan percobaan ulang dengan backoff 2s → 4s → … → 30s. */
  const scheduleRetry = useCallback(() => {
    if (retryTimer.current) return
    const delay = retryDelay.current
    retryDelay.current = Math.min(30_000, delay * 2)
    retryTimer.current = setTimeout(() => {
      retryTimer.current = null
      void saveRef.current()
    }, delay)
  }, [])

  const save = useCallback(
    async (force = false): Promise<boolean> => {
      if (!attempt || attempt.status !== 'in_progress') return true
      if (!pending.current && !force) return true
      const seq = changeSeq.current
      const payload = items
        .map((item) => {
          // Urutan awal soal ordering tidak dikirim sebagai jawaban sampai siswa menyentuhnya.
          const untouchedOrdering = item.type === 'ordering' && !touched[item.id] && !item.response?.selected?.length
          return {
            itemId: item.id,
            selected: untouchedOrdering ? [] : (answers[item.id] ?? []),
            blanks: blankAnswers[item.id] ?? undefined,
            text: textAnswers[item.id] ?? undefined,
            audioUrl: audioAnswers[item.id] ?? undefined,
          }
        })
        .filter(
          (row) =>
            row.selected.length > 0 ||
            (row.text ?? '').length > 0 ||
            Boolean(row.audioUrl) ||
            (row.blanks?.some((value) => value.trim().length > 0) ?? false),
        )

      if (retryTimer.current) {
        clearTimeout(retryTimer.current)
        retryTimer.current = null
      }
      setSyncState('saving')
      try {
        await api.patch(`/api/t/${slug}/student/attempts/${attempt.id}/answers`, {
          token: attempt.token,
          rev: seq + 1,
          deviceFingerprint: getDeviceFingerprint(),
          answers: payload,
        })
        retryDelay.current = 2000
        if (seq === changeSeq.current) {
          pending.current = false
          setSyncState('saved')
          clearDraft()
        } else {
          // Ada perubahan lebih baru saat permintaan berjalan — kirim lagi segera.
          setSyncState('pending')
          scheduleRetry()
        }
        return true
      } catch (err) {
        const message = err instanceof ApiError ? err.message : ''
        if (message.includes('Waktu') || message.includes('sudah dikumpulkan')) {
          pending.current = false
          clearDraft()
          navigate(`/${slug}/app/hasil/${attempt.id}`)
          return false
        }
        if (message.includes('dijeda')) {
          // Tetap simpan antrean; kirim ulang setelah pengawas melanjutkan ujian.
          setSyncState('pending')
          scheduleRetry()
          return false
        }
        if (err instanceof ApiError) setNotice(message)
        setSyncState('offline')
        scheduleRetry()
        return false
      }
    },
    [answers, attempt, blankAnswers, clearDraft, items, navigate, scheduleRetry, slug, textAnswers, audioAnswers, touched],
  )

  useEffect(() => {
    saveRef.current = save
  }, [save])

  // Saat koneksi kembali, kirim antrean tanpa menunggu timer backoff.
  useEffect(() => {
    const onOnline = () => {
      retryDelay.current = 2000
      if (retryTimer.current) {
        clearTimeout(retryTimer.current)
        retryTimer.current = null
      }
      void saveRef.current()
    }
    const onOffline = () => {
      if (pending.current) setSyncState('offline')
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  useEffect(() => {
    return () => {
      if (retryTimer.current) clearTimeout(retryTimer.current)
    }
  }, [])

  /* ----------------------- rekaman jawaban speaking ---------------------- */

  const uploadRecording = useCallback(
    async (itemId: string, blob: Blob) => {
      setUploadingAudio(true)
      setAudioError('')
      try {
        const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
        const form = new FormData()
        form.append('file', blob, `jawaban-${itemId}.${ext}`)
        const res = await api.post<{ url: string }>(`/api/t/${slug}/student/uploads`, form)
        setAudioAnswers((prev) => ({ ...prev, [itemId]: res.url }))
        markPending()
      } catch (err) {
        setAudioError(err instanceof ApiError ? err.message : 'Gagal mengunggah rekaman. Coba lagi.')
      } finally {
        setUploadingAudio(false)
      }
    },
    [markPending, slug],
  )

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    mediaRecorderRef.current = null
    setRecordingItemId(null)
    setRecordSeconds(0)
  }, [])

  const startRecording = useCallback(
    async (itemId: string) => {
      setAudioError('')
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        mediaStreamRef.current = stream
        const preferred = ['audio/webm', 'audio/mp4', 'audio/ogg'].find(
          (type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type),
        )
        const recorder = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream)
        audioChunksRef.current = []
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) audioChunksRef.current.push(event.data)
        }
        recorder.onstop = () => {
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' })
          stream.getTracks().forEach((track) => track.stop())
          mediaStreamRef.current = null
          if (blob.size > 0) void uploadRecording(itemId, blob)
        }
        mediaRecorderRef.current = recorder
        recorder.start()
        setRecordingItemId(itemId)
        setRecordSeconds(0)
      } catch {
        setAudioError('Izin mikrofon ditolak atau perangkat tidak tersedia.')
      }
    },
    [uploadRecording],
  )

  useEffect(() => {
    if (!recordingItemId) return
    const timer = setInterval(() => setRecordSeconds((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [recordingItemId])

  // Hentikan rekaman bila pindah soal / keluar halaman.
  useEffect(() => {
    if (recordingItemId && current && recordingItemId !== current.id) stopRecording()
  }, [index, recordingItemId, current, stopRecording])

  useEffect(() => {
    return () => {
      const recorder = mediaRecorderRef.current
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  useEffect(() => {
    if (!started) return
    const timer = setInterval(() => void save(), 8000)
    return () => clearInterval(timer)
  }, [save, started])

  const record = useCallback(
    async (type: string, meta?: Record<string, any>) => {
      if (!attempt || attempt.status !== 'in_progress') return
      setViolations((v) => v + 1)
      try {
        const res = await api.post<{
          integrityScore: number
          flagged: boolean
          autoSubmitted: boolean
          majors: number
          maxViolations: number
        }>(`/api/t/${slug}/student/attempts/${attempt.id}/violations`, { token: attempt.token, type, meta })
        setIntegrity(res.integrityScore)
        if (res.autoSubmitted) {
          submittingRef.current = true
          navigate(`/${slug}/app/hasil/${attempt.id}`)
        } else {
          setNotice(`${t('student.violation')} (${res.majors}/${res.maxViolations})`)
          setTimeout(() => setNotice(''), 3500)
        }
      } catch {
        /* diamkan */
      }
    },
    [attempt, navigate, slug, t],
  )

  useEffect(() => {
    if (!started || !attempt || attempt.status !== 'in_progress') return

    const onVisibility = () => {
      if (document.hidden) record('tab_blur')
    }
    const onFullscreen = () => {
      if (!document.fullscreenElement) {
        setFullscreenLost(true)
        record('fullscreen_exit')
      } else {
        setFullscreenLost(false)
      }
    }
    const policy = data?.policy
    const block = (type: string) => (e: Event) => {
      e.preventDefault()
      record(type)
    }
    const onCopy = policy?.blockCopy === false ? null : block('copy_attempt')
    const onPaste = policy?.blockPaste === false ? null : block('paste_attempt')
    const onContext = policy?.blockContextMenu === false ? null : block('context_menu')
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      if (
        e.key === 'F12' ||
        (e.ctrlKey && e.shiftKey && ['i', 'j', 'c'].includes(k)) ||
        (e.ctrlKey && ['u', 'p', 's'].includes(k)) ||
        e.key === 'PrintScreen'
      ) {
        e.preventDefault()
        record('devtools_shortcut')
      }
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }

    document.addEventListener('visibilitychange', onVisibility)
    document.addEventListener('fullscreenchange', onFullscreen)
    if (onCopy) document.addEventListener('copy', onCopy)
    if (onPaste) document.addEventListener('paste', onPaste)
    if (onContext) document.addEventListener('contextmenu', onContext)
    document.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      document.removeEventListener('fullscreenchange', onFullscreen)
      if (onCopy) document.removeEventListener('copy', onCopy)
      if (onPaste) document.removeEventListener('paste', onPaste)
      if (onContext) document.removeEventListener('contextmenu', onContext)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [attempt, record, started, data?.policy])

  const submit = useCallback(
    async (auto = false) => {
      if (!attempt || submittingRef.current) return
      submittingRef.current = true
      setSubmitting(true)
      try {
        // Pastikan antrean jawaban lokal sudah terkirim sebelum ujian dikumpulkan.
        const saved = await save(true)
        if (!saved && pending.current) {
          submittingRef.current = false
          setSubmitting(false)
          setNotice(t('student.submitOffline'))
          return
        }
        await api.post(`/api/t/${slug}/student/attempts/${attempt.id}/submit`, { token: attempt.token })
        pending.current = false
        clearDraft()
        if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
        navigate(`/${slug}/app/hasil/${attempt.id}`)
      } catch (err) {
        submittingRef.current = false
        setSubmitting(false)
        setNotice(err instanceof ApiError ? err.message : 'Gagal mengumpulkan ujian')
        if (auto) navigate(`/${slug}/app/hasil/${attempt.id}`)
      }
    },
    [attempt, clearDraft, navigate, save, slug, t],
  )

  useEffect(() => {
    if (!started || !attempt || attempt.status !== 'in_progress') return
    if (remaining === 0 && !pausedAt && !submittingRef.current) submit(true)
  }, [remaining, pausedAt, started, attempt, submit])

  const sectionOf = useMemo(() => {
    const map = new Map<string, Section>()
    const partMap = new Map<string, Section>()
    for (const section of data?.sections ?? []) {
      for (const part of section.parts) {
        map.set(part.id, section)
        partMap.set(part.id, section)
      }
    }
    return { sectionByPart: map }
  }, [data])

  const currentSection = current ? sectionOf.sectionByPart.get(current.partId) : null
  const currentPart = currentSection?.parts.find((p) => p.id === current?.partId)
  const currentGroup = current?.groupId ? data?.groups.find((g) => g.id === current.groupId) : null

  if (isLoading) return <Spinner label="Menyiapkan ujian…" />
  if (error || !data || !attempt) {
    return (
      <div className="mx-auto max-w-lg px-5 py-20">
        <Alert tone="error">Ujian tidak dapat dibuka. {error instanceof ApiError ? error.message : ''}</Alert>
      </div>
    )
  }

  if (attempt.status !== 'in_progress' && !submitting) {
    navigate(`/${slug}/app/hasil/${attempt.id}`, { replace: true })
  }

  const policy = data.policy
  const examRules = [
    t('student.ruleFullscreen'),
    t('student.ruleTab'),
    ...(policy && (policy.blockCopy || policy.blockPaste || policy.blockContextMenu) ? [t('student.ruleCopy')] : []),
    t('student.ruleAudio'),
    t('student.ruleAuto'),
  ]

  if (!started) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink-900 px-5 py-10">
        <div className="w-full max-w-lg rounded-3xl bg-white p-7 shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-wider text-brand-600">{attempt.examTitle}</p>
          <h1 className="mt-2 text-2xl font-extrabold">{t('student.examRules')}</h1>
          <ul className="mt-4 space-y-2.5 text-sm text-ink-600">
            {examRules.map((rule) => (
              <li key={rule} className="flex gap-2">
                <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                {rule}
              </li>
            ))}
          </ul>
          <div className="mt-5 flex items-center justify-between rounded-xl bg-ink-50 px-4 py-3 text-sm">
            <span className="text-ink-500">{t('student.timeLeft')}</span>
            <span className="font-mono font-bold">{duration(remaining)}</span>
          </div>
          <Button
            className="mt-5 w-full"
            onClick={async () => {
              try {
                await document.documentElement.requestFullscreen()
              } catch {
                /* browser menolak */
              }
              setStarted(true)
              if (pending.current) void saveRef.current()
            }}
          >
            <Maximize size={16} /> {t('student.agree')}
          </Button>
        </div>
      </div>
    )
  }

  const isAnswered = (item: Item) => {
    if (item.type === 'ordering') return Boolean(touched[item.id]) || Boolean(item.response?.selected?.length)
    return (
      (answers[item.id]?.length ?? 0) > 0 ||
      (textAnswers[item.id]?.length ?? 0) > 0 ||
      (blankAnswers[item.id]?.some((value) => value.trim().length > 0) ?? false)
    )
  }
  const markTouched = (itemId: string) =>
    setTouched((prev) => (prev[itemId] ? prev : { ...prev, [itemId]: true }))
  const answeredCount = items.filter(isAnswered).length

  const setAnswer = (itemId: string, key: string, multi: boolean) => {
    markPending()
    setAnswers((prev) => {
      const existing = prev[itemId] ?? []
      if (!multi) return { ...prev, [itemId]: [key] }
      return {
        ...prev,
        [itemId]: existing.includes(key) ? existing.filter((k) => k !== key) : [...existing, key],
      }
    })
  }

  return (
    <div className="min-h-screen select-none bg-ink-50">
      <div className="exam-watermark" aria-hidden>
        {Array.from({ length: 12 }).map((_, i) => (
          <span key={i}>{t('student.examRules')} · {attempt.id.slice(-6)}</span>
        ))}
      </div>

      <header className="sticky top-0 z-30 border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-ink-400">{attempt.examTitle}</p>
            <p className="truncate text-sm font-bold">
              {currentSection?.skill?.toUpperCase()} · {currentPart?.name}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className={`rounded-xl px-3 py-1.5 text-center ${remaining < 300 ? 'bg-rose-50 text-rose-700' : 'bg-ink-100 text-ink-700'}`}>
              <p className="text-[10px] font-semibold uppercase tracking-wide opacity-70">{t('student.timeLeft')}</p>
              <p className="font-mono text-base font-bold leading-tight">{duration(remaining)}</p>
            </div>
            <div
              className={`hidden items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold sm:flex ${
                syncState === 'offline'
                  ? 'bg-rose-50 text-rose-700'
                  : syncState === 'saved'
                    ? 'text-emerald-700'
                    : 'text-amber-700'
              }`}
              title={t(`student.sync${syncState === 'saved' ? 'Saved' : syncState === 'pending' ? 'Pending' : syncState === 'saving' ? 'Saving' : 'Offline'}`)}
              aria-live="polite"
            >
              {syncState === 'saved' ? (
                <Check size={13} />
              ) : syncState === 'offline' ? (
                <CloudOff size={13} />
              ) : (
                <Loader2 size={13} className="animate-spin" />
              )}
              <span>
                {syncState === 'saved'
                  ? t('student.syncSaved')
                  : syncState === 'offline'
                    ? t('student.syncOffline')
                    : syncState === 'saving'
                      ? t('student.syncSaving')
                      : t('student.syncPending')}
              </span>
            </div>
            <div className="hidden text-center sm:block">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">{t('student.integrity')}</p>
              <p className={`text-base font-bold ${integrity < 70 ? 'text-rose-600' : 'text-emerald-600'}`}>{integrity}</p>
            </div>
            <Button variant="danger" onClick={() => setConfirmSubmit(true)}>
              <Send size={15} /> <span className="hidden sm:inline">{t('student.submitExam')}</span>
            </Button>
          </div>
        </div>
        <div className="h-1 w-full bg-ink-100">
          <div className="h-1 bg-brand-600 transition-all" style={{ width: `${(answeredCount / items.length) * 100}%` }} />
        </div>
      </header>

      {notice ? (
        <div className="fixed left-1/2 top-20 z-40 -translate-x-1/2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-lg">
          <AlertTriangle size={14} className="mr-1 inline" /> {notice}
        </div>
      ) : null}

      {extensionNotice ? (
        <div className="fixed left-1/2 top-20 z-40 -translate-x-1/2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-lg" role="status">
          {extensionNotice}
        </div>
      ) : null}

      {proctorMessage ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink-900/60 px-5" role="dialog" aria-modal="true" aria-label={t('student.proctorMessageTitle')}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <p className="text-xs font-bold uppercase tracking-wide text-brand-600">{t('student.proctorMessageTitle')}</p>
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-800">{proctorMessage}</p>
            <Button className="mt-5 w-full" onClick={() => setProctorMessage(null)}>
              {t('student.proctorMessageOk')}
            </Button>
          </div>
        </div>
      ) : null}

      {pausedAt ? (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-ink-900/80 px-5" role="dialog" aria-modal="true" aria-label={t('student.pausedTitle')}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
            <p className="text-xs font-bold uppercase tracking-wide text-amber-600">{t('student.pausedTitle')}</p>
            <p className="mt-3 text-sm leading-relaxed text-ink-700">{t('student.pausedBody')}</p>
            <p className="mt-4 font-mono text-2xl font-bold text-ink-900">{duration(remaining)}</p>
          </div>
        </div>
      ) : null}

      {fullscreenLost ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink-900/80 px-5">
          <div className="max-w-sm rounded-2xl bg-white p-6 text-center">
            <p className="text-sm font-semibold">{t('student.fullscreenRequired')}</p>
            <Button
              className="mt-4 w-full"
              onClick={async () => {
                await document.documentElement.requestFullscreen().catch(() => {})
                setFullscreenLost(false)
              }}
            >
              <Maximize size={16} /> {t('student.enterFullscreen')}
            </Button>
          </div>
        </div>
      ) : null}

      <main className="mx-auto grid max-w-6xl gap-5 px-4 py-6 lg:grid-cols-[1fr_260px]">
        <div className="rounded-2xl border border-ink-200 bg-white">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3">
            <p className="text-xs font-semibold text-ink-500">
              {t('student.question')} {index + 1} {t('student.of')} {items.length}
            </p>
            <button
              onClick={() => setFlags((f) => ({ ...f, [current.id]: !f[current.id] }))}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${flags[current.id] ? 'bg-amber-100 text-amber-700' : 'text-ink-400 hover:bg-ink-100'}`}
            >
              <Flag size={13} /> {t('student.flag')}
            </button>
          </div>

          <div className="px-5 py-6">
            {currentGroup ? (
              <div className="mb-6 rounded-xl border border-ink-100 bg-ink-50 p-4">
                {currentGroup.title ? <p className="mb-2 text-sm font-bold">{currentGroup.title}</p> : null}
                {currentGroup.imageUrl ? <img src={currentGroup.imageUrl} alt="" className="mb-3 max-h-72 rounded-lg" /> : null}
                {currentGroup.audioUrl ? (
                  playedGroups[currentGroup.id] ? (
                    <p className="flex items-center gap-2 text-xs font-semibold text-ink-400">
                      <VolumeX size={14} /> Audio sudah diputar (tidak dapat diulang)
                    </p>
                  ) : (
                    <audio
                      controls
                      autoPlay
                      controlsList="nodownload noplaybackrate"
                      className="w-full"
                      src={currentGroup.audioUrl}
                      onEnded={() => setPlayedGroups((p) => ({ ...p, [currentGroup.id]: true }))}
                    />
                  )
                ) : currentGroup.body && currentSection?.skill === 'listening' ? (
                  <button
                    className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    disabled={playedGroups[currentGroup.id]}
                    onClick={() => {
                      const utter = new SpeechSynthesisUtterance(currentGroup.body ?? '')
                      utter.rate = 0.95
                      utter.onend = () => setPlayedGroups((p) => ({ ...p, [currentGroup.id]: true }))
                      speechSynthesis.speak(utter)
                      setPlayedGroups((p) => ({ ...p, [currentGroup.id]: true }))
                    }}
                  >
                    <Play size={14} /> {playedGroups[currentGroup.id] ? 'Audio sudah diputar' : 'Putar audio'}
                  </button>
                ) : currentGroup.body ? (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-ink-700">{currentGroup.body}</p>
                ) : null}
              </div>
            ) : null}

            {current.imageUrl ? <img src={current.imageUrl} alt="" className="mb-4 max-h-72 rounded-lg" /> : null}
            {!currentGroup && (current.audioUrl || listeningTranscript(current.extra)) ? (
              <ListeningPlayer
                audioUrl={current.audioUrl}
                transcript={listeningTranscript(current.extra)}
                once
                autoPlay={Boolean(current.audioUrl)}
                played={Boolean(playedGroups[current.id])}
                onPlayed={() => setPlayedGroups((p) => ({ ...p, [current.id]: true }))}
                className="mb-4"
              />
            ) : null}

            {current.type === 'cloze' ? null : (
              <p className="whitespace-pre-line text-base font-semibold leading-relaxed">{questionPrompt(current)}</p>
            )}

            {current.type === 'essay' || current.type === 'speaking' ? (
              <div className="mt-5">
                {current.type === 'speaking' ? (
                  <div className="mb-4 rounded-xl border border-ink-200 bg-ink-50 p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Rekaman jawaban speaking</p>
                    {audioError ? <p className="mt-2 text-xs font-semibold text-rose-600">{audioError}</p> : null}
                    {audioAnswers[current.id] ? (
                      <audio controls src={audioAnswers[current.id]} className="mt-2 w-full" />
                    ) : null}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {recordingItemId === current.id ? (
                        <>
                          <Button type="button" variant="danger" className="px-3 py-1.5 text-xs" onClick={stopRecording}>
                            <Square size={13} /> Stop ({recordSeconds}s)
                          </Button>
                          <span className="text-xs font-semibold text-rose-600">Merekam…</span>
                        </>
                      ) : (
                        <Button
                          type="button"
                          variant="soft"
                          className="px-3 py-1.5 text-xs"
                          disabled={uploadingAudio || Boolean(recordingItemId)}
                          onClick={() => void startRecording(current.id)}
                        >
                          <Mic size={14} /> {audioAnswers[current.id] ? 'Rekam ulang' : 'Mulai rekam'}
                        </Button>
                      )}
                      {uploadingAudio ? <span className="text-xs text-ink-500">Mengunggah rekaman…</span> : null}
                    </div>
                    <p className="mt-2 text-[11px] text-ink-400">
                      Rekaman diunggah otomatis setelah Stop dan ikut tersimpan bersama jawaban. Anda juga bisa menuliskan catatan singkat di bawah.
                    </p>
                  </div>
                ) : null}
                <textarea
                  className="input min-h-56"
                  placeholder={t('student.essayPlaceholder')}
                  value={textAnswers[current.id] ?? ''}
                  onChange={(e) => {
                    markPending()
                    setTextAnswers((prev) => ({ ...prev, [current.id]: e.target.value }))
                  }}
                />
                <p className="mt-1 text-xs text-ink-400">
                  {(textAnswers[current.id] ?? '').trim().split(/\s+/).filter(Boolean).length} {t('student.words')}
                </p>
              </div>
            ) : current.type === 'matching' ? (
              <div className="mt-5">
                <MatchingInput
                  left={current.options}
                  right={current.extra?.right ?? []}
                  value={answers[current.id] ?? []}
                  onChange={(pairs) => {
                    markPending()
                    setAnswers((prev) => ({ ...prev, [current.id]: pairs }))
                  }}
                />
              </div>
            ) : current.type === 'cloze' ? (
              <div className="mt-5">
                <ClozeInput
                  stem={current.stem}
                  options={current.options}
                  selected={answers[current.id] ?? []}
                  blanks={blankAnswers[current.id] ?? []}
                  onChange={(patch) => {
                    markPending()
                    if (patch.selected) setAnswers((prev) => ({ ...prev, [current.id]: patch.selected! }))
                    if (patch.blanks) setBlankAnswers((prev) => ({ ...prev, [current.id]: patch.blanks! }))
                  }}
                />
              </div>
            ) : current.type === 'ordering' ? (
              <div className="mt-5">
                <OrderingInput
                  options={current.options}
                  value={answers[current.id] ?? []}
                  onChange={(keys) => {
                    markPending()
                    markTouched(current.id)
                    setAnswers((prev) => ({ ...prev, [current.id]: keys }))
                  }}
                />
              </div>
            ) : (
              <div className="mt-5 space-y-2.5">
                {current.options.map((option) => {
                  const selected = answers[current.id]?.includes(option.key)
                  return (
                    <button
                      key={option.key}
                      onClick={() => setAnswer(current.id, option.key, current.type === 'multi')}
                      className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left text-sm transition ${
                        selected ? 'border-brand-500 bg-brand-50 text-brand-800' : 'border-ink-200 hover:border-ink-300'
                      }`}
                    >
                      <span
                        className={`grid h-6 w-6 shrink-0 place-items-center rounded-md text-xs font-bold ${
                          selected ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-600'
                        }`}
                      >
                        {option.key}
                      </span>
                      <span className="leading-relaxed">{option.text}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-ink-100 px-5 py-3">
            <Button variant="ghost" disabled={index === 0} onClick={() => setIndex((i) => Math.max(0, i - 1))}>
              <ChevronLeft size={16} /> {t('common.back')}
            </Button>
            <Button
              disabled={index >= items.length - 1}
              onClick={() => {
                save()
                setIndex((i) => Math.min(items.length - 1, i + 1))
              }}
            >
              {t('common.next')} <ChevronRight size={16} />
            </Button>
          </div>
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-ink-200 bg-white p-4">
            <p className="mb-3 text-xs font-bold uppercase tracking-wide text-ink-500">
              {t('student.answered')}: {answeredCount}/{items.length}
            </p>
            <div className="grid grid-cols-6 gap-1.5">
              {items.map((item, i) => {
                const done = isAnswered(item)
                return (
                  <button
                    key={item.id}
                    onClick={() => setIndex(i)}
                    className={`grid h-8 place-items-center rounded-md text-xs font-semibold ${
                      i === index
                        ? 'bg-ink-900 text-white'
                        : flags[item.id]
                          ? 'bg-amber-100 text-amber-700'
                          : done
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-ink-100 text-ink-500'
                    }`}
                  >
                    {i + 1}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-ink-200 bg-white p-4 text-xs text-ink-500">
            <p className="font-semibold text-ink-700">{t('student.examRules')}</p>
            <p className="mt-2 leading-relaxed">{t('student.ruleTab')}</p>
            <p className="mt-2 leading-relaxed">{t('student.ruleAuto')}</p>
          </div>
        </aside>
      </main>

      <Modal
        open={confirmSubmit}
        onClose={() => setConfirmSubmit(false)}
        title={t('student.submitExam')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmSubmit(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" disabled={submitting} onClick={() => submit(false)}>
              {submitting ? t('common.loading') : t('student.submitExam')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-600">{t('student.submitConfirm')}</p>
        <div className="mt-4 rounded-xl bg-ink-50 p-3 text-xs text-ink-500">
          {t('student.answered')}: <strong>{answeredCount}</strong> / {items.length} · {t('student.integrity')}:{' '}
          <strong>{integrity}</strong>
        </div>
      </Modal>
    </div>
  )
}
