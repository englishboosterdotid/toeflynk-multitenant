/**
 * Blog & SEO: helper murni yang dipakai bersama server (render halaman, sitemap,
 * RSS, JSON-LD) dan panel admin (pratinjau slug, estimasi waktu baca).
 * Tidak ada dependensi Node/DB di sini supaya bisa diuji langsung.
 */

export const BLOG_LOCALES = ['id', 'en'] as const
export type BlogLocale = (typeof BLOG_LOCALES)[number]

export const BLOG_LOCALE_LABEL: Record<BlogLocale, string> = { id: 'Bahasa Indonesia', en: 'English' }

export const BLOG_STATUSES = ['draft', 'published'] as const
export type BlogStatus = (typeof BLOG_STATUSES)[number]

export interface BlogPostLike {
  slug: string
  title: string
  excerpt: string
  content: string
  coverImageUrl?: string | null
  category?: string | null
  categorySlug?: string | null
  locale: string
  status?: string
  publishedAt?: Date | string | null
  updatedAt?: Date | string | null
  authorName?: string | null
  tagsJson?: string[]
  seoTitle?: string | null
  seoDescription?: string | null
  ogImageUrl?: string | null
  canonicalUrl?: string | null
  readingMinutes?: number | null
}

/* ------------------------------- URL blog ------------------------------- */

/** Prefix daftar blog: `/blog` (id) atau `/en/blog` (en). */
export function platformBlogBase(locale: string): string {
  return locale === 'en' ? '/en/blog' : '/blog'
}

/** Prefix blog tenant: `/<slug>/blog` (id) atau `/<slug>/en/blog` (en). */
export function tenantBlogBase(tenantSlug: string, locale: string): string {
  const base = `/${tenantSlug}${locale === 'en' ? '/en/blog' : '/blog'}`
  return base
}

export function blogBaseFor(scope: { tenantSlug?: string | null }, locale: string): string {
  return scope.tenantSlug ? tenantBlogBase(scope.tenantSlug, locale) : platformBlogBase(locale)
}

/** Path artikel: `<base>/<slug>`. */
export function blogPostPath(scope: { tenantSlug?: string | null }, locale: string, slug: string): string {
  return `${blogBaseFor(scope, locale)}/${slug}`
}

/** Path arsip kategori (memakai slug kategori yang di-slugify). */
export function blogCategoryPath(scope: { tenantSlug?: string | null }, locale: string, category: string): string {
  return `${blogBaseFor(scope, locale)}/kategori/${slugify(category)}`
}

/* ------------------------------- teks dasar ------------------------------- */

/** Slug URL dari judul/kategori: huruf kecil, angka, tanda hubung. */
export function slugify(input: string, maxLength = 80): string {
  const base = String(input ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
  const trimmed = base.slice(0, maxLength).replace(/-+$/g, '')
  return trimmed || 'artikel'
}

export function isValidBlogSlug(slug: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length >= 2 && slug.length <= 90
}

/* ------------------------------ markdown aman ------------------------------ */

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch)
}

/** URL hanya boleh http(s), mailto, path relatif tunggal, atau anchor. */
function safeHref(raw: string): string | null {
  const url = raw.trim()
  if (!url) return null
  if (/^https?:\/\//i.test(url)) return url
  if (/^mailto:[^\s]+$/i.test(url)) return url
  if (url.startsWith('/') && !url.startsWith('//')) return url
  if (url.startsWith('#')) return url
  return null
}

function renderInline(raw: string): string {
  const escaped = escapeHtml(raw)
  // simpan code span supaya isinya tidak diproses sebagai markdown lain
  const codeSpans: string[] = []
  const withPlaceholders = escaped.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    codeSpans.push(`<code>${code}</code>`)
    return `\u0000${codeSpans.length - 1}\u0000`
  })

  let out = withPlaceholders
    // gambar: ![alt](url)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, alt: string, url: string) => {
      const href = safeHref(url.replace(/&amp;/g, '&'))
      if (!href || href.startsWith('mailto:') || href.startsWith('#')) return match
      return `<img src="${escapeHtml(href)}" alt="${alt}" loading="lazy" />`
    })
    // tautan: [teks](url)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, text: string, url: string) => {
      const href = safeHref(url.replace(/&amp;/g, '&'))
      if (!href) return match
      const external = /^https?:\/\//i.test(href)
      const rel = external ? ' rel="noopener noreferrer"' : ''
      return `<a href="${escapeHtml(href)}"${rel}>${text}</a>`
    })
    // tebal lalu miring
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')

  // placeholder code span dikembalikan
  out = out.replace(/\u0000(\d+)\u0000/g, (_m, idx: string) => codeSpans[Number(idx)] ?? '')
  return out
}

