/**
 * Panel admin blog: superadmin mengelola blog platform (`/api/admin/blog`),
 * reseller mengelola blog tenant (`/api/t/:slug/admin/blog`).
 */
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../middleware/auth'
import { requireSuperadmin, requireTenantAdmin } from '../middleware/auth'
import { recordAudit } from '../services/audit'
import {
  BlogError,
  createBlogPost,
  deleteBlogPost,
  getAdminPost,
  listAdminPosts,
  updateBlogPost,
} from '../services/blog'
import { blogPostPath } from '../../shared/blog'

const postSchema = z.object({
  title: z.string().trim().min(3, 'Judul minimal 3 karakter').max(160, 'Judul maksimal 160 karakter'),
  slug: z.string().trim().max(90).optional(),
  locale: z.enum(['id', 'en']).optional(),
  excerpt: z.string().max(320, 'Ringkasan maksimal 320 karakter').optional(),
  content: z.string().min(20, 'Isi artikel minimal 20 karakter').max(120_000, 'Isi artikel terlalu panjang'),
  coverImageUrl: z.string().max(500).nullable().optional(),
  category: z.string().max(60).optional(),
  tags: z.array(z.string().max(40)).max(12).optional(),
  authorName: z.string().max(80).optional(),
  seoTitle: z.string().max(200).nullable().optional(),
  seoDescription: z.string().max(400).nullable().optional(),
  ogImageUrl: z.string().max(500).nullable().optional(),
  canonicalUrl: z.string().max(500).nullable().optional(),
  status: z.enum(['draft', 'published']).optional(),
  publishedAt: z.string().nullable().optional(),
})

const patchSchema = postSchema.partial()

function withUrl<T extends { locale: string; slug: string; status: string }>(tenantSlug: string | null, post: T) {
  return {
    ...post,
    url: post.status === 'published' ? blogPostPath({ tenantSlug }, post.locale, post.slug) : null,
  }
}

function handleError(c: any, err: unknown) {
  if (err instanceof BlogError) return c.json({ error: err.message, code: err.code }, err.status as any)
  throw err
}

function registerBlogAdminRoutes(router: Hono<AppEnv>, tenantIdOf: (c: any) => string | null) {
  router.get('/', async (c) => {
    const tenantId = tenantIdOf(c)
    const result = await listAdminPosts(tenantId, {
      status: c.req.query('status'),
      q: c.req.query('q'),
      locale: c.req.query('locale'),
      page: Number(c.req.query('page') ?? 1),
      limit: Number(c.req.query('limit') ?? 20),
    })
    const tenant = c.get('tenant') as { slug?: string } | undefined
    const tenantSlug = tenant?.slug ?? null
    return c.json({ ...result, posts: result.posts.map((post) => withUrl(tenantSlug, post)) })
  })

  router.post('/', async (c) => {
    try {
      const tenantId = tenantIdOf(c)
      const user = c.get('user')!
      const body = postSchema.parse(await c.req.json())
      const post = await createBlogPost(tenantId, body, user.id)
      await recordAudit({
        tenantId,
        actorId: user.id,
        action: 'blog.create',
        entity: 'blog_post',
        entityId: post.id,
        after: { title: post.title, slug: post.slug, locale: post.locale, status: post.status },
        ip: c.req.header('x-forwarded-for') ?? null,
      })
      const tenant = c.get('tenant') as { slug?: string } | undefined
      return c.json({ post: withUrl(tenant?.slug ?? null, post) }, 201)
    } catch (err) {
      return handleError(c, err)
    }
  })

  router.get('/:id', async (c) => {
    try {
      const tenantId = tenantIdOf(c)
      const post = await getAdminPost(tenantId, c.req.param('id'))
      const tenant = c.get('tenant') as { slug?: string } | undefined
      return c.json({ post: withUrl(tenant?.slug ?? null, post) })
    } catch (err) {
      return handleError(c, err)
    }
  })

  router.patch('/:id', async (c) => {
    try {
      const tenantId = tenantIdOf(c)
      const user = c.get('user')!
      const id = c.req.param('id')
      const before = await getAdminPost(tenantId, id)
      const body = patchSchema.parse(await c.req.json())
      const post = await updateBlogPost(tenantId, id, body, user.id)
      await recordAudit({
        tenantId,
        actorId: user.id,
        action: 'blog.update',
        entity: 'blog_post',
        entityId: post.id,
        before: { title: before.title, slug: before.slug, locale: before.locale, status: before.status },
        after: { title: post.title, slug: post.slug, locale: post.locale, status: post.status },
        ip: c.req.header('x-forwarded-for') ?? null,
      })
      const tenant = c.get('tenant') as { slug?: string } | undefined
      return c.json({ post: withUrl(tenant?.slug ?? null, post) })
    } catch (err) {
      return handleError(c, err)
    }
  })

  router.delete('/:id', async (c) => {
    try {
      const tenantId = tenantIdOf(c)
      const user = c.get('user')!
      const id = c.req.param('id')
      const before = await getAdminPost(tenantId, id)
      await deleteBlogPost(tenantId, id)
      await recordAudit({
        tenantId,
        actorId: user.id,
        action: 'blog.delete',
        entity: 'blog_post',
        entityId: id,
        before: { title: before.title, slug: before.slug, locale: before.locale, status: before.status },
        ip: c.req.header('x-forwarded-for') ?? null,
      })
      return c.json({ ok: true })
    } catch (err) {
      return handleError(c, err)
    }
  })
}

export const superBlogRoutes = new Hono<AppEnv>()
superBlogRoutes.use('*', requireSuperadmin)
registerBlogAdminRoutes(superBlogRoutes, () => null)

export const resellerBlogRoutes = new Hono<AppEnv>()
resellerBlogRoutes.use('*', requireTenantAdmin)
registerBlogAdminRoutes(resellerBlogRoutes, (c) => (c.get('tenant') as { id: string }).id)
