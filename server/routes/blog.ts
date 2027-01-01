/**
 * Halaman publik blog (platform & tenant), RSS, dan aset SEO terkait.
 * Semua halaman dirender server-side agar konten terbaca crawler tanpa JS.
 */
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import type { AppEnv } from '../middleware/auth'
import { db } from '../db/client'
import { tenants } from '../db/schema'
import { baseUrl } from '../lib/base-url'
import {
  getPublishedPost,
  hasPublishedTranslation,
  listPublishedCategories,
  listPublishedPosts,
} from '../services/blog'
import {
  renderBlogListPage,
  renderBlogPostPage,
  renderRssFeed,
  type BlogAlternate,
  type BlogScopeInfo,
} from '../services/blog-pages'
import {
  BLOG_LOCALES,
  blogBaseFor,
  blogPostPath,
  isValidBlogSlug,
  platformBlogBase,
  type BlogLocale,
} from '../../shared/blog'

const PAGE_SIZE = 9
const RSS_LIMIT = 30

const PLATFORM_SCOPE: BlogScopeInfo = {
  tenantSlug: null,
  siteName: 'Toeflynk',
  primary: '#1d4ed8',
  homeHref: '/',
  description: 'Panduan TOEFL ITP, TOEIC, IELTS, dan tips mempersiapkan ujian dari Toeflynk.',
}

function localeFromParam(value: string | undefined): BlogLocale {
  return value === 'en' ? 'en' : 'id'
}

function otherLocale(locale: BlogLocale): BlogLocale {
  return locale === 'en' ? 'id' : 'en'
}

function parsePage(raw: string | undefined): number {
  const n = Number(raw ?? '1')
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1
}

function tenantScope(tenant: typeof tenants.$inferSelect, onCustomDomain: boolean): BlogScopeInfo {
  return {
    tenantSlug: tenant.slug,
    siteName: tenant.name,
    primary: tenant.brandJson?.primary || '#1d4ed8',
    homeHref: onCustomDomain ? '/' : `/${tenant.slug}`,
    description: tenant.description ?? undefined,
  }
}

function notFoundHtml(locale: BlogLocale, scope: BlogScopeInfo, listPath: string, message?: string): string {
  const title = locale === 'en' ? 'Article not found' : 'Artikel tidak ditemukan'
  const text =
    message ??
    (locale === 'en'
      ? 'The article you are looking for does not exist or has been removed.'
      : 'Artikel yang Anda cari tidak ada atau sudah dihapus.')
  return `<!doctype html>
<html lang="${locale}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — ${scope.siteName}</title>
<meta name="robots" content="noindex">
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f8fafc;color:#0f172a;
       font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px}
  .box{max-width:460px;text-align:center;background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:36px}
  h1{font-size:22px;margin:0 0 8px}
  p{color:#64748b;margin:0 0 20px;line-height:1.6}
  a{display:inline-block;padding:10px 18px;border-radius:10px;background:#1d4ed8;color:#fff;text-decoration:none;font-weight:600;font-size:14px}
</style></head>
<body><main class="box"><h1>${title}</h1><p>${text}</p><a href="${listPath}">${locale === 'en' ? 'Back to blog' : 'Kembali ke blog'}</a></main></body></html>`
}

/* --------------------------- handler bersama --------------------------- */

