import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { secureHeaders } from 'hono/secure-headers'
import { readFileSync } from 'node:fs'
import { and, eq, sql } from 'drizzle-orm'
import { config, hasR2 } from './config'
import { baseUrl } from './lib/base-url'
import { mailProvider } from './services/mail'
import { pushConfigured } from './services/push'
import { aiConfigured } from './services/ai-grader'
import { whatsappProvider } from './services/whatsapp'
import { stats as rateLimitStats } from './services/rate-limit'
import { db } from './db/client'
import { blogPosts, siteDocuments, tenants } from './db/schema'
import { attachSession, resolveMembership, resolveTenant } from './middleware/auth'
import { resolveCustomDomain, routeCustomDomain } from './middleware/domain'
import type { AppEnv } from './middleware/auth'
import { errorHandler, notFound } from './middleware/error'
import { authRoutes } from './routes/auth'
import { integrationRoutes } from './routes/integrations'
import { checkoutRoutes } from './routes/checkout'
import { blogRoutes, tenantBlogRoutes } from './routes/blog'
import { resellerBlogRoutes, superBlogRoutes } from './routes/blog-admin'
import { legacyVerifyRoutes, publicRoutes, verifyPageRoutes } from './routes/public'
import { pushRoutes } from './routes/push'
import { resellerRoutes } from './routes/reseller'
import { studentRoutes } from './routes/student'
import { superRoutes } from './routes/superadmin'
import { webhookRoutes } from './routes/webhooks'
import { renderSitemapIndex, renderUrlset, type SitemapEntry } from './services/blog-pages'
import { blogPostPath, platformBlogBase } from '../shared/blog'
import { RESERVED_SLUGS } from '../shared/constants'

export const app = new Hono<AppEnv>()

app.onError(errorHandler)
app.use('*', secureHeaders())
app.use(
  '/api/*',
  bodyLimit({
    maxSize: config.maxUploadMb * 1024 * 1024,
    onError: (c) => c.json({ error: 'Ukuran permintaan terlalu besar' }, 413),
  }),
)
app.use('*', attachSession)
app.use('*', resolveCustomDomain)
app.use('*', routeCustomDomain)

app.get('/api/health', async (c) => {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(tenants)
  return c.json({
    ok: true,
    db: 'up',
    tenants: row?.count ?? 0,
    mail: mailProvider(),
    whatsapp: whatsappProvider(),
    push: pushConfigured() ? 'configured' : 'off',
    ai: aiConfigured() ? 'configured' : 'off',
    storage: hasR2 ? 'r2' : 'local',
    rateLimit: rateLimitStats().entries,
    time: new Date().toISOString(),
  })
})

app.route('/api/auth', authRoutes)
app.route('/api/push', pushRoutes)
app.route('/api/public', publicRoutes)
app.route('/api/webhooks', webhookRoutes)
app.use('/api/t/:slug/*', resolveTenant, resolveMembership)

app.route('/api/admin/blog', superBlogRoutes)
app.route('/api/admin', superRoutes)
app.route('/api/integrations/v1', integrationRoutes)
app.route('/api/t/:slug/checkout', checkoutRoutes)
app.route('/api/t/:slug/admin/blog', resellerBlogRoutes)
app.route('/api/t/:slug/admin', resellerRoutes)
app.route('/api/t/:slug/student', studentRoutes)

app.route('/v', verifyPageRoutes)
app.route('/verify', legacyVerifyRoutes)

// Blog publik (platform & tenant) dirender server-side; daftarkan sebelum rute SPA.
app.route('/', blogRoutes)
app.route('/', tenantBlogRoutes)

// Service worker must never be cached by the browser, otherwise deployments
// can leave old caches active indefinitely.
app.get('/sw.js', (c) =>
  c.body(readFileSync('./public/sw.js', 'utf8'), 200, {
    'Content-Type': 'application/javascript; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Service-Worker-Allowed': '/',
  }),
)
app.get('/manifest.webmanifest', (c) =>
  c.body(readFileSync('./public/manifest.webmanifest', 'utf8'), 200, {
    'Content-Type': 'application/manifest+json; charset=utf-8',
  }),
)

