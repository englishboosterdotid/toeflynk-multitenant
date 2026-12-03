import { useQuery } from '@tanstack/react-query'
import { api } from './api'

export interface PaymentConfig {
  provider: string
  snap: { clientKey: string; scriptUrl: string } | null
}

/** Konfigurasi pembayaran (client key + URL snap.js). Client key memang publik. */
export function usePaymentConfig(slug: string) {
  return useQuery({
    queryKey: ['payment-config', slug],
    queryFn: () => api.get<PaymentConfig>(`/api/t/${slug}/checkout/config`),
    enabled: Boolean(slug),
    staleTime: 5 * 60_000,
  })
}

let loader: Promise<void> | null = null

/** Muat snap.js sekali saja per halaman, lalu pakai ulang. */
export function loadSnap(scriptUrl: string, clientKey: string) {
  if (loader) return loader
  loader = new Promise<void>((resolve, reject) => {
    if ((window as any).snap) return resolve()
    const script = document.createElement('script')
    script.src = scriptUrl
    script.async = true
    script.dataset.clientKey = clientKey
    script.onload = () => resolve()
    script.onerror = () => {
      loader = null
      reject(new Error('Gagal memuat halaman pembayaran'))
    }
    document.body.appendChild(script)
  })
  return loader
}

export interface SnapCallbacks {
  onSuccess?: () => void
  onPending?: () => void
  onError?: () => void
  onClose?: () => void
}

/**
 * Render UI Snap ke dalam elemen `embedId`. Elemen itu harus sudah ada di DOM
 * sebelum fungsi ini dipanggil.
 */
export function embedSnap(token: string, embedId: string, callbacks: SnapCallbacks = {}) {
  const snap = (window as any).snap
  if (!snap?.embed) throw new Error('Snap tidak tersedia')
  snap.embed(token, { embedId, ...callbacks })
}
