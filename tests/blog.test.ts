import { describe, expect, test } from 'bun:test'
import {
  autoExcerpt,
  blogBaseFor,
  blogCategoryPath,
  blogPostPath,
  isValidBlogSlug,
  markdownToText,
  platformBlogBase,
  readingMinutes,
  renderMarkdown,
  slugify,
  tenantBlogBase,
} from '../shared/blog'
import {
  blogPostJsonLd,
  breadcrumbJsonLd,
  jsonLdScript,
  renderBlogListPage,
  renderBlogPostPage,
  renderRssFeed,
  renderSitemapIndex,
  renderUrlset,
  type BlogScopeInfo,
} from '../server/services/blog-pages'
import { customDomainRoute } from '../server/services/custom-domain'

const scope: BlogScopeInfo = {
  tenantSlug: null,
  siteName: 'Toeflynk',
  primary: '#1d4ed8',
  homeHref: '/',
  description: 'Panduan ujian',
}

const samplePost = {
  slug: 'panduan-toefl-itp',
  title: 'Panduan TOEFL ITP untuk Pemula',
  excerpt: 'Ringkasan singkat tentang struktur ujian TOEFL ITP.',
  content: '## Struktur ujian\n\nListening, structure, dan reading. **Total 140 soal**.\n\n- Listening 50 soal\n- Structure 40 soal\n- Reading 50 soal',
  category: 'TOEFL ITP',
  categorySlug: 'toefl-itp',
  locale: 'id',
  authorName: 'Tim Toeflynk',
  readingMinutes: 2,
  publishedAt: new Date('2027-01-02T08:00:00Z'),
  updatedAt: new Date('2027-01-03T08:00:00Z'),
}

describe('blog: slug & URL', () => {
  test('slugify menormalkan judul menjadi slug aman', () => {
    expect(slugify('Panduan Lengkap TOEFL ITP 2027!')).toBe('panduan-lengkap-toefl-itp-2027')
    expect(slugify('  Skor & Strategi: IELTS  ')).toBe('skor-strategi-ielts')
    expect(slugify('Café naïve')).toBe('cafe-naive')
    expect(slugify('!!!')).toBe('artikel')
    expect(slugify('a'.repeat(200)).length).toBeLessThanOrEqual(80)
  })

  test('isValidBlogSlug menolak slug tidak wajar', () => {
    expect(isValidBlogSlug('panduan-toefl')).toBe(true)
    expect(isValidBlogSlug('Panduan-Toefl')).toBe(false)
    expect(isValidBlogSlug('a')).toBe(false)
    expect(isValidBlogSlug('spasi tidak boleh')).toBe(false)
    expect(isValidBlogSlug('-awalan-tanda-hubung')).toBe(false)
  })

  test('path blog platform & tenant per bahasa', () => {
    expect(platformBlogBase('id')).toBe('/blog')
    expect(platformBlogBase('en')).toBe('/en/blog')
    expect(platformBlogBase('fr')).toBe('/blog')
    expect(tenantBlogBase('lpkcerdas', 'id')).toBe('/lpkcerdas/blog')
    expect(tenantBlogBase('lpkcerdas', 'en')).toBe('/lpkcerdas/en/blog')
    expect(blogPostPath({ tenantSlug: null }, 'id', 'panduan-toefl-itp')).toBe('/blog/panduan-toefl-itp')
    expect(blogPostPath({ tenantSlug: 'lpkcerdas' }, 'en', 'toefl-guide')).toBe('/lpkcerdas/en/blog/toefl-guide')
    expect(blogBaseFor({ tenantSlug: null }, 'en')).toBe('/en/blog')
    expect(blogCategoryPath({ tenantSlug: 'lpkcerdas' }, 'id', 'TOEFL ITP')).toBe('/lpkcerdas/blog/kategori/toefl-itp')
  })
})

