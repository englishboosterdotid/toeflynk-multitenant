/**
 * Render halaman publik blog (server-side HTML, tanpa JavaScript) + JSON-LD,
 * RSS, dan potongan sitemap. Konten artikel dirender dari markdown aman
 * (`renderMarkdown`), jadi halaman tetap terbaca crawler tanpa hidrasi SPA.
 */
import {
  formatBlogDate,
  markdownToText,
  renderMarkdown,
  type BlogLocale,
  type BlogPostLike,
} from '../../shared/blog'

export interface BlogScopeInfo {
  /** null = blog platform; terisi = slug tenant. */
  tenantSlug: string | null
  siteName: string
  primary: string
  homeHref: string
  description?: string
}

export interface BlogPostCard {
  slug: string
  title: string
  excerpt: string
  coverImageUrl?: string | null
  category?: string | null
  categorySlug?: string | null
  authorName?: string | null
  readingMinutes?: number | null
  publishedAt?: Date | string | null
}

export interface BlogAlternate {
  hreflang: string
  href: string
}

const esc = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const t = (locale: BlogLocale, id: string, en: string) => (locale === 'en' ? en : id)

/** JSON-LD disisipkan aman: `<` di-escape agar tidak bisa menutup tag script. */
export function jsonLdScript(data: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`
}

export function blogPostJsonLd(input: {
  post: BlogPostLike
  url: string
  baseUrl: string
  siteName: string
  locale: string
}): Record<string, any> {
  const { post, url, baseUrl, siteName, locale } = input
  const description = post.seoDescription || post.excerpt || markdownToText(post.content).slice(0, 200)
  const image = post.ogImageUrl || post.coverImageUrl || undefined
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    headline: (post.seoTitle || post.title).slice(0, 110),
    description,
    inLanguage: locale === 'en' ? 'en' : 'id-ID',
    ...(image ? { image: [image.startsWith('http') ? image : `${baseUrl}${image}`] } : {}),
    datePublished: post.publishedAt ? new Date(post.publishedAt).toISOString() : undefined,
    dateModified: new Date(post.updatedAt ?? post.publishedAt ?? Date.now()).toISOString(),
    author: { '@type': 'Person', name: post.authorName || siteName },
    publisher: {
      '@type': 'Organization',
      name: siteName,
      url: baseUrl,
    },
  }
}

export function breadcrumbJsonLd(items: Array<{ name: string; url: string }>): Record<string, any> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  }
}

function baseCss(primary: string): string {
  return `
  :root { --primary: ${primary}; --ink: #0f172a; --muted: #64748b; --line: #e2e8f0; }
  *{box-sizing:border-box}
  html{scroll-behavior:smooth}
  body{margin:0;background:#f8fafc;color:var(--ink);
       font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.65}
  a{color:inherit}
  .wrap{width:min(1080px,100%);margin:0 auto;padding:0 20px}
  header.site{background:#fff;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:10}
  header.site .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;height:60px}
  .brand{display:flex;align-items:center;gap:10px;font-weight:800;text-decoration:none;letter-spacing:-.01em}
  .brand .dot{width:30px;height:30px;border-radius:9px;background:var(--primary);color:#fff;
              display:grid;place-items:center;font-size:14px}
  nav.top{display:flex;align-items:center;gap:18px;font-size:14px;font-weight:600;color:#475569}
  nav.top a{text-decoration:none}
  nav.top a:hover{color:var(--ink)}
  main{padding:34px 0 60px}
  .hero h1{font-size:34px;line-height:1.15;margin:0 0 8px;letter-spacing:-.02em}
  .hero p{margin:0;color:var(--muted);max-width:640px}
  .chips{display:flex;flex-wrap:wrap;gap:8px;margin:22px 0 26px}
  .chip{display:inline-block;padding:6px 12px;border-radius:999px;border:1px solid var(--line);
        background:#fff;font-size:13px;font-weight:600;text-decoration:none;color:#475569}
  .chip.active{background:var(--primary);border-color:var(--primary);color:#fff}
  .grid{display:grid;gap:20px;grid-template-columns:repeat(auto-fill,minmax(280px,1fr))}
  .card{background:#fff;border:1px solid var(--line);border-radius:16px;overflow:hidden;
        display:flex;flex-direction:column;text-decoration:none;transition:transform .15s ease}
  .card:hover{transform:translateY(-2px)}
  .card .cover{aspect-ratio:16/9;width:100%;object-fit:cover;background:#e2e8f0;display:block}
  .card .body{padding:18px 18px 20px;display:flex;flex-direction:column;gap:8px;flex:1}
  .kicker{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--primary)}
  .card h2{font-size:18px;line-height:1.3;margin:0;letter-spacing:-.01em}
  .card p{margin:0;color:var(--muted);font-size:14px;flex:1}
  .meta{font-size:12.5px;color:#94a3b8}
  .pager{display:flex;justify-content:center;gap:8px;margin-top:34px;flex-wrap:wrap}
  .pager a,.pager span{padding:8px 14px;border-radius:10px;border:1px solid var(--line);background:#fff;
                       font-size:13px;font-weight:600;text-decoration:none}
  .pager .current{background:var(--primary);border-color:var(--primary);color:#fff}
  .empty{background:#fff;border:1px dashed var(--line);border-radius:16px;padding:40px;text-align:center;color:var(--muted)}
  article.post{background:#fff;border:1px solid var(--line);border-radius:20px;padding:34px;max-width:820px;margin:0 auto}
  .crumbs{font-size:13px;color:var(--muted);margin-bottom:18px}
  .crumbs a{text-decoration:none}
  .crumbs a:hover{text-decoration:underline}
  article.post h1{font-size:34px;line-height:1.18;margin:10px 0 14px;letter-spacing:-.02em}
  .post-meta{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13px;color:var(--muted);margin-bottom:22px}
  .post-cover{width:100%;border-radius:14px;margin:0 0 26px;display:block;max-height:420px;object-fit:cover}
  .prose{font-size:17px;line-height:1.75}
  .prose h2{font-size:24px;margin:34px 0 10px;letter-spacing:-.01em}
  .prose h3{font-size:20px;margin:28px 0 8px}
  .prose h4{font-size:17px;margin:24px 0 6px}
  .prose p{margin:0 0 16px}
  .prose ul,.prose ol{margin:0 0 18px;padding-left:24px}
  .prose li{margin:6px 0}
  .prose blockquote{margin:0 0 18px;padding:12px 18px;border-left:4px solid var(--primary);background:#f8fafc;border-radius:0 10px 10px 0;color:#334155}
  .prose blockquote p{margin:0}
  .prose pre{background:#0f172a;color:#e2e8f0;padding:16px;border-radius:12px;overflow:auto;font-size:14px;margin:0 0 18px}
  .prose code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em}
  .prose :not(pre)>code{background:#f1f5f9;padding:2px 6px;border-radius:6px}
  .prose img{max-width:100%;height:auto;border-radius:12px}
  .prose a{color:var(--primary);font-weight:600}
  .prose hr{border:0;border-top:1px solid var(--line);margin:28px 0}
  .back{display:inline-block;margin-top:28px;font-size:14px;font-weight:700;color:var(--primary);text-decoration:none}
  footer.site{border-top:1px solid var(--line);background:#fff;padding:22px 0;font-size:13px;color:var(--muted)}
  footer.site .wrap{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
  footer.site a{text-decoration:none}
  @media (max-width:640px){article.post{padding:22px}.hero h1{font-size:28px}article.post h1{font-size:27px}}
  `
}

function shell(input: {
  locale: BlogLocale
  scope: BlogScopeInfo
  title: string
  description: string
  canonical: string
  listPath: string
  alternateLocale?: BlogLocale | null
  alternateListPath?: string | null
  alternates?: BlogAlternate[]
  head?: string
  body: string
}): string {
  const { locale, scope, title, description, canonical, listPath } = input
  const initial = (scope.siteName.trim()[0] || 'T').toUpperCase()
  const lang = locale === 'en' ? 'en' : 'id'
  const altLinks = (input.alternates ?? [])
    .map((alt) => `<link rel="alternate" hreflang="${esc(alt.hreflang)}" href="${esc(alt.href)}" />`)
    .join('\n')
  const switchLink =
    input.alternateLocale && input.alternateListPath
      ? `<a href="${esc(input.alternateListPath)}" hreflang="${input.alternateLocale}">${input.alternateLocale === 'en' ? 'English' : 'Bahasa Indonesia'}</a>`
      : ''

  return `<!doctype html>
<html lang="${lang}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${esc(canonical)}" />
${altLinks}
<meta property="og:type" content="website" />
<meta property="og:site_name" content="${esc(scope.siteName)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(canonical)}" />
<meta property="og:locale" content="${locale === 'en' ? 'en_US' : 'id_ID'}" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="alternate" type="application/rss+xml" title="${esc(scope.siteName)} — Blog" href="${esc(listPath)}/rss.xml" />
${input.head ?? ''}
<style>${baseCss(scope.primary)}</style>
</head><body>
<header class="site"><div class="wrap">
  <a class="brand" href="${esc(scope.homeHref)}"><span class="dot">${esc(initial)}</span>${esc(scope.siteName)}</a>
  <nav class="top">
    <a href="${esc(scope.homeHref)}">${t(locale, 'Beranda', 'Home')}</a>
    <a href="${esc(listPath)}">Blog</a>
    ${switchLink}
  </nav>
</div></header>
<main><div class="wrap">${input.body}</div></main>
<footer class="site"><div class="wrap">
  <span>© ${new Date().getFullYear()} ${esc(scope.siteName)}</span>
  <span><a href="${esc(scope.homeHref)}">${t(locale, 'Kembali ke beranda', 'Back to home')}</a></span>
</div></footer>
</body></html>`
}

/* ------------------------------ daftar artikel ------------------------------ */

export interface BlogListPageInput {
  locale: BlogLocale
  scope: BlogScopeInfo
  baseUrl: string
  listPath: string
  posts: BlogPostCard[]
  total: number
  page: number
  pages: number
  categories: Array<{ category: string; categorySlug: string; count: number }>
  activeCategory?: string | null
  alternateLocale?: BlogLocale | null
  alternateListPath?: string | null
  alternates?: BlogAlternate[]
}

export function renderBlogListPage(input: BlogListPageInput): string {
  const { locale, scope, baseUrl, listPath, posts, total, page, pages, categories, activeCategory } = input
  const canonical = `${baseUrl}${page > 1 ? `${listPath}?page=${page}` : listPath}`
  const title = activeCategory
    ? `${activeCategory} — ${t(locale, 'Blog', 'Blog')} ${scope.siteName}`
    : `${t(locale, 'Blog', 'Blog')} ${scope.siteName} — ${t(locale, 'Artikel TOEFL, TOEIC & IELTS', 'TOEFL, TOEIC & IELTS articles')}`
  const description =
    scope.description ||
    t(
      locale,
      `Artikel, panduan, dan tips seputar TOEFL ITP, TOEIC, dan IELTS dari ${scope.siteName}.`,
      `Guides and tips on TOEFL ITP, TOEIC, and IELTS from ${scope.siteName}.`,
    )

  const blogBase = scope.tenantSlug ? `/${scope.tenantSlug}${locale === 'en' ? '/en/blog' : '/blog'}` : locale === 'en' ? '/en/blog' : '/blog'
  const chips = [
    `<a class="chip${!activeCategory ? ' active' : ''}" href="${esc(blogBase)}">${t(locale, 'Semua', 'All')}</a>`,
    ...categories.map((cat) => {
      const href = `${blogBase}/kategori/${cat.categorySlug}`
      const active = activeCategory && cat.categorySlug && href.endsWith(`/kategori/${activeCategory}`)
      return `<a class="chip${active ? ' active' : ''}" href="${esc(href)}">${esc(cat.category)} <span>(${cat.count})</span></a>`
    }),
  ].join('')

  const cards = posts.length
    ? posts
        .map((post) => {
          const href = `${listPath.replace(/\/kategori\/[^/]+$/, '')}/${post.slug}`
          const cover = post.coverImageUrl
            ? `<img class="cover" src="${esc(post.coverImageUrl)}" alt="" loading="lazy" />`
            : ''
          return `<a class="card" href="${esc(href)}">
  ${cover}
  <div class="body">
    ${post.category ? `<span class="kicker">${esc(post.category)}</span>` : ''}
    <h2>${esc(post.title)}</h2>
    <p>${esc(post.excerpt)}</p>
    <span class="meta">${esc(formatBlogDate(post.publishedAt, locale))}${post.readingMinutes ? ` · ${post.readingMinutes} ${t(locale, 'menit baca', 'min read')}` : ''}</span>
  </div>
</a>`
        })
        .join('\n')
    : `<div class="empty">${t(locale, 'Belum ada artikel di kategori ini.', 'No articles in this category yet.')}</div>`

  const pagerLinks: string[] = []
  if (pages > 1) {
    const hrefFor = (n: number) => (n <= 1 ? listPath : `${listPath}?page=${n}`)
    if (page > 1) pagerLinks.push(`<a href="${esc(hrefFor(page - 1))}" rel="prev">← ${t(locale, 'Sebelumnya', 'Previous')}</a>`)
    for (let n = 1; n <= pages; n += 1) {
      pagerLinks.push(n === page ? `<span class="current">${n}</span>` : `<a href="${esc(hrefFor(n))}">${n}</a>`)
    }
    if (page < pages) pagerLinks.push(`<a href="${esc(hrefFor(page + 1))}" rel="next">${t(locale, 'Berikutnya', 'Next')} →</a>`)
  }

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Blog',
      name: `${scope.siteName} Blog`,
      url: `${baseUrl}${blogBase}`,
      inLanguage: locale === 'en' ? 'en' : 'id-ID',
      blogPost: posts.map((post) => ({
        '@type': 'BlogPosting',
        headline: post.title,
        url: `${baseUrl}${blogBase}/${post.slug}`,
        datePublished: post.publishedAt ? new Date(post.publishedAt).toISOString() : undefined,
      })),
    },
    breadcrumbJsonLd([
      { name: scope.siteName, url: `${baseUrl}${scope.homeHref}` },
      { name: 'Blog', url: `${baseUrl}${blogBase}` },
      ...(activeCategory ? [{ name: activeCategory, url: canonical }] : []),
    ]),
  ]

  const body = `
<section class="hero">
  <h1>${activeCategory ? esc(activeCategory) : t(locale, 'Blog', 'Blog')}</h1>
  <p>${esc(
    activeCategory
      ? t(locale, `${total} artikel dalam kategori ini.`, `${total} articles in this category.`)
      : t(
          locale,
          'Panduan praktis seputar TOEFL ITP, TOEIC, IELTS, dan cara mempersiapkan ujian dengan lebih tenang.',
          'Practical guides on TOEFL ITP, TOEIC, IELTS, and preparing for exams with less stress.',
        ),
  )}</p>
</section>
<div class="chips">${chips}</div>
<section class="grid">${cards}</section>
${pagerLinks.length ? `<nav class="pager">${pagerLinks.join('')}</nav>` : ''}`

  return shell({
    locale,
    scope,
    title,
    description,
    canonical,
    listPath,
    alternateLocale: input.alternateLocale,
    alternateListPath: input.alternateListPath,
    alternates: input.alternates,
    head: jsonLd.map(jsonLdScript).join('\n'),
    body,
  })
}

/* ------------------------------ halaman artikel ------------------------------ */

export interface BlogPostPageInput {
  locale: BlogLocale
  scope: BlogScopeInfo
  baseUrl: string
  listPath: string
  post: BlogPostLike & { publishedAt?: Date | string | null; updatedAt?: Date | string | null }
  canonicalUrl: string
  alternateHref?: string | null
  alternates?: BlogAlternate[]
  related?: BlogPostCard[]
}

export function renderBlogPostPage(input: BlogPostPageInput): string {
  const { locale, scope, baseUrl, listPath, post, canonicalUrl } = input
  const pageTitle = post.seoTitle || `${post.title} — ${scope.siteName}`
  const description = post.seoDescription || post.excerpt || markdownToText(post.content).slice(0, 200)
  const image = post.ogImageUrl || post.coverImageUrl || null
  const absoluteImage = image ? (image.startsWith('http') ? image : `${baseUrl}${image}`) : null
  const contentHtml = renderMarkdown(post.content)
  const categoryHref = post.category
    ? `${listPath.replace(/\/kategori\/[^/]+$/, '')}/kategori/${post.categorySlug || ''}`
    : null

  const breadcrumbs = [
    { name: scope.siteName, url: `${baseUrl}${scope.homeHref}` },
    { name: 'Blog', url: `${baseUrl}${listPath}` },
    ...(post.category && categoryHref ? [{ name: post.category, url: `${baseUrl}${categoryHref}` }] : []),
  ]

  const head = [
    `<meta property="og:type" content="article" />`,
    absoluteImage ? `<meta property="og:image" content="${esc(absoluteImage)}" />` : '',
    absoluteImage ? `<meta name="twitter:image" content="${esc(absoluteImage)}" />` : '',
    post.publishedAt ? `<meta property="article:published_time" content="${new Date(post.publishedAt).toISOString()}" />` : '',
    post.updatedAt ? `<meta property="article:modified_time" content="${new Date(post.updatedAt).toISOString()}" />` : '',
    post.category ? `<meta property="article:section" content="${esc(post.category)}" />` : '',
    ...(post.tagsJson ?? []).slice(0, 6).map((tag) => `<meta property="article:tag" content="${esc(tag)}" />`),
    jsonLdScript(blogPostJsonLd({ post, url: canonicalUrl, baseUrl, siteName: scope.siteName, locale })),
    jsonLdScript(breadcrumbJsonLd(breadcrumbs)),
  ]
    .filter(Boolean)
    .join('\n')

  const body = `
<nav class="crumbs" aria-label="Breadcrumb">
  <a href="${esc(scope.homeHref)}">${esc(scope.siteName)}</a> / <a href="${esc(listPath)}">Blog</a>${
    post.category && categoryHref ? ` / <a href="${esc(categoryHref)}">${esc(post.category)}</a>` : ''
  }
</nav>
<article class="post">
  ${post.category ? `<span class="kicker">${esc(post.category)}</span>` : ''}
  <h1>${esc(post.title)}</h1>
  <div class="post-meta">
    <span>${esc(post.authorName || scope.siteName)}</span>
    ${post.publishedAt ? `<span>· ${esc(formatBlogDate(post.publishedAt, locale))}</span>` : ''}
    ${post.readingMinutes ? `<span>· ${post.readingMinutes} ${t(locale, 'menit baca', 'min read')}</span>` : ''}
  </div>
  ${post.coverImageUrl ? `<img class="post-cover" src="${esc(post.coverImageUrl)}" alt="" />` : ''}
  <div class="prose">${contentHtml}</div>
  <a class="back" href="${esc(listPath)}">← ${t(locale, 'Semua artikel', 'All articles')}</a>
</article>`

  return shell({
    locale,
    scope,
    title: pageTitle,
    description,
    canonical: canonicalUrl,
    listPath,
    alternates: input.alternates,
    head,
    body,
  })
}

/* ------------------------------ RSS & sitemap ------------------------------ */

export function renderRssFeed(input: {
  locale: BlogLocale
  scope: BlogScopeInfo
  baseUrl: string
  listPath: string
  posts: BlogPostCard[]
}): string {
  const { locale, scope, baseUrl, listPath, posts } = input
  const feedUrl = `${baseUrl}${listPath}/rss.xml`
  const items = posts
    .map((post) => {
      const url = `${baseUrl}${listPath}/${post.slug}`
      const pubDate = post.publishedAt ? new Date(post.publishedAt).toUTCString() : new Date().toUTCString()
      return `<item>
  <title>${esc(post.title)}</title>
  <link>${esc(url)}</link>
  <guid isPermaLink="true">${esc(url)}</guid>
  <pubDate>${pubDate}</pubDate>
  <description>${esc(post.excerpt)}</description>
</item>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>${esc(scope.siteName)} — Blog</title>
  <link>${esc(`${baseUrl}${listPath}`)}</link>
  <description>${esc(scope.description || `${scope.siteName} Blog`)}</description>
  <language>${locale === 'en' ? 'en' : 'id'}</language>
  <atom:link href="${esc(feedUrl)}" rel="self" type="application/rss+xml" />
${items}
</channel>
</rss>`
}

export interface SitemapEntry {
  loc: string
  lastmod?: string | null
}

export function renderUrlset(entries: SitemapEntry[]): string {
  const urls = entries
    .map(
      (entry) =>
        `  <url><loc>${esc(entry.loc)}</loc>${entry.lastmod ? `<lastmod>${esc(entry.lastmod)}</lastmod>` : ''}</url>`,
    )
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`
}

export function renderSitemapIndex(locs: string[]): string {
  const items = locs.map((loc) => `  <sitemap><loc>${esc(loc)}</loc></sitemap>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</sitemapindex>`
}
