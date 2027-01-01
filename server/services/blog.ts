/**
 * Blog platform (tenantId null) dan blog tenant (tenantId terisi).
 * Semua akses DB blog lewat sini; render halaman publik ada di blog-pages.ts.
 */
import { and, asc, desc, eq, ilike, ne, or, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { blogPosts } from '../db/schema'
import { newId } from '../lib/ids'
import {
  BLOG_LOCALES,
  autoExcerpt,
  isValidBlogSlug,
  readingMinutes,
  slugify,
  type BlogLocale,
  type BlogStatus,
} from '../../shared/blog'

export class BlogError extends Error {
  status: number
  code?: string
  constructor(message: string, status = 400, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface BlogPostInput {
  locale?: string
  slug?: string
  title?: string
  excerpt?: string
  content?: string
  coverImageUrl?: string | null
  category?: string
  tags?: string[]
  authorName?: string
  seoTitle?: string | null
  seoDescription?: string | null
  ogImageUrl?: string | null
  canonicalUrl?: string | null
  status?: string
  publishedAt?: string | Date | null
}

export type BlogPostRow = typeof blogPosts.$inferSelect

function normalizeLocale(locale: string | undefined | null): BlogLocale {
  return locale === 'en' ? 'en' : 'id'
}

function normalizeStatus(status: string | undefined | null): BlogStatus {
  return status === 'published' ? 'published' : 'draft'
}

function parseDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return []
  return [...new Set(tags.map((tag) => String(tag).trim()).filter((tag) => tag.length > 0 && tag.length <= 40))].slice(0, 12)
}

function scopeWhere(tenantId: string | null) {
  return tenantId ? eq(blogPosts.tenantId, tenantId) : sql`${blogPosts.tenantId} is null`
}

function normalizeUrl(value: string | null | undefined): string | null {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) return null
  if (trimmed.length > 500) throw new BlogError('URL terlalu panjang (maksimal 500 karakter)', 422)
  if (!/^(https?:\/\/|\/)/i.test(trimmed)) {
    throw new BlogError('URL harus diawali http(s):// atau /', 422)
  }
  return trimmed
}

async function assertSlugFree(tenantId: string | null, locale: BlogLocale, slug: string, excludeId?: string) {
  const conditions = [scopeWhere(tenantId), eq(blogPosts.locale, locale), eq(blogPosts.slug, slug)]
  if (excludeId) conditions.push(ne(blogPosts.id, excludeId))
  const [existing] = await db
    .select({ id: blogPosts.id })
    .from(blogPosts)
    .where(and(...conditions))
    .limit(1)
  if (existing) {
    throw new BlogError('Slug sudah dipakai artikel lain pada bahasa ini. Pilih slug yang berbeda.', 409, 'duplicate_slug')
  }
}

/* ------------------------------ admin: baca ------------------------------ */

export async function listAdminPosts(
  tenantId: string | null,
  opts: { status?: string; q?: string; locale?: string; page?: number; limit?: number } = {},
) {
  const page = Math.max(1, Math.floor(opts.page ?? 1))
  const limit = Math.min(100, Math.max(1, Math.floor(opts.limit ?? 20)))
  const conditions = [scopeWhere(tenantId)]
  if (opts.status === 'draft' || opts.status === 'published') conditions.push(eq(blogPosts.status, opts.status))
  if (opts.locale === 'id' || opts.locale === 'en') conditions.push(eq(blogPosts.locale, opts.locale))
  const q = opts.q?.trim()
  if (q) {
    const like = `%${q.replace(/[%_]/g, '\\$&')}%`
    conditions.push(or(ilike(blogPosts.title, like), ilike(blogPosts.slug, like), ilike(blogPosts.category, like))!)
  }

  const where = and(...conditions)
  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        id: blogPosts.id,
        tenantId: blogPosts.tenantId,
        locale: blogPosts.locale,
        slug: blogPosts.slug,
        title: blogPosts.title,
        excerpt: blogPosts.excerpt,
        coverImageUrl: blogPosts.coverImageUrl,
        category: blogPosts.category,
        categorySlug: blogPosts.categorySlug,
        tagsJson: blogPosts.tagsJson,
        authorName: blogPosts.authorName,
        seoTitle: blogPosts.seoTitle,
        seoDescription: blogPosts.seoDescription,
        ogImageUrl: blogPosts.ogImageUrl,
        canonicalUrl: blogPosts.canonicalUrl,
        status: blogPosts.status,
        publishedAt: blogPosts.publishedAt,
        readingMinutes: blogPosts.readingMinutes,
        createdAt: blogPosts.createdAt,
        updatedAt: blogPosts.updatedAt,
      })
      .from(blogPosts)
      .where(where)
      .orderBy(desc(blogPosts.updatedAt), desc(blogPosts.createdAt))
      .limit(limit)
      .offset((page - 1) * limit),
    db.select({ n: sql<number>`count(*)::int` }).from(blogPosts).where(where),
  ])

  return { posts: rows, total: totalRow?.n ?? 0, page, limit }
}

