import { ArrowLeft, BookOpen, Check, Copy, KeyRound, Webhook } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTr } from '../../lib/i18n'

function CodeBlock({ code, title }: { code: string; title?: string }) {
  const tr = useTr()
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
            {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? tr('Tersalin', 'Copied') : tr('Salin', 'Copy')}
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
  const tr = useTr()
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://toeflynk.id'
  const base = `${origin}/api/integrations/v1`

  const sections = [
    { id: 'ringkasan', label: tr('Ringkasan & autentikasi', 'Overview & authentication') },
    { id: 'endpoint', label: 'Endpoint' },
    { id: 'webhook', label: 'Webhook' },
    { id: 'error', label: tr('Error & rate limit', 'Errors & rate limits') },
  ]

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-4">
          <Link to="/" className="flex items-center gap-2 text-sm font-semibold text-ink-600 hover:text-ink-900">
            <ArrowLeft size={16} /> Toeflynk
          </Link>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">{tr('Dokumentasi API', 'API documentation')} · v1</span>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-5 py-8 lg:grid lg:grid-cols-[220px_1fr] lg:gap-8">
        <aside className="mb-6 lg:sticky lg:top-6 lg:mb-0 lg:h-fit">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-400">
            <BookOpen size={13} /> {tr('Daftar isi', 'Contents')}
          </p>
          <nav className="flex flex-wrap gap-1 lg:flex-col">
            {sections.map((section) => (
              <a key={section.id} href={`#${section.id}`} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-ink-600 hover:bg-white hover:text-brand-700">
                {section.label}
              </a>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 space-y-10">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-600">{tr('Integrasi', 'Integration')}</p>
            <h1 className="mt-2 text-3xl font-extrabold">{tr('API Publik & Webhook Toeflynk', 'Toeflynk Public API & Webhooks')}</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
              {tr(
                'Hubungkan sistem Anda (CRM, LMS, atau spreadsheet) dengan data tenant: pesanan, sesi ujian, paket, dan peserta. Semua permintaan dibatasi otomatis ke tenant pemilik API key.',
                'Connect your systems (CRM, LMS, or spreadsheets) with tenant data: orders, exam sessions, packages, and students. Every request is automatically scoped to the tenant that owns the API key.',
              )}
            </p>
          </div>

          <section id="ringkasan" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-extrabold">{tr('Ringkasan & autentikasi', 'Overview & authentication')}</h2>
            <div className="card space-y-4 p-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">Base URL</p>
                <CodeBlock code={base} title="Base URL" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">{tr('Header autentikasi', 'Authentication header')}</p>
                <p className="mt-1 text-sm text-ink-600">
                  {tr(
                    'Buat API key di menu Integrasi API pada dasbor reseller. Key hanya ditampilkan sekali saat dibuat; server menyimpan hash-nya saja. Kirim di setiap permintaan:',
                    'Create an API key in the Integrations menu of the reseller dashboard. The key is shown only once; the server stores only its hash. Send it with every request:',
                  )}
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
                        <th className="py-2">{tr('Izin', 'Permission')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100">
                      <tr><td className="py-2 pr-4 font-mono font-semibold">orders:read</td><td className="py-2 text-ink-600">{tr('Daftar pesanan terbaru', 'Latest orders')}</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">attempts:read</td><td className="py-2 text-ink-600">{tr('Daftar sesi ujian peserta', 'Student exam sessions')}</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">packages:read</td><td className="py-2 text-ink-600">{tr('Daftar paket tenant', 'Tenant packages')}</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">students:read</td><td className="py-2 text-ink-600">{tr('Daftar peserta tenant', 'Tenant students')}</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">*</td><td className="py-2 text-ink-600">{tr('Semua scope di atas', 'All scopes above')}</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </section>

          <section id="endpoint" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-extrabold">Endpoint</h2>
            <p className="text-sm text-ink-500">
              {tr('Semua endpoint memakai metode', 'All endpoints use')} <code className="rounded bg-ink-100 px-1">GET</code>{' '}
              {tr('dan mengembalikan JSON maksimal 100 baris terbaru.', 'and return JSON with at most the latest 100 rows.')}
            </p>

            <div className="card space-y-4 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <MethodBadge method="GET" />
                <code className="text-sm font-bold">/orders</code>
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">orders:read</span>
              </div>
              <p className="text-sm text-ink-600">{tr('Pesanan terbaru tenant, diurutkan dari yang paling baru.', 'Latest tenant orders, newest first.')}</p>
              <CodeBlock title={tr('Contoh permintaan', 'Example request')} code={`curl -H "X-API-Key: tfk_..." \\\n  ${base}/orders`} />
              <CodeBlock
                title={tr('Contoh respons 200', 'Example 200 response')}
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
              <p className="text-sm text-ink-600">{tr('Sesi ujian peserta terbaru beserta skor, integritas, dan status flag.', 'Latest student exam sessions with scores, integrity, and flag status.')}</p>
              <CodeBlock
                title={tr('Contoh respons 200', 'Example 200 response')}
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
              <p className="text-sm text-ink-600">{tr('Paket yang dijual tenant.', 'Packages sold by the tenant.')}</p>
              <CodeBlock
                title={tr('Contoh respons 200', 'Example 200 response')}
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
              <p className="text-sm text-ink-600">{tr('Anggota tenant beserta nama dan email.', 'Tenant members with name and email.')}</p>
              <CodeBlock
                title={tr('Contoh respons 200', 'Example 200 response')}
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
                {tr('Tambahkan URL endpoint di menu', 'Add an endpoint URL in')} <b>{tr('Integrasi API → Webhook', 'Integrations → Webhooks')}</b>{' '}
                {tr('dan pilih event yang diinginkan. Toeflynk mengirim', 'and pick the events you want. Toeflynk sends a')}{' '}
                <code className="mx-1 rounded bg-ink-100 px-1">POST</code> {tr('dengan body JSON:', 'with a JSON body:')}
              </p>
              <CodeBlock
                title={tr('Struktur payload', 'Payload structure')}
                code={`{
  "event": "order.paid",
  "createdAt": "2026-12-17T09:20:00.000Z",
  "data": { "orderId": "ord_...", "invoiceNo": "INV-20261217-ABC123", "amountIdr": 75000, "paidAt": "..." }
}`}
              />
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">{tr('Event yang tersedia', 'Available events')}</p>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-ink-200 text-[10px] uppercase tracking-wide text-ink-400">
                        <th className="py-2 pr-4">Event</th>
                        <th className="py-2">{tr('Kapan dikirim', 'When it is sent')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100">
                      <tr><td className="py-2 pr-4 font-mono font-semibold">order.paid</td><td className="py-2 text-ink-600">{tr('Pesanan lunas dan entitlement aktif (orderId, invoiceNo, amountIdr, paidAt)', 'Order paid and entitlement activated (orderId, invoiceNo, amountIdr, paidAt)')}</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">attempt.flagged</td><td className="py-2 text-ink-600">{tr('Attempt mencapai batas pelanggaran dan dikumpulkan otomatis (attemptId, examId, userId, majors, minors, integrityScore)', 'Attempt hit the violation limit and was auto-submitted (attemptId, examId, userId, majors, minors, integrityScore)')}</td></tr>
                      <tr><td className="py-2 pr-4 font-mono font-semibold">certificate.issued</td><td className="py-2 text-ink-600">{tr('Sertifikat baru terbit (certificateId, serial, attemptId, holderName, examTitle, scoreLabel, verifyUrl)', 'A new certificate was issued (certificateId, serial, attemptId, holderName, examTitle, scoreLabel, verifyUrl)')}</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">{tr('Header permintaan', 'Request headers')}</p>
                <CodeBlock
                  title="Headers"
                  code={`Content-Type: application/json
X-Toeflynk-Event: order.paid
X-Toeflynk-Timestamp: 1797499490
X-Toeflynk-Signature: <hmac-sha256 hex>`}
                />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink-400">{tr('Verifikasi tanda tangan', 'Signature verification')}</p>
                <p className="mt-1 text-sm text-ink-600">
                  {tr('Tanda tangan adalah HMAC-SHA256 (hex) dari', 'The signature is HMAC-SHA256 (hex) of')}{' '}
                  <code className="rounded bg-ink-100 px-1">{'`${timestamp}.${rawBody}`'}</code>{' '}
                  {tr('memakai secret endpoint. Tolak permintaan yang selisih timestamp-nya lebih dari 5 menit.', 'using the endpoint secret. Reject requests whose timestamp differs by more than 5 minutes.')}
                </p>
                <CodeBlock
                  title={tr('Contoh verifikasi (Node.js / Bun)', 'Verification example (Node.js / Bun)')}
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
                <p className="font-semibold text-ink-800">{tr('Pengiriman ulang', 'Retries')}</p>
                <p className="mt-1">
                  {tr(
                    'Respons non-2xx atau timeout 10 detik dianggap gagal. Toeflynk mencoba ulang otomatis hingga 5 kali dengan jeda sekitar 1 menit. Riwayat pengiriman dan tombol uji kirim tersedia di menu Integrasi API.',
                    'A non-2xx response or 10-second timeout counts as a failure. Toeflynk retries automatically up to 5 times about 1 minute apart. Delivery history and a test-send button are available in the Integrations menu.',
                  )}
                </p>
              </div>
            </div>
          </section>

          <section id="error" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-extrabold">{tr('Error & rate limit', 'Errors & rate limits')}</h2>
            <div className="card space-y-4 p-5">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-ink-200 text-[10px] uppercase tracking-wide text-ink-400">
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2">{tr('Arti', 'Meaning')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    <tr><td className="py-2 pr-4 font-mono font-semibold">401</td><td className="py-2 text-ink-600">{tr('Header X-API-Key tidak dikirim', 'X-API-Key header not provided')}</td></tr>
                    <tr><td className="py-2 pr-4 font-mono font-semibold">403</td><td className="py-2 text-ink-600">{tr('API key tidak valid/dicabut, tenant nonaktif, atau scope tidak mencukupi', 'Invalid/revoked API key, inactive tenant, or insufficient scope')}</td></tr>
                    <tr><td className="py-2 pr-4 font-mono font-semibold">429</td><td className="py-2 text-ink-600">{tr('Melewati batas permintaan — cek header Retry-After', 'Rate limit exceeded — check the Retry-After header')}</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="rounded-xl bg-ink-50 p-4 text-xs leading-relaxed text-ink-600">
                <p className="font-semibold text-ink-800">{tr('Header rate limit', 'Rate limit headers')}</p>
                <p className="mt-1">
                  {tr(
                    'Setiap respons menyertakan X-RateLimit-Limit, X-RateLimit-Remaining, dan X-RateLimit-Reset. Anggaran default 60 permintaan per 15 menit per IP untuk endpoint integrasi.',
                    'Every response includes X-RateLimit-Limit, X-RateLimit-Remaining, and X-RateLimit-Reset. The default budget is 60 requests per 15 minutes per IP for integration endpoints.',
                  )}
                </p>
              </div>
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-3 border-t border-ink-200 pt-6 text-sm">
            <Link to="/login" className="btn-primary">
              <KeyRound size={15} /> {tr('Masuk untuk membuat API key', 'Sign in to create an API key')}
            </Link>
            <span className="text-xs text-ink-400">{tr('API key dikelola di dasbor reseller → Integrasi API.', 'API keys are managed in the reseller dashboard → Integrations.')}</span>
          </div>
        </main>
      </div>
    </div>
  )
}
