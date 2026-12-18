/**
 * Notifikasi WhatsApp lewat gateway HTTP generik.
 *
 * Kontrak gateway: POST JSON `{ target, message }` dengan header
 * `Authorization: Bearer <token>`; respons 2xx dianggap terkirim. Bila URL/token
 * kosong, pesan hanya ditulis ke log server (mode demo) — tidak pernah melempar
 * error ke alur utama.
 */
import { config } from '../config'

export type WhatsAppProvider = 'console' | 'gateway'

export function whatsappProvider(): WhatsAppProvider {
  if (config.whatsapp.provider === 'console') return 'console'
  if (config.whatsapp.provider === 'gateway') return 'gateway'
  return config.whatsapp.gatewayUrl && config.whatsapp.gatewayToken ? 'gateway' : 'console'
}

/** Normalisasi nomor Indonesia ke format 62xxxxxxxxxx. Null bila tidak valid. */
export function normalizePhone(raw?: string | null): string | null {
  if (!raw) return null
  let digits = raw.replace(/\D/g, '')
  if (!digits) return null
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
  else if (digits.startsWith('8')) digits = `62${digits}`
  if (digits.length < 9 || digits.length > 15) return null
  return digits
}

export function orderReminderWhatsApp(params: {
  name: string
  brand: string
  packageName: string
  invoiceNo: string
  amountLabel: string
  expiresAt: string
  url: string
}) {
  return `Halo ${params.name}, pesanan ${params.packageName} (${params.invoiceNo}) di ${params.brand} belum dibayar. Total ${params.amountLabel}, batas pembayaran ${params.expiresAt}. Lanjutkan pembayaran: ${params.url}`
}

export async function sendWhatsApp(message: {
  to: string
  text: string
}): Promise<{ ok: boolean; provider: WhatsAppProvider; error?: string }> {
  const provider = whatsappProvider()
  const target = normalizePhone(message.to)
  if (!target) return { ok: false, provider, error: 'nomor WhatsApp tidak valid' }

  try {
    if (provider === 'gateway') {
      const response = await fetch(config.whatsapp.gatewayUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.whatsapp.gatewayToken}`,
        },
        body: JSON.stringify({ target, message: message.text }),
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) {
        const detail = await response.text().catch(() => '')
        throw new Error(`Gateway ${response.status}: ${detail.slice(0, 200)}`)
      }
    } else {
      console.log(`\n[whatsapp:console] → ${target}\n  ${message.text}\n`)
    }
    return { ok: true, provider }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    console.error(`[whatsapp:${provider}] gagal kirim ke ${target}:`, detail)
    return { ok: false, provider, error: detail }
  }
}

/** Fire-and-forget: notifikasi WA tidak boleh memblokir atau menggagalkan alur. */
export function sendWhatsAppSafe(message: { to: string; text: string }) {
  void sendWhatsApp(message).catch(() => {})
}