app.use('/assets/*', serveStatic({ root: './dist/client' }))
// public/ holds PWA assets and uploads; serveStatic passes through when the
// file does not exist, so SPA routes below still work.
app.use('*', serveStatic({ root: './public' }))
app.use('/favicon.ico', serveStatic({ root: './dist/client' }))

let shellCache: string | null = null
function shell() {
  if (shellCache) return shellCache
  try {
    shellCache = readFileSync('./dist/client/index.html', 'utf8')
  } catch {
    shellCache = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Toeflynk</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>`
  }
  return shellCache
}

function injectMeta(
  html: string,
  meta: {
    title: string
    description: string
    url?: string
    image?: string
    jsonLd?: any
    siteName?: string
    locale?: string
    robots?: string
  },
) {
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
  const tags = [
    `<title>${esc(meta.title)}</title>`,
    `<meta name="description" content="${esc(meta.description)}" />`,
    meta.robots ? `<meta name="robots" content="${esc(meta.robots)}" />` : '',
    meta.url ? `<link rel="canonical" href="${esc(meta.url)}" />` : '',
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(meta.siteName ?? 'Toeflynk')}" />`,
    `<meta property="og:locale" content="${meta.locale === 'en' ? 'en_US' : 'id_ID'}" />`,
    `<meta property="og:title" content="${esc(meta.title)}" />`,
    `<meta property="og:description" content="${esc(meta.description)}" />`,
    meta.url ? `<meta property="og:url" content="${esc(meta.url)}" />` : '',
    meta.image ? `<meta property="og:image" content="${esc(meta.image)}" />` : '',
    `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${esc(meta.title)}" />`,
    `<meta name="twitter:description" content="${esc(meta.description)}" />`,
    meta.image ? `<meta name="twitter:image" content="${esc(meta.image)}" />` : '',
    meta.jsonLd
      ? `<script type="application/ld+json">${JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c')}</script>`
      : '',
  ]
    .filter(Boolean)
    .join('\n    ')

  return html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta name="description"[^>]*>/i, '')
    .replace('</head>', `    ${tags}\n  </head>`)
}

app.get('/', (c) => {
  const base = baseUrl(c)
  return c.html(
    injectMeta(shell(), {
      title: 'Toeflynk — Platform White-Label Simulasi TOEFL, TOEIC & IELTS',
      description:
        'Bangun bisnis simulasi TOEFL ITP, TOEIC, dan IELTS dengan domain sendiri, bank soal acak, anti-cheat, dan sertifikat ber-QR.',
      url: `${base}/`,
      siteName: 'Toeflynk',
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Organization',
            '@id': `${base}/#organization`,
            name: 'Toeflynk',
            url: base,
            logo: `${base}/icon-512.png`,
            description: 'Platform white-label simulasi TOEFL ITP, TOEIC, dan IELTS.',
          },
          {
            '@type': 'WebSite',
            '@id': `${base}/#website`,
            name: 'Toeflynk',
            url: base,
            inLanguage: 'id-ID',
            publisher: { '@id': `${base}/#organization` },
          },
        ],
      },
    }),
  )
})

app.get('/robots.txt', (c) => {
  const base = baseUrl(c)
  return c.text(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /app/',
      'Disallow: /api/',
      'Disallow: /v/',
      'Disallow: /verify/',
      'Disallow: /checkout',
      'Disallow: /status-pesanan',
      'Disallow: /*/admin/',
      'Disallow: /*/app/',
      'Disallow: /*/checkout',
      'Disallow: /*/status-pesanan',
      '',
      `Sitemap: ${base}/sitemap.xml`,
      '',
    ].join('\n'),
  )
})