async function handleList(
  c: any,
  input: {
    scope: BlogScopeInfo
    locale: BlogLocale
    listPath: string
    tenantId: string | null
    categorySlug?: string | null
  },
) {
  const { scope, locale, listPath, tenantId } = input
  const base = baseUrl(c)
  const page = parsePage(c.req.query('page'))
  const [result, categories, otherResult] = await Promise.all([
    listPublishedPosts(tenantId, { locale, page, limit: PAGE_SIZE, categorySlug: input.categorySlug ?? undefined }),
    listPublishedCategories(tenantId, locale),
    listPublishedPosts(tenantId, { locale: otherLocale(locale), limit: 1 }),
  ])

  // halaman kategori yang kosong / tidak dikenal → 404 (hindari thin content)
  if (input.categorySlug && result.total === 0) {
    return c.html(notFoundHtml(locale, scope, blogBaseFor(scope, locale)), 404)
  }
  if (page > result.pages && result.total > 0) {
    return c.html(notFoundHtml(locale, scope, blogBaseFor(scope, locale)), 404)
  }

  const activeCategory = input.categorySlug
    ? result.posts[0]?.category || categories.find((cat) => cat.categorySlug === input.categorySlug)?.category || input.categorySlug
    : null

  const otherLocaleValue = otherLocale(locale)
  const otherBase = blogBaseFor(scope, otherLocaleValue)
  const hasOtherLocale = otherResult.total > 0
  const alternates: BlogAlternate[] = []
  if (hasOtherLocale) {
    const idHref = `${base}${blogBaseFor(scope, 'id')}`
    const enHref = `${base}${blogBaseFor(scope, 'en')}`
    alternates.push({ hreflang: 'id', href: idHref }, { hreflang: 'en', href: enHref }, { hreflang: 'x-default', href: idHref })
  }

  const html = renderBlogListPage({
    locale,
    scope,
    baseUrl: base,
    listPath,
    posts: result.posts,
    total: result.total,
    page: result.page,
    pages: result.pages,
    categories,
    activeCategory,
    alternateLocale: hasOtherLocale ? otherLocaleValue : null,
    alternateListPath: hasOtherLocale ? otherBase : null,
    alternates,
  })
  return c.html(html)
}

async function handlePost(
  c: any,
  input: {
    scope: BlogScopeInfo
    locale: BlogLocale
    listPath: string
    tenantId: string | null
    slug: string
  },
) {
  const { scope, locale, listPath, tenantId, slug } = input
  const base = baseUrl(c)
  if (!isValidBlogSlug(slug)) {
    return c.html(notFoundHtml(locale, scope, listPath), 404)
  }
  const post = await getPublishedPost(tenantId, locale, slug)
  if (!post) return c.html(notFoundHtml(locale, scope, listPath), 404)

  const postPath = blogPostPath(scope, locale, post.slug)
  const canonical = post.canonicalUrl || `${base}${postPath}`
  const hasAlt = await hasPublishedTranslation(tenantId, locale, post.slug)
  const altLocale = otherLocale(locale)
  const altHref = hasAlt ? `${base}${blogPostPath(scope, altLocale, post.slug)}` : null
  const alternates: BlogAlternate[] = []
  if (altHref) {
    const idHref = locale === 'id' ? `${base}${postPath}` : altHref
    const enHref = locale === 'en' ? `${base}${postPath}` : altHref
    alternates.push({ hreflang: 'id', href: idHref }, { hreflang: 'en', href: enHref }, { hreflang: 'x-default', href: idHref })
  }

  return c.html(
    renderBlogPostPage({
      locale,
      scope,
      baseUrl: base,
      listPath,
      post,
      canonicalUrl: canonical,
      alternateHref: altHref,
      alternates,
    }),
  )
}

async function handleRss(c: any, input: { scope: BlogScopeInfo; locale: BlogLocale; listPath: string; tenantId: string | null }) {
  const { scope, locale, listPath, tenantId } = input
  const result = await listPublishedPosts(tenantId, { locale, limit: RSS_LIMIT })
  const xml = renderRssFeed({ locale, scope, baseUrl: baseUrl(c), listPath, posts: result.posts })
  return c.body(xml, 200, { 'Content-Type': 'application/rss+xml; charset=utf-8' })
}

/* ------------------------------ platform ------------------------------ */

export const blogRoutes = new Hono<AppEnv>()

async function platformList(c: any, locale: BlogLocale, categorySlug?: string) {
  const base = platformBlogBase(locale)
  const listPath = categorySlug ? `${base}/kategori/${categorySlug}` : base
  return handleList(c, { scope: PLATFORM_SCOPE, locale, listPath, tenantId: null, categorySlug: categorySlug ?? null })
}

