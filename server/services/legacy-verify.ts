/**
 * Kompatibilitas tautan verifikasi Toeflynk lama (`/verify/<ExamResult.id>`).
 *
 * Aplikasi lama (Next.js + Prisma) mencetak QR/tautan verifikasi dengan id
 * `ExamResult` sebagai kode. Setelah cutover, tautan itu ditangani rute
 * `/verify/:id` di aplikasi baru: bila hasil lama punya sertifikat di
 * `legacy_verify_links.verify_code`, pengunjung diarahkan ke `/v/<verify_code>`;
 * bila tidak, ditampilkan halaman arsip hasil ujian.
 */

export interface LegacyVerifyLinkRow {
  oldResultId: string
  verifyCode: string | null
  holderName: string
  examTitle: string
  totalScore: number | null
  takenAt: Date | string | null
}

const esc = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** Tujuan redirect untuk tautan lama, atau null bila tidak ada sertifikat baru. */
export function legacyVerifyHref(link: { verifyCode?: string | null } | null | undefined): string | null {
  const code = link?.verifyCode?.trim()
  return code ? `/v/${encodeURIComponent(code)}` : null
}

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return '-'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
}

export type LegacyVerifyView =
  | { found: false; code: string }
  | { found: true; link: LegacyVerifyLinkRow; tenantName: string; primary?: string | null }

/** Halaman verifikasi untuk tautan lama — dirender server, tanpa JavaScript. */
export function renderLegacyVerifyHtml(view: LegacyVerifyView): string {
  const primary = view.found ? view.primary || '#1d4ed8' : '#1d4ed8'
  const tenantName = view.found ? view.tenantName : 'Toeflynk'
  const body = view.found
    ? `
      <div class="status legacy">HASIL UJIAN TERVERIFIKASI</div>
      <dl>
        <div><dt>Nama</dt><dd>${esc(view.link.holderName)}</dd></div>
        <div><dt>Ujian</dt><dd>${esc(view.link.examTitle)}</dd></div>
        ${view.link.totalScore != null ? `<div><dt>Skor</dt><dd class="score">${esc(view.link.totalScore)}</dd></div>` : ''}
        <div><dt>Tanggal ujian</dt><dd>${formatDate(view.link.takenAt)}</dd></div>
        <div><dt>Penyelenggara</dt><dd>${esc(tenantName)}</dd></div>
      </dl>
      <p class="warn">Tautan ini berasal dari sistem lama dan mencatat riwayat hasil ujian. Sertifikat resmi diterbitkan oleh penyelenggara.</p>
    `
    : `
      <div class="status bad">HASIL TIDAK DITEMUKAN</div>
      <p class="muted">Tautan verifikasi <strong>${esc(view.code)}</strong> tidak terdaftar. Periksa kembali tautan atau QR yang Anda pindai.</p>
    `

  return `<!doctype html>
<html lang="id"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Verifikasi Hasil Ujian — ${esc(tenantName)}</title>
<meta name="robots" content="noindex">
<style>
  :root { --primary: ${esc(primary)}; }
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f1f5f9;
       font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;padding:24px}
  .card{width:min(560px,100%);background:#fff;border-radius:20px;padding:36px;
        box-shadow:0 20px 60px -20px rgba(15,23,42,.25);border-top:6px solid var(--primary)}
  .brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:14px;color:#475569;
         text-transform:uppercase;letter-spacing:.08em}
  .dot{width:10px;height:10px;border-radius:3px;background:var(--primary)}
  h1{font-size:22px;margin:18px 0 4px}
  .status{display:inline-block;margin:16px 0 20px;padding:8px 14px;border-radius:999px;
          font-size:13px;font-weight:700;letter-spacing:.04em}
  .legacy{background:#e0e7ff;color:#3730a3}
  .bad{background:#fee2e2;color:#991b1b}
  dl{margin:0;display:grid;gap:12px}
  dl>div{display:flex;justify-content:space-between;gap:16px;border-bottom:1px dashed #e2e8f0;padding-bottom:10px}
  dt{color:#64748b;font-size:13px}
  dd{margin:0;font-weight:600;text-align:right}
  .score{font-size:20px;color:var(--primary)}
  .muted{color:#64748b;font-size:14px;line-height:1.6}
  .warn{background:#fff7ed;color:#9a3412;padding:12px;border-radius:10px;font-size:13px;line-height:1.5}
  footer{margin-top:26px;font-size:12px;color:#94a3b8;display:flex;justify-content:space-between;gap:12px}
</style></head>
<body><main class="card">
  <div class="brand"><span class="dot"></span>${esc(tenantName)}</div>
  <h1>Verifikasi Hasil Ujian</h1>
  ${body}
  <footer>
    <span>Arsip verifikasi sistem lama</span>
    <span>Toeflynk</span>
  </footer>
</main></body></html>`
}