describe('blog: markdown aman', () => {
  test('heading, paragraf, daftar, dan penekanan', () => {
    const html = renderMarkdown('## Struktur\n\nBaris satu **tebal** dan *miring*.\n\n- satu\n- dua\n\n1. pertama\n2. kedua')
    expect(html).toContain('<h3>Struktur</h3>')
    expect(html).toContain('<p>Baris satu <strong>tebal</strong> dan <em>miring</em>.</p>')
    expect(html).toContain('<ul><li>satu</li><li>dua</li></ul>')
    expect(html).toContain('<ol><li>pertama</li><li>kedua</li></ol>')
  })

  test('HTML mentah di-escape dan skrip tidak ikut dirender', () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\nTeks <b>tebal</b> biasa.')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&lt;b&gt;tebal&lt;/b&gt;')
  })

  test('tautan berbahaya ditolak, tautan aman diberi rel', () => {
    const html = renderMarkdown('[klik](javascript:alert(1)) [situs](https://contoh.id/a?b=1) [lokal](/blog)')
    expect(html).not.toContain('href="javascript')
    expect(html).toContain('href="https://contoh.id/a?b=1" rel="noopener noreferrer"')
    expect(html).toContain('href="/blog"')
  })

  test('gambar, blok kode, kutipan, dan garis', () => {
    const html = renderMarkdown('![cover](https://cdn.contoh.id/a.png)\n\n> kutipan penting\n\n---\n\n```js\nconst x = 1 < 2\n```')
    expect(html).toContain('<img src="https://cdn.contoh.id/a.png" alt="cover" loading="lazy" />')
    expect(html).toContain('<blockquote><p>kutipan penting</p></blockquote>')
    expect(html).toContain('<hr />')
    expect(html).toContain('<pre><code class="language-js">const x = 1 &lt; 2</code></pre>')
  })

  test('code span tidak diproses sebagai markdown lain', () => {
    const html = renderMarkdown('Pakai `**bukan tebal**` di sini.')
    expect(html).toContain('<code>**bukan tebal**</code>')
    expect(html).not.toContain('<strong>')
  })

  test('markdownToText, autoExcerpt, dan readingMinutes', () => {
    const text = markdownToText('## Judul\n\n**Tebal** dan [tautan](https://a.id).')
    expect(text).toBe('Judul Tebal dan tautan.')
    expect(autoExcerpt('Satu dua tiga empat lima', 12)).toBe('Satu dua…')
    expect(autoExcerpt('Pendek', 50)).toBe('Pendek')
    expect(readingMinutes('kata '.repeat(401))).toBe(2)
    expect(readingMinutes('')).toBe(1)
  })
})

