import { and, asc, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { config } from '../config'
import { db } from '../db/client'
import { exams, legacyVerifyLinks, packages, siteDocuments, tenants } from '../db/schema'
import { findCertificate } from '../services/certificate'
import { getCertificateTemplate } from '../services/certificate-template'
import { legacyVerifyHref, renderLegacyVerifyHtml } from '../services/legacy-verify'
import { qrPngBuffer, verifyUrl } from '../services/qr'
import type { AppEnv } from '../middleware/auth'

export const publicRoutes = new Hono<AppEnv>()

const esc = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

publicRoutes.get('/tenants/:slug', async (c) => {
  const slug = c.req.param('slug')
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1)
  if (!tenant || tenant.status !== 'active') return c.json({ error: 'Tenant tidak ditemukan' }, 404)

  const rows = await db
    .select({ pkg: packages, exam: exams })
    .from(packages)
    .innerJoin(exams, eq(exams.id, packages.examId))
    .where(and(eq(packages.tenantId, tenant.id), eq(packages.isActive, true)))
    .orderBy(asc(packages.sort), asc(packages.priceIdr))

  return c.json({
    tenant: {
      id: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      logoUrl: tenant.logoUrl,
      description: tenant.description,
      brand: tenant.brandJson,
      contact: tenant.contactJson,
      locale: tenant.defaultLocale,
    },
    packages: rows.map(({ pkg, exam }) => ({
      id: pkg.id,
      name: pkg.name,
      examType: pkg.examType,
      examTitle: exam.title,
      description: pkg.description,
      priceIdr: pkg.priceIdr,
      durationDays: pkg.durationDays,
      attemptLimit: pkg.attemptLimit,
      features: pkg.featuresJson,
    })),
  })
})

publicRoutes.get('/site/:slug', async (c) => {
  const slug = c.req.param('slug')
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1)
  if (!tenant) return c.json({ error: 'Tenant tidak ditemukan' }, 404)

  const [doc] = await db
    .select()
    .from(siteDocuments)
    .where(eq(siteDocuments.tenantId, tenant.id))
    .limit(1)

  const user = c.get('user')
  const preview =
    c.req.query('preview') === '1' &&
    Boolean(user && (user.isSuperadmin || user.id === tenant.ownerUserId))

  const site = preview ? doc?.draftJson ?? doc?.publishedJson : doc?.publishedJson
  return c.json({ tenant: { slug: tenant.slug, name: tenant.name }, site: site ?? null, preview })
})

publicRoutes.get('/verify/:code', async (c) => {
  const found = await findCertificate(c.req.param('code'))
  if (!found) return c.json({ valid: false, error: 'Sertifikat tidak ditemukan' }, 404)
  return c.json({
    valid: found.valid && found.signatureOk,
    status: found.valid ? 'valid' : 'revoked',
    serial: found.cert.serial,
    holderName: found.cert.holderName,
    examTitle: found.cert.examTitle,
    examType: found.cert.examType,
    score: found.cert.scoreLabel,
    issuedAt: found.cert.issuedAt,
    revokedReason: found.cert.revokedReason,
    issuer: found.tenant.name,
    verifyUrl: verifyUrl(found.cert.verifyCode),
    certificateTemplate: (await getCertificateTemplate(found.tenant.id)).template,
  })
})

publicRoutes.get('/verify/:code/qr.png', async (c) => {
  const found = await findCertificate(c.req.param('code'))
  if (!found) return c.json({ error: 'Sertifikat tidak ditemukan' }, 404)
  const png = await qrPngBuffer(verifyUrl(found.cert.verifyCode))
  return c.body(png as any, 200, {
    'Content-Type': 'image/png',
    'Cache-Control': 'public, max-age=86400',
  })
})