/** Daftar URL artikel blog yang sudah terbit untuk sitemap. */
async function blogSitemapEntries(base: string, tenantId: string | null, tenantSlug: string | null): Promise<SitemapEntry[]> {
  const scope = tenantId ? eq(blogPosts.tenantId, tenantId) : sql`${blogPosts.tenantId} is null`
  const rows = await db
    .select({
      slug: blogPosts.slug,
      locale: blogPosts.locale,
      publishedAt: blogPosts.publishedAt,
      updatedAt: blogPosts.updatedAt,
    })
    .from(blogPosts)
    .where(and(scope, eq(blogPosts.status, 'published')))
    .orderBy(blogPosts.publishedAt)

  return rows.map((row) => ({
    loc: `${base}${blogPostPath({ tenantSlug }, row.locale, row.slug)}`,
    lastmod: (row.updatedAt ?? row.publishedAt)?.toISOString() ?? null,
  }))
}

app.get('/sitemap.xml', async (c) => {
  const base = baseUrl(c)
  const activeTenants = await db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.status, 'active'))
  const locs = [`${base}/sitemap-pages.xml`, ...activeTenants.map((t) => `${base}/${t.slug}/sitemap.xml`)]
  return c.body(renderSitemapIndex(locs), 200, { 'Content-Type': 'application/xml; charset=utf-8' })
})

app.get('/sitemap-pages.xml', async (c) => {
  const base = baseUrl(c)
  const entries: SitemapEntry[] = [
    { loc: `${base}/` },
    { loc: `${base}${platformBlogBase('id')}` },
  ]
  const [enCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(blogPosts)
    .where(and(sql`${blogPosts.tenantId} is null`, eq(blogPosts.status, 'published'), eq(blogPosts.locale, 'en')))
  if ((enCount?.n ?? 0) > 0) entries.push({ loc: `${base}${platformBlogBase('en')}` })
  entries.push(...(await blogSitemapEntries(base, null, null)))
  return c.body(renderUrlset(entries), 200, { 'Content-Type': 'application/xml; charset=utf-8' })
})

app.get('/:slug/sitemap.xml', async (c) => {
  const slug = c.req.param('slug')
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1)
  if (!tenant) return c.text('Not found', 404)
  const base = baseUrl(c)
  const entries: SitemapEntry[] = [
    { loc: `${base}/${slug}` },
    { loc: `${base}/${slug}/daftar` },
    { loc: `${base}/${slug}/paket` },
    { loc: `${base}/${slug}/blog` },
    ...(await blogSitemapEntries(base, tenant.id, tenant.slug)),
  ]
  return c.body(renderUrlset(entries), 200, { 'Content-Type': 'application/xml; charset=utf-8' })
})

app.get('/:slug', async (c) => {
  const slug = c.req.param('slug')
  if (RESERVED_SLUGS.has(slug)) {
    return c.html(
      injectMeta(shell(), {
        title: 'Toeflynk',
        description: 'Platform simulasi TOEFL, TOEIC, dan IELTS.',
        url: `${baseUrl(c)}/${slug}`,
      }),
    )
  }

  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1)
  if (!tenant) return c.notFound()

  const [doc] = await db
    .select()
    .from(siteDocuments)
    .where(eq(siteDocuments.tenantId, tenant.id))
    .limit(1)

  const site = doc?.publishedJson
  const title = site?.seo?.title || `${tenant.name} — Simulasi TOEFL, TOEIC & IELTS`
  const description =
    site?.seo?.description ||
    tenant.description ||
    `Latihan simulasi TOEFL ITP, TOEIC, dan IELTS bersama ${tenant.name}.`

  return c.html(
    injectMeta(shell(), {
      title,
      description,
      url: `${baseUrl(c)}/${tenant.slug}`,
      image: site?.seo?.ogImage || tenant.logoUrl || undefined,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'EducationalOrganization',
        name: tenant.name,
        url: `${baseUrl(c)}/${tenant.slug}`,
        description,
      },
    }),
  )
})

app.get('*', (c) => c.html(shell()))
app.notFound((c) => (c.req.path.startsWith('/api') ? notFound(c) : c.html(shell())))