export async function getAdminPost(tenantId: string | null, id: string): Promise<BlogPostRow> {
  const [row] = await db
    .select()
    .from(blogPosts)
    .where(and(scopeWhere(tenantId), eq(blogPosts.id, id)))
    .limit(1)
  if (!row) throw new BlogError('Artikel tidak ditemukan', 404)
  return row
}

/* ------------------------------ admin: tulis ------------------------------ */

export async function createBlogPost(
  tenantId: string | null,
  input: BlogPostInput,
  actorId: string | null,
): Promise<BlogPostRow> {
  const title = String(input.title ?? '').trim()
  if (title.length < 3) throw new BlogError('Judul minimal 3 karakter', 422)
  if (title.length > 160) throw new BlogError('Judul maksimal 160 karakter', 422)
  const content = String(input.content ?? '').trim()
  if (content.length < 20) throw new BlogError('Isi artikel minimal 20 karakter', 422)
  if (content.length > 120_000) throw new BlogError('Isi artikel terlalu panjang (maksimal 120.000 karakter)', 422)

  const locale = normalizeLocale(input.locale)
  const slug = (input.slug?.trim() || slugify(title)).toLowerCase()
  if (!isValidBlogSlug(slug)) throw new BlogError('Slug hanya boleh huruf kecil, angka, dan tanda hubung (2–90 karakter)', 422)
  await assertSlugFree(tenantId, locale, slug)

  const status = normalizeStatus(input.status)
  const category = String(input.category ?? '').trim().slice(0, 60)
  const publishedAt = parseDate(input.publishedAt) ?? (status === 'published' ? new Date() : null)
  const excerptInput = String(input.excerpt ?? '').trim()
  const now = new Date()

  const [row] = await db
    .insert(blogPosts)
    .values({
      id: newId('blg'),
      tenantId,
      locale,
      slug,
      title,
      excerpt: (excerptInput || autoExcerpt(content)).slice(0, 320),
      content,
      coverImageUrl: normalizeUrl(input.coverImageUrl),
      category,
      categorySlug: category ? slugify(category) : '',
      tagsJson: normalizeTags(input.tags),
      authorName: String(input.authorName ?? '').trim().slice(0, 80),
      seoTitle: String(input.seoTitle ?? '').trim().slice(0, 200) || null,
      seoDescription: String(input.seoDescription ?? '').trim().slice(0, 400) || null,
      ogImageUrl: normalizeUrl(input.ogImageUrl),
      canonicalUrl: normalizeUrl(input.canonicalUrl),
      status,
      publishedAt,
      readingMinutes: readingMinutes(content),
      createdBy: actorId,
      updatedBy: actorId,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
  return row
}

export async function updateBlogPost(
  tenantId: string | null,
  id: string,
  input: BlogPostInput,
  actorId: string | null,
): Promise<BlogPostRow> {
  const existing = await getAdminPost(tenantId, id)

  const title = input.title !== undefined ? String(input.title).trim() : existing.title
  if (title.length < 3) throw new BlogError('Judul minimal 3 karakter', 422)
  if (title.length > 160) throw new BlogError('Judul maksimal 160 karakter', 422)

  const content = input.content !== undefined ? String(input.content).trim() : existing.content
  if (content.length < 20) throw new BlogError('Isi artikel minimal 20 karakter', 422)
  if (content.length > 120_000) throw new BlogError('Isi artikel terlalu panjang (maksimal 120.000 karakter)', 422)

  const locale = input.locale !== undefined ? normalizeLocale(input.locale) : (existing.locale as BlogLocale)
  const slug = (input.slug !== undefined ? input.slug.trim() || slugify(title) : existing.slug).toLowerCase()
  if (!isValidBlogSlug(slug)) throw new BlogError('Slug hanya boleh huruf kecil, angka, dan tanda hubung (2–90 karakter)', 422)
  if (slug !== existing.slug || locale !== existing.locale) {
    await assertSlugFree(tenantId, locale, slug, id)
  }

  const status = input.status !== undefined ? normalizeStatus(input.status) : (existing.status as BlogStatus)
  const category = input.category !== undefined ? String(input.category).trim().slice(0, 60) : existing.category
  const excerptInput = input.excerpt !== undefined ? String(input.excerpt).trim() : existing.excerpt

  let publishedAt = input.publishedAt !== undefined ? parseDate(input.publishedAt) : existing.publishedAt
  if (status === 'published' && !publishedAt) publishedAt = new Date()
  if (status === 'draft' && input.publishedAt === null) publishedAt = null

  const [row] = await db
    .update(blogPosts)
    .set({
      locale,
      slug,
      title,
      excerpt: (excerptInput || autoExcerpt(content)).slice(0, 320),
      content,
      coverImageUrl: input.coverImageUrl !== undefined ? normalizeUrl(input.coverImageUrl) : existing.coverImageUrl,
      category,
      categorySlug: category ? slugify(category) : '',
      tagsJson: input.tags !== undefined ? normalizeTags(input.tags) : existing.tagsJson,
      authorName: input.authorName !== undefined ? String(input.authorName).trim().slice(0, 80) : existing.authorName,
      seoTitle: input.seoTitle !== undefined ? String(input.seoTitle ?? '').trim().slice(0, 200) || null : existing.seoTitle,
      seoDescription:
        input.seoDescription !== undefined
          ? String(input.seoDescription ?? '').trim().slice(0, 400) || null
          : existing.seoDescription,
      ogImageUrl: input.ogImageUrl !== undefined ? normalizeUrl(input.ogImageUrl) : existing.ogImageUrl,
      canonicalUrl: input.canonicalUrl !== undefined ? normalizeUrl(input.canonicalUrl) : existing.canonicalUrl,
      status,
      publishedAt,
      readingMinutes: readingMinutes(content),
      updatedBy: actorId,
      updatedAt: new Date(),
    })
    .where(and(scopeWhere(tenantId), eq(blogPosts.id, id)))
    .returning()
  return row
}

export async function deleteBlogPost(tenantId: string | null, id: string): Promise<void> {
  const existing = await getAdminPost(tenantId, id)
  await db.delete(blogPosts).where(and(scopeWhere(tenantId), eq(blogPosts.id, existing.id)))
}

/* ------------------------------ publik: baca ------------------------------ */

export async function listPublishedPosts(
  tenantId: string | null,
  opts: { locale?: string; categorySlug?: string; page?: number; limit?: number } = {},
) {
  const locale = normalizeLocale(opts.locale)
  const page = Math.max(1, Math.floor(opts.page ?? 1))
  const limit = Math.min(48, Math.max(1, Math.floor(opts.limit ?? 9)))
  const conditions = [scopeWhere(tenantId), eq(blogPosts.status, 'published'), eq(blogPosts.locale, locale)]
  if (opts.categorySlug) conditions.push(eq(blogPosts.categorySlug, opts.categorySlug))
  const where = and(...conditions)

  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        id: blogPosts.id,
        locale: blogPosts.locale,
        slug: blogPosts.slug,
        title: blogPosts.title,
        excerpt: blogPosts.excerpt,
        coverImageUrl: blogPosts.coverImageUrl,
        category: blogPosts.category,
        categorySlug: blogPosts.categorySlug,
        tagsJson: blogPosts.tagsJson,
        authorName: blogPosts.authorName,
        readingMinutes: blogPosts.readingMinutes,
        publishedAt: blogPosts.publishedAt,
        updatedAt: blogPosts.updatedAt,
      })
      .from(blogPosts)
      .where(where)
      .orderBy(desc(blogPosts.publishedAt), desc(blogPosts.createdAt))
      .limit(limit)
      .offset((page - 1) * limit),
    db.select({ n: sql<number>`count(*)::int` }).from(blogPosts).where(where),
  ])

  const total = totalRow?.n ?? 0
  return { posts: rows, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) }
}

