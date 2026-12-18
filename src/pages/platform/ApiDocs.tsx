import { ArrowLeft, BookOpen, Check, Copy, KeyRound, Webhook } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

function CodeBlock({ code, title }: { code: string; title?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="overflow-hidden rounded-xl border border-ink-800 bg-ink-900">
      {title ? (
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-white/50">
          {title}
          <button
            type="button"
            className="inline-flex items-center gap-1 text-white/50 hover:text-white"
            onClick={() => {
              void navigator.clipboard.writeText(code)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Tersalin' : 'Salin'}
          </button>
        </div>
      ) : null}
      <pre className="overflow-x-auto px-4 py-3 text-[11px] leading-relaxed text-ink-100">
        <code>{code}</code>
      </pre>
    </div>
  )
}

function MethodBadge({ method }: { method: string }) {
  return (
    <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-700">{method}</span>
  )
}

export default function ApiDocs() {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://toeflynk.id'
  const base = `${origin}/api/integrations/v1`

  const sections = [
    { id: 'ringkasan', label: 'Ringkasan & autentikasi' },
    { id: 'endpoint', label: 'Endpoint' },
    { id: 'webhook', label: 'Webhook' },
    { id: 'error', label: 'Error & rate limit' },
  ]

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-4">
          <Link to="/" className="flex items-center gap-2 text-sm font-semibold text-ink-600 hover:text-ink-900">
            <ArrowLeft size={16} /> Toeflynk
          </Link>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Dokumentasi API · v1</span>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-5 py-8 lg:grid lg:grid-cols-[220px_1fr] lg:gap-8">
        <aside className="mb-6 lg:sticky lg:top-6 lg:mb-0 lg:h-fit">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-400">
            <BookOpen size={13} /> Daftar isi
          </p>
          <nav className="flex flex-wrap gap-1 lg:flex-col">
            {sections.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-ink-600 hover:bg-white hover:text-brand-700"
              >
                {section.label}
              </a>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 space-y-10">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-600">Integrasi</p>
            <h1 className="mt-2 text-3xl font-extrabold">API Publik &amp; Webhook Toeflynk</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
              Hubungkan sistem Anda (CRM, LMS, atau spreadsheet) dengan data tenant: pesanan, sesi ujian, paket, dan peserta.
              Semua permintaan dibatasi otomatis ke tenant pemilik API key.
            </p>
          </div>

          <section id="ringkasan" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-extrabold">Ringkasan &amp; autentikasi</h2>
            <div className="card space-y-4 p-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">Base URL</p>
                <CodeBlock code={base} title="Base URL" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">Header autentikasi</p>
                <p className="mt-1 text-sm text-ink-600">
                  Buat API key di menu <b>Integrasi API</b> pada dasbor reseller. Key hanya ditampilkan sekali saat dibuat; server
                  menyimpan hash-nya saja. Kirim di setiap permintaan:
                </p>
                <CodeBlock code={`X-API-Key: tfk_xxxxxxxxxxxxxxxxxxxxxxxx`} title="Header" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">Scope</p>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-ink-200 text-[10px] uppercase tracking-wide text-ink-400">
                        <th className="py-2 pr-4">Scope</th>
                        <th className="py-2">Izin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100">
                      <tr><td className="py-2 pr-4 font-mono font-semibold">orders:read</td><td className="py-2 text-ink-600">Daftar pesanan terbaru</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">attempts:read</td><td className="py-2 text-ink-600">Daftar sesi ujian peserta</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">packages:read</td><td className="py-2 text-ink-600">Daftar paket tenant</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">students:read</td><td className="py-2 text-ink-600">Daftar peserta tenant</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">*</td><td className="py-2 text-ink-600">Semua scope di atas</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </section>

          <section id="endpoint" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-extrabold">Endpoint</h2>
            <p className="text-sm text-ink-500">Semua endpoint memakai metode <code className="rounded bg-ink-100 px-1">GET</code> dan mengembalikan JSON maksimal 100 baris terbaru.</p>

            <div className="card space-y-4 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <MethodBadge method="GET" />
                <code className="text-sm font-bold">/orders</code>
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">orders:read</span>
              </div>
              <p className="text-sm text-ink-600">Pesanan terbaru tenant, diurutkan dari yang paling baru.</p>
              <CodeBlock
                title="Contoh permintaan"
                code={`curl -H "X-API-Key: tfk_..." \\\n  ${base}/orders`}
              />
              <CodeBlock
                title="Contoh respons 200"
                code={`{
  "orders": [
    {
      "id": "ord_...",
      "invoiceNo": "INV-20261217-ABC123",
      "amountIdr": 75000,
      "discountIdr": 0,
      "status": "fulfilled",
      "promoCode": null,
      "paidAt": "2026-12-17T09:20:00.000Z",
      "createdAt": "2026-12-17T08:55:00.000Z"
    }
  ]
}`}
              />
            </div>

            <div className="card space-y-4 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <MethodBadge method="GET" />
                <code className="text-sm font-bold">/attempts</code>
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">attempts:read</span>
              </div>
              <p className="text-sm text-ink-600">Sesi ujian peserta terbaru beserta skor, integritas, dan status flag.</p>
              <CodeBlock
                title="Contoh respons 200"
                code={`{
  "attempts": [
    {
      "id": "att_...",
      "status": "graded",
      "totalScore": 520,
      "band": null,
      "flagged": false,
      "integrityScore": 96,
      "startedAt": "2026-12-17T08:00:00.000Z",
      "submittedAt": "2026-12-17T09:10:00.000Z"
    }
  ]
}`}
              />
            </div>

            <div className="card space-y-4 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <MethodBadge method="GET" />
                <code className="text-sm font-bold">/packages</code>
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">packages:read</span>
              </div>
              <p className="text-sm text-ink-600">Paket yang dijual tenant.</p>
              <CodeBlock
                title="Contoh respons 200"
                code={`{
  "packages": [
    {
      "id": "pkg_...",
      "name": "TOEFL ITP — 1 Percobaan",
      "priceIdr": 75000,
      "durationDays": 30,
      "attemptLimit": 1,
      "isActive": true
    }
  ]
}`}
              />
            </div>

            <div className="card space-y-4 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <MethodBadge method="GET" />
                <code className="text-sm font-bold">/students</code>
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">students:read</span>
              </div>
              <p className="text-sm text-ink-600">Anggota tenant beserta nama dan email.</p>
              <CodeBlock
                title="Contoh respons 200"
                code={`{
  "students": [
    {
      "id": "usr_...",
      "name": "Ayu Lestari",
      "email": "siswa1@lpkcerdas.id",
      "createdAt": "2026-12-03T09:00:00.000Z"
    }
  ]
}`}
              />
            </div>
          </section>

          <section id="webhook" className="scroll-mt-6 space-y-4">
            <h2 className="flex items-center gap-2 text-xl font-extrabold">
              <Webhook size={20} className="text-brand-600" /> Webhook
            </h2>
            <div className="card space-y-4 p-5">
              <p className="text-sm text-ink-600">
                Tambahkan URL endpoint di menu <b>Integrasi API → Webhook</b> dan pilih event yang diinginkan. Toeflynk mengirim
                <code className="mx-1 rounded bg-ink-100 px-1">POST</code> dengan body JSON:
              </p>
              <CodeBlock
                title="Struktur payload"
                code={`{
  "event": "order.paid",
  "createdAt": "2026-12-17T09:20:00.000Z",
  "data": { "orderId": "ord_...", "invoiceNo": "INV-20261217-ABC123", "amountIdr": 75000, "paidAt": "..." }
}`}
              />
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">Event yang tersedia</p>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-ink-200 text-[10px] uppercase tracking-wide text-ink-400">
                        <th className="py-2 pr-4">Event</th>
                        <th className="py-2">Kapan dikirim</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100">
                      <tr><td className="py-2 pr-4 font-mono font-semibold">order.paid</td><td className="py-2 text-ink-600">Pesanan lunas dan entitlement aktif (orderId, invoiceNo, amountIdr, paidAt)</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">attempt.flagged</td><td className="py-2 text-ink-600">Attempt mencapai batas pelanggaran dan dikumpulkan otomatis (attemptId, examId, userId, majors, minors, integrityScore)</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">certificate.issued</td><td className="py-2 text-ink-600">Sertifikat baru terbit (certificateId, serial, attemptId, holderName, examTitle, scoreLabel, verifyUrl)</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">Header permintaan</p>
                <CodeBlock
                  title="Headers"
                  code={`Content-Type: application/json
X-Toeflynk-Event: order.paid
X-Toeflynk-Timestamp: 1797499490
X-Toeflynk-Signature: <hmac-sha256 hex>`}
                />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">Verifikasi tanda tangan</p>
                <p className="mt-1 text-sm text-ink-600">
                  Tanda tangan adalah HMAC-SHA256 (hex) dari <code className="rounded bg-ink-100 px-1">{'`${timestamp}.${rawBody}`'}</code>{' '}
                  memakai secret endpoint. Tolak permintaan yang selisih timestamp-nya lebih dari 5 menit.
                </p>
                <CodeBlock
                  title="Contoh verifikasi (Node.js / Bun)"
                  code={`import { createHmac, timingSafeEqual } from 'node:crypto'

export function verifyToeflynkWebhook(rawBody, headers, secret) {
  const timestamp = headers['x-toeflynk-timestamp']
  const signature = headers['x-toeflynk-signature']
  if (!timestamp || !signature) return false
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false

  const expected = createHmac('sha256', secret)
    .update(\`\${timestamp}.\${rawBody}\`)
    .digest('hex')

  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}`}
                />
              </div>
              <div className="rounded-xl bg-ink-50 p-4 text-xs leading-relaxed text-ink-600">
                <p className="font-semibold text-ink-800">Pengiriman ulang</p>
                <p className="mt-1">
                  Respons non-2xx atau timeout 10 detik dianggap gagal. Toeflynk mencoba ulang otomatis hingga 5 kali dengan jeda
                  sekitar 1 menit. Riwayat pengiriman dan tombol uji kirim tersedia di menu Integrasi API.
                </p>
              </div>
            </div>
          </section>

          <section id="error" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-extrabold">Error &amp; rate limit</h2>
            <div className="card space-y-4 p-5">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-ink-200 text-[10px] uppercase tracking-wide text-ink-400">
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2">Arti</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    <tr><td className="py-2 pr-4 font-mono font-semibold">401</td><td className="py-2 text-ink-600">Header <code>X-API-Key</code> tidak dikirim</td></tr>
                    <tr><td className="py-2 pr-4 font-mono font-semibold">403</td><td className="py-2 text-ink-600">API key tidak valid/dicabut, tenant nonaktif, atau scope tidak mencukupi</td></tr>
                    <tr><td className="py-2 pr-4 font-mono font-semibold">429</td><td className="py-2 text-ink-600">Melewati batas permintaan — cek header <code>Retry-After</code></td></tr>
                  </tbody>
                </table>
              </div>
              <div className="rounded-xl bg-ink-50 p-4 text-xs leading-relaxed text-ink-600">
                <p className="font-semibold text-ink-800">Header rate limit</p>
                <p className="mt-1">
                  Setiap respons menyertakan <code>X-RateLimit-Limit</code>, <code>X-RateLimit-Remaining</code>, dan{' '}
                  <code>X-RateLimit-Reset</code>. Anggaran default 60 permintaan per 15 menit per IP untuk endpoint integrasi.
                </p>
              </div>
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-3 border-t border-ink-200 pt-6 text-sm">
            <Link to="/login" className="btn-primary">
              <KeyRound size={15} /> Masuk untuk membuat API key
            </Link>
            <span className="text-xs text-ink-400">API key dikelola di dasbor reseller → Integrasi API.</span>
          </div>
        </main>
      </div>
    </div>
  )
}
