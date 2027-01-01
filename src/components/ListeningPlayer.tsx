import { Play, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useI18n } from '../lib/i18n'

interface Props {
  audioUrl?: string | null
  transcript?: string | null
  /** Mode ujian: audio hanya boleh diputar satu kali. */
  once?: boolean
  played?: boolean
  onPlayed?: () => void
  autoPlay?: boolean
  className?: string
}

export function speechSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

/** Bacakan teks dengan suara Inggris bawaan browser (fallback bila belum ada berkas audio). */
export function speakText(text: string, opts: { rate?: number; onEnd?: () => void } = {}) {
  if (!speechSupported()) return false
  window.speechSynthesis.cancel()
  const utter = new SpeechSynthesisUtterance(text)
  const voices = window.speechSynthesis.getVoices()
  const voice = voices.find((v) => /^en[-_](US|GB)/i.test(v.lang)) ?? voices.find((v) => /^en/i.test(v.lang))
  if (voice) utter.voice = voice
  utter.lang = voice?.lang ?? 'en-US'
  utter.rate = opts.rate ?? 0.92
  if (opts.onEnd) utter.onend = opts.onEnd
  window.speechSynthesis.speak(utter)
  return true
}

/**
 * Pemutar audio soal listening: memakai berkas `audioUrl` bila tersedia,
 * atau text-to-speech browser dari `extra.transcript` sebagai fallback.
 */
export function ListeningPlayer({ audioUrl, transcript, once = false, played = false, onPlayed, autoPlay = false, className = '' }: Props) {
  const { t } = useI18n()
  const [localPlayed, setLocalPlayed] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const supported = speechSupported()

  useEffect(() => {
    if (!speaking) return
    const timer = window.setInterval(() => {
      if (!window.speechSynthesis.speaking) setSpeaking(false)
    }, 300)
    return () => window.clearInterval(timer)
  }, [speaking])

  useEffect(
    () => () => {
      if (supported) window.speechSynthesis.cancel()
    },
    [supported],
  )

  const done = played || localPlayed
  const markDone = () => {
    setLocalPlayed(true)
    onPlayed?.()
  }

  if (audioUrl) {
    if (once && done) {
      return (
        <p className={`flex items-center gap-2 text-xs font-semibold text-ink-400 ${className}`}>
          <VolumeX size={14} /> {t('listening.played')}
        </p>
      )
    }
    return (
      <div className={className}>
        <audio
          controls
          autoPlay={autoPlay}
          controlsList={once ? 'nodownload noplaybackrate' : undefined}
          className="w-full"
          src={audioUrl}
          onEnded={markDone}
        />
        {!once ? <p className="mt-1 text-xs text-ink-400">{t('listening.hint')}</p> : null}
      </div>
    )
  }

  if (!transcript) return null

  if (!supported) {
    return (
      <div className={`rounded-xl border border-ink-200 bg-ink-50 p-3 ${className}`}>
        <p className="text-xs text-ink-500">{t('listening.unsupported')}</p>
        <p className="mt-1 text-sm font-medium text-ink-800">{transcript}</p>
      </div>
    )
  }

  const speak = () => {
    if (once && done) return
    if (once) markDone()
    setSpeaking(true)
    const ok = speakText(transcript, {
      onEnd: () => setSpeaking(false),
      rate: 0.92,
    })
    if (!ok) setSpeaking(false)
  }

  return (
    <div className={`rounded-xl border border-ink-200 bg-ink-50 p-3 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={speak}
          disabled={once && done}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
        >
          {speaking ? <Volume2 size={14} /> : <Play size={14} />}
          {speaking ? t('listening.playing') : done && !once ? t('listening.replay') : t('listening.play')}
        </button>
        {once && done ? (
          <span className="text-xs font-semibold text-ink-400">{t('listening.played')}</span>
        ) : (
          <span className="text-xs text-ink-400">{t('listening.hint')}</span>
        )}
      </div>
    </div>
  )
}