describe('blog: SEO & halaman publik', () => {
  test('JSON-LD BlogPosting memuat data wajib', () => {
    const ld = blogPostJsonLd({
      post: samplePost,
      url: 'https://toeflynk.com/blog/panduan-toefl-itp',
      baseUrl: 'https://toeflynk.com',
      siteName: 'Toeflynk',
      locale: 'id',
    })
    expect(ld['@type']).toBe('BlogPosting')
    expect(ld.headline).toBe(samplePost.title)
    expect(ld.inLanguage).toBe('id-ID')
    expect(ld.datePublished).toBe('2027-01-02T08:00:00.000Z')
    expect(ld.author.name).toBe('Tim Toeflynk')
    expect(ld.publisher.name).toBe('Toeflynk')
  })

  test('jsonLdScript meng-escape tanda kurang dari', () => {
    const script = jsonLdScript({ name: '</script><script>alert(1)</script>' })
    expect(script).not.toContain('</script><script>alert(1)')
    expect(script).toContain('\\u003c/script>')
  })

  test('breadcrumb JSON-LD berurutan', () => {
    const ld = breadcrumbJsonLd([
      { name: 'Toeflynk', url: 'https://toeflynk.com/' },
      { name: 'Blog', url: 'https://toeflynk.com/blog' },
    ])
    expect(ld['@type']).toBe('BreadcrumbList')
    expect(ld.itemListElement[1].position).toBe(2)
  })

  test('halaman artikel: canonical, meta, JSON-LD, dan konten ter-render', () => {
    const html = renderBlogPostPage({
      locale: 'id',
      scope,
      baseUrl: 'https://toeflynk.com',
      listPath: '/blog',
      post: samplePost,
      canonicalUrl: 'https://toeflynk.com/blog/panduan-toefl-itp',
      alternates: [
        { hreflang: 'id', href: 'https://toeflynk.com/blog/panduan-toefl-itp' },
        { hreflang: 'en', href: 'https://toeflynk.com/en/blog/panduan-toefl-itp' },
      ],
    })
    expect(html).toContain('<link rel="canonical" href="https://toeflynk.com/blog/panduan-toefl-itp" />')
    expect(html).toContain('<meta property="og:type" content="article" />')
    expect(html).toContain('article:published_time')
    expect(html).toContain('"@type":"BlogPosting"')
    expect(html).toContain('"@type":"BreadcrumbList"')
    expect(html).toContain('<h3>Struktur ujian</h3>')
    expect(html).toContain('hreflang="en"')
    expect(html).toContain('/blog/rss.xml')
  })

  test('halaman daftar: kartu artikel, kanal kategori, dan paginasi', () => {
    const html = renderBlogListPage({
      locale: 'id',
      scope,
      baseUrl: 'https://toeflynk.com',
      listPath: '/blog',
      posts: [samplePost],
      total: 12,
      page: 2,
      pages: 3,
      categories: [{ category: 'TOEFL ITP', categorySlug: 'toefl-itp', count: 4 }],
      activeCategory: null,
    })
    expect(html).toContain('href="/blog/panduan-toefl-itp"')
    expect(html).toContain('href="/blog/kategori/toefl-itp"')
    expect(html).toContain('rel="prev"')
    expect(html).toContain('rel="next"')
    expect(html).toContain('?page=3')
    expect(html).toContain('"@type":"Blog"')
  })

  test('halaman daftar meng-escape judul artikel', () => {
    const html = renderBlogListPage({
      locale: 'id',
      scope,
      baseUrl: 'https://toeflynk.com',
      listPath: '/blog',
      posts: [{ ...samplePost, title: '<img src=x onerror=alert(1)>' }],
      total: 1,
      page: 1,
      pages: 1,
      categories: [],
    })
    expect(html).not.toContain('<img src=x onerror')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  test('RSS memuat item dan URL absolut', () => {
    const xml = renderRssFeed({
      locale: 'id',
      scope,
      baseUrl: 'https://toeflynk.com',
      listPath: '/blog',
      posts: [samplePost],
    })
    expect(xml).toContain('<rss version="2.0"')
    expect(xml).toContain('<link>https://toeflynk.com/blog/panduan-toefl-itp</link>')
    expect(xml).toContain('<guid isPermaLink="true">https://toeflynk.com/blog/panduan-toefl-itp</guid>')
    expect(xml).toContain('<title>Panduan TOEFL ITP untuk Pemula</title>')
  })

  test('sitemap urlset & index valid', () => {
    const set = renderUrlset([{ loc: 'https://toeflynk.com/blog/a', lastmod: '2027-01-02T00:00:00.000Z' }])
    expect(set).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')
    expect(set).toContain('<lastmod>2027-01-02T00:00:00.000Z</lastmod>')
    const index = renderSitemapIndex(['https://toeflynk.com/sitemap-pages.xml', 'https://toeflynk.com/lpkcerdas/sitemap.xml'])
    expect(index).toContain('<sitemapindex')
    expect(index).toContain('<loc>https://toeflynk.com/lpkcerdas/sitemap.xml</loc>')
  })

  test('domain kustom mengarahkan /blog dan /en/blog ke prefix tenant', () => {
    expect(customDomainRoute('/blog', '', 'englishbooster')).toEqual({ action: 'redirect', location: '/englishbooster/blog' })
    expect(customDomainRoute('/blog/panduan', '', 'englishbooster')).toEqual({
      action: 'redirect',
      location: '/englishbooster/blog/panduan',
    })
    expect(customDomainRoute('/en/blog/panduan', '?page=2', 'englishbooster')).toEqual({
      action: 'redirect',
      location: '/englishbooster/en/blog/panduan?page=2',
    })
  })
})
