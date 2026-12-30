/**
 * Identitas perangkat peramban untuk kebijakan "kunci perangkat".
 * Disimpan di localStorage agar stabil antar sesi pada peramban yang sama.
 */
const KEY = 'toeflynk:device-fp'

export function getDeviceFingerprint(): string {
  try {
    const existing = localStorage.getItem(KEY)
    if (existing && existing.length >= 8) return existing
    const random =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
    const fp = `fp_${random.replace(/-/g, '').slice(0, 24)}`
    localStorage.setItem(KEY, fp)
    return fp
  } catch {
    // localStorage tidak tersedia (mode privat ketat) — pakai fingerprint sesi sementara.
    return `fp_session_${Math.random().toString(36).slice(2, 14)}`
  }
}
