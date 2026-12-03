import { Check, Copy, ExternalLink, QrCode } from 'lucide-react'
import { useState } from 'react'
import { idr, dateTime } from '../lib/format'

export interface PaymentInstructionData {
  method: string
  label: string
  amountIdr: number
  expiresAt?: string | null
  code?: string | null
  deeplink?: string | null
  steps: string[]
}

/**
 * Halaman instruksi pembayaran milik kita sendiri, dipakai untuk transaksi
 * Core API (VA / QRIS / e-wallet).
 *
 * Ini alasan metode ini ada: Snap menampilkan nama merchant akun Midtrans,
 * sedangkan di sini nama dan warna tenant yang tampil — yang diharapkan pembeli
 * dari platform white-label.
 */
export function PaymentInstructions({
  instructions,
  brand,
  brandColor = '#1d4ed8',
  invoiceNo,
}: {
  instructions: PaymentInstructionData
  brand: string
  brandColor?: string
  invoiceNo?: string
}) {
  const [copied, setCopied] = useState(false)
  const isQr = instructions.method === 'qris' || instructions.method === 'gopay'
  const qrUrl = isQr && instructions.code?.startsWith('http') ? instructions.code : null
  const vaNumber = !isQr ? instructions.code : null

  const copy = async () => {
    if (!vaNumber) return
    try {
      await navigator.clipboard.writeText(vaNumber)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard bisa ditolak di context non-secure; nomor tetap bisa dipilih manual.
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-ink-200">
      <div className="h-1.5" style={{ backgroundColor: brandColor }} />
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">{brand}</p>
            <h2 className="mt-1 text-base font-extrabold text-ink-900">{instructions.label}</h2>
          </div>
          <span className="shrink-0 text-right">
            <span className="block text-lg font-extrabold text-ink-900">{idr(instructions.amountIdr)}</span>
            {invoiceNo ? <span className="block text-[10px] text-ink-400">{invoiceNo}</span> : null}
          </span>
        </div>

        {qrUrl ? (
          <div className="mt-5 flex justify-center">
            <div className="rounded-xl border border-ink-200 bg-white p-3">
              <img src={qrUrl} alt={`Kode QR ${instructions.label}`} className="h-48 w-48 object-contain" />
            </div>
          </div>
        ) : null}

        {vaNumber ? (
          <div className="mt-5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">Nomor virtual account</p>
            <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-dashed border-ink-300 bg-ink-50 px-3 py-2.5">
              <code className="select-all text-sm font-bold tracking-wide text-ink-900">{vaNumber}</code>
              <button
                type="button"
                onClick={copy}
                className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-brand-600 hover:bg-brand-50"
                aria-label="Salin nomor virtual account"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Tersalin' : 'Salin'}
              </button>
            </div>
          </div>
        ) : null}

        {instructions.deeplink ? (
          <a
            href={instructions.deeplink}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary mt-5 w-full"
          >
            {isQr ? <QrCode size={15} /> : <ExternalLink size={15} />}
            Buka aplikasi pembayaran
          </a>
        ) : null}

        <ol className="mt-5 space-y-2 border-t border-ink-100 pt-4">
          {instructions.steps.map((step, index) => (
            <li key={step} className="flex items-start gap-2.5 text-xs text-ink-600">
              <span
                className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white"
                style={{ backgroundColor: brandColor }}
              >
                {index + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>

        <p className="mt-4 border-t border-ink-100 pt-3 text-[11px] text-ink-400">
          {instructions.expiresAt
            ? `Bayar sebelum ${dateTime(instructions.expiresAt)}. `
            : ''}
          Setelah membayar, tekan tombol konfirmasi — akses akan aktif otomatis.
        </p>
      </div>
    </div>
  )
}