/* Halaman verifikasi publik: dirender server, tanpa JavaScript. */
export const verifyPageRoutes = new Hono<AppEnv>()
verifyPageRoutes.get('/:code', async (c) => {
  const code = c.req.param('code')
  const found = await findCertificate(code)
  const primary = found?.tenant.brandJson?.primary ?? '#1d4ed8'
  const template = found ? (await getCertificateTemplate(found.tenant.id)).template : null

  const body = found
    ? `
      <div class="status ${found.valid && found.signatureOk ? 'ok' : 'bad'}">
        ${found.valid && found.signatureOk ? 'SERTIFIKAT VALID' : 'SERTIFIKAT TIDAK BERLAKU'}
      </div>
      <dl>
        <div><dt>Nama</dt><dd>${esc(found.cert.holderName)}</dd></div>
        <div><dt>Ujian</dt><dd>${esc(found.cert.examTitle)}</dd></div>
        <div><dt>Skor</dt><dd class="score">${esc(found.cert.scoreLabel)}</dd></div>
        <div><dt>Nomor sertifikat</dt><dd>${esc(found.cert.serial)}</dd></div>
        <div><dt>Tanggal terbit</dt><dd>${found.cert.issuedAt.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</dd></div>
        <div><dt>Penerbit</dt><dd>${esc(found.tenant.name)}</dd></div>
        ${found.cert.status === 'revoked' ? `<div><dt>Alasan pencabutan</dt><dd>${esc(found.cert.revokedReason)}</dd></div>` : ''}
      </dl>
      ${found.valid && !found.signatureOk ? '<p class="warn">Tanda tangan digital tidak cocok — hubungi penerbit.</p>' : ''}
    `
    : `
      <div class="status bad">SERTIFIKAT TIDAK DITEMUKAN</div>
      <p class="muted">Kode verifikasi <strong>${esc(code)}</strong> tidak terdaftar. Periksa kembali tautan atau QR yang Anda pindai.</p>
    `

  return c.html(`<!doctype html>
<html lang="id"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Verifikasi Sertifikat — ${esc(found?.tenant.name ?? 'Toeflynk')}</title>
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
  .ok{background:#dcfce7;color:#166534}
  .bad{background:#fee2e2;color:#991b1b}
  dl{margin:0;display:grid;gap:12px}
  dl>div{display:flex;justify-content:space-between;gap:16px;border-bottom:1px dashed #e2e8f0;padding-bottom:10px}
  dt{color:#64748b;font-size:13px}
  dd{margin:0;font-weight:600;text-align:right}
  .score{font-size:20px;color:var(--primary)}
  .muted{color:#64748b;font-size:14px;line-height:1.6}
  .warn{background:#fff7ed;color:#9a3412;padding:12px;border-radius:10px;font-size:13px}
  footer{margin-top:26px;font-size:12px;color:#94a3b8;display:flex;justify-content:space-between;gap:12px}
</style></head>
<body><main class="card">
  <div class="brand"><span class="dot"></span>${esc(found?.tenant.name ?? 'Toeflynk')}</div>
  <h1>${esc(template?.title ?? 'Verifikasi Sertifikat')}</h1>
  ${body}
  <footer>
    <span>${esc(template?.underTheAuspiecesOf ? `Under the Auspices of: ${template.underTheAuspiecesOf}` : template?.validityLabel ?? 'Diverifikasi oleh Toeflynk')}</span>
    <span>${esc(config.publicBaseUrl)}</span>
  </footer>
</main></body></html>`)
})

/* Kompatibilitas tautan verifikasi lama: Toeflynk Next.js memakai /verify/<ExamResult.id>. */
export const legacyVerifyRoutes = new Hono<AppEnv>()
legacyVerifyRoutes.get('/:id', async (c) => {
  const id = c.req.param('id')
  const [link] = await db
    .select()
    .from(legacyVerifyLinks)
    .where(eq(legacyVerifyLinks.oldResultId, id))
    .limit(1)

  const href = legacyVerifyHref(link)
  if (href) return c.redirect(href, 302)
  if (!link) return c.html(renderLegacyVerifyHtml({ found: false, code: id }), 404)

  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, link.tenantId)).limit(1)
  return c.html(
    renderLegacyVerifyHtml({
      found: true,
      link,
      tenantName: tenant?.name ?? 'Toeflynk',
      primary: tenant?.brandJson?.primary ?? null,
    }),
  )
})