/**
 * Render markdown subset yang aman (HTML di-escape lebih dulu, URL divalidasi).
 * Didukung: heading `##`, paragraf, daftar `-`/`1.`, kutipan `>`, garis `---`,
 * blok kode ```, tebal, miring, `kode`, tautan, gambar.
 */
export function renderMarkdown(markdown: string): string {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')
  const html: string[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    // blok kode berpagar
    if (/^```/.test(line.trim())) {
      const lang = line.trim().slice(3).trim().replace(/[^a-z0-9_-]/gi, '')
      const code: string[] = []
      i += 1
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        code.push(lines[i])
        i += 1
      }
      i += 1 // lewati penutup ```
      const cls = lang ? ` class="language-${lang}"` : ''
      html.push(`<pre><code${cls}>${escapeHtml(code.join('\n'))}</code></pre>`)
      continue
    }

    // baris kosong
    if (!line.trim()) {
      i += 1
      continue
    }

    // garis horizontal
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) {
      html.push('<hr />')
      i += 1
      continue
    }

    // heading (h1 di dalam konten diturunkan ke h2 agar h1 tetap judul halaman)
    const heading = /^(#{1,4})\s+(.*)$/.exec(line)
    if (heading) {
      const level = Math.min(4, Math.max(2, heading[1].length + 1))
      html.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`)
      i += 1
      continue
    }

    // kutipan
    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ''))
        i += 1
      }
      html.push(`<blockquote><p>${renderInline(quote.join(' '))}</p></blockquote>`)
      continue
    }

    // daftar tidak berurutan
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''))
        i += 1
      }
      html.push(`<ul>${items.map((item) => `<li>${renderInline(item)}</li>`).join('')}</ul>`)
      continue
    }

    // daftar berurutan
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''))
        i += 1
      }
      html.push(`<ol>${items.map((item) => `<li>${renderInline(item)}</li>`).join('')}</ol>`)
      continue
    }

    // paragraf: kumpulkan baris sampai baris kosong atau blok lain
    const paragraph: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i].trim()) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^\s*([-*_])\s*(\1\s*){2,}$/.test(lines[i])
    ) {
      paragraph.push(lines[i].trim())
      i += 1
    }
    html.push(`<p>${renderInline(paragraph.join(' '))}</p>`)
  }

  return html.join('\n')
}

/** Teks polos dari markdown (untuk meta description, cuplikan, hitung kata). */
export function markdownToText(markdown: string): string {
  return String(markdown ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function readingMinutes(markdown: string): number {
  const words = markdownToText(markdown).split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.round(words / 200))
}

/** Cuplikan otomatis dari konten bila admin mengosongkan excerpt. */
export function autoExcerpt(markdown: string, maxLength = 160): string {
  const text = markdownToText(markdown)
  if (text.length <= maxLength) return text
  const cut = text.slice(0, maxLength)
  const lastSpace = cut.lastIndexOf(' ')
  const base = lastSpace >= Math.floor(maxLength * 0.5) ? cut.slice(0, lastSpace) : cut
  return `${base.replace(/[,.;:\s]+$/g, '')}…`
}

/* --------------------------- tanggal & label baca --------------------------- */

export function formatBlogDate(value: Date | string | null | undefined, locale = 'id'): string {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(locale === 'en' ? 'en-US' : 'id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

/** Estimasi SEO sederhana untuk panel admin: panjang judul & deskripsi. */
export function seoLengthHint(value: string, min: number, max: number): 'short' | 'ok' | 'long' {
  const len = value.trim().length
  if (len < min) return 'short'
  if (len > max) return 'long'
  return 'ok'
}