async function platformPost(c: any, locale: BlogLocale, slug: string) {
  return handlePost(c, { scope: PLATFORM_SCOPE, locale, listPath: platformBlogBase(locale), tenantId: null, slug })
}

blogRoutes.get('/blog', (c) => platformList(c, 'id'))
blogRoutes.get('/blog/rss.xml', (c) => handleRss(c, { scope: PLATFORM_SCOPE, locale: 'id', listPath: platformBlogBase('id'), tenantId: null }))
blogRoutes.get('/blog/kategori/:category', (c) => platformList(c, 'id', c.req.param('category')))
blogRoutes.get('/blog/:slug', (c) => platformPost(c, 'id', c.req.param('slug')))

blogRoutes.get('/en/blog', (c) => platformList(c, 'en'))
blogRoutes.get('/en/blog/rss.xml', (c) => handleRss(c, { scope: PLATFORM_SCOPE, locale: 'en', listPath: platformBlogBase('en'), tenantId: null }))
blogRoutes.get('/en/blog/kategori/:category', (c) => platformList(c, 'en', c.req.param('category')))
blogRoutes.get('/en/blog/:slug', (c) => platformPost(c, 'en', c.req.param('slug')))

/* ------------------------------ tenant ------------------------------ */

export const tenantBlogRoutes = new Hono<AppEnv>()

async function loadTenantForBlog(c: any, slug: string) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1)
  if (!tenant) return null
  const custom = c.get('customTenant') as { id?: string } | null
  return { tenant, scope: tenantScope(tenant, Boolean(custom && custom.id === tenant.id)) }
}

function tenantListHandler(locale: BlogLocale, withCategory: boolean) {
  return async (c: any) => {
    const found = await loadTenantForBlog(c, c.req.param('slug'))
    if (!found) return c.notFound()
    const categorySlug = withCategory ? c.req.param('category') : undefined
    const base = blogBaseFor(found.scope, locale)
    const listPath = categorySlug ? `${base}/kategori/${categorySlug}` : base
    return handleList(c, {
      scope: found.scope,
      locale,
      listPath,
      tenantId: found.tenant.id,
      categorySlug: categorySlug ?? null,
    })
  }
}

function tenantPostHandler(locale: BlogLocale) {
  return async (c: any) => {
    const found = await loadTenantForBlog(c, c.req.param('slug'))
    if (!found) return c.notFound()
    return handlePost(c, {
      scope: found.scope,
      locale,
      listPath: blogBaseFor(found.scope, locale),
      tenantId: found.tenant.id,
      slug: c.req.param('postSlug'),
    })
  }
}

function tenantRssHandler(locale: BlogLocale) {
  return async (c: any) => {
    const found = await loadTenantForBlog(c, c.req.param('slug'))
    if (!found) return c.notFound()
    return handleRss(c, {
      scope: found.scope,
      locale,
      listPath: blogBaseFor(found.scope, locale),
      tenantId: found.tenant.id,
    })
  }
}

tenantBlogRoutes.get('/:slug/blog', tenantListHandler('id', false))
tenantBlogRoutes.get('/:slug/blog/rss.xml', tenantRssHandler('id'))
tenantBlogRoutes.get('/:slug/blog/kategori/:category', tenantListHandler('id', true))
tenantBlogRoutes.get('/:slug/blog/:postSlug', tenantPostHandler('id'))

tenantBlogRoutes.get('/:slug/en/blog', tenantListHandler('en', false))
tenantBlogRoutes.get('/:slug/en/blog/rss.xml', tenantRssHandler('en'))
tenantBlogRoutes.get('/:slug/en/blog/kategori/:category', tenantListHandler('en', true))
tenantBlogRoutes.get('/:slug/en/blog/:postSlug', tenantPostHandler('en'))

export { BLOG_LOCALES }