export async function getPublishedPost(
  tenantId: string | null,
  locale: string,
  slug: string,
): Promise<BlogPostRow | null> {
  const [row] = await db
    .select()
    .from(blogPosts)
    .where(
      and(
        scopeWhere(tenantId),
        eq(blogPosts.status, 'published'),
        eq(blogPosts.locale, normalizeLocale(locale)),
        eq(blogPosts.slug, slug),
      ),
    )
    .limit(1)
  return row ?? null
}

/** Apakah artikel dengan slug sama tersedia dalam bahasa lain (untuk hreflang). */
export async function hasPublishedTranslation(
  tenantId: string | null,
  locale: string,
  slug: string,
): Promise<boolean> {
  const other = normalizeLocale(locale) === 'en' ? 'id' : 'en'
  const [row] = await db
    .select({ id: blogPosts.id })
    .from(blogPosts)
    .where(
      and(
        scopeWhere(tenantId),
        eq(blogPosts.status, 'published'),
        eq(blogPosts.locale, other),
        eq(blogPosts.slug, slug),
      ),
    )
    .limit(1)
  return Boolean(row)
}

export async function listPublishedCategories(tenantId: string | null, locale: string) {
  const rows = await db
    .select({
      category: blogPosts.category,
      categorySlug: blogPosts.categorySlug,
      count: sql<number>`count(*)::int`,
    })
    .from(blogPosts)
    .where(
      and(
        scopeWhere(tenantId),
        eq(blogPosts.status, 'published'),
        eq(blogPosts.locale, normalizeLocale(locale)),
        ne(blogPosts.categorySlug, ''),
      ),
    )
    .groupBy(blogPosts.category, blogPosts.categorySlug)
    .orderBy(asc(blogPosts.category))
  return rows
}

export { BLOG_LOCALES }
