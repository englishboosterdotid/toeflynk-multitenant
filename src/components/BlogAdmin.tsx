import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ExternalLink, Loader2, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Alert, Badge, Button, EmptyState, Field, Input, Pager, Select, Spinner, Textarea } from './ui'
import { api, ApiError, uploadFile } from '../lib/api'
import { dateTime } from '../lib/format'
import { useI18n } from '../lib/i18n'
import { autoExcerpt, readingMinutes, seoLengthHint, slugify } from '../../shared/blog'

interface BlogListItem {
  id: string
  locale: 'id' | 'en'
  slug: string
  title: string
  excerpt: string
  coverImageUrl: string | null
  category: string
  categorySlug: string
  tagsJson: string[]
  authorName: string
  seoTitle: string | null
  seoDescription: string | null
  ogImageUrl: string | null
  canonicalUrl: string | null
  status: 'draft' | 'published'
  publishedAt: string | null
  readingMinutes: number
  updatedAt: string
  url: string | null
}

interface PostForm {
  id?: string
  title: string
  slug: string
  locale: 'id' | 'en'
  category: string
  excerpt: string
  content: string
  coverImageUrl: string
  authorName: string
  tags: string
  seoTitle: string
  seoDescription: string
  ogImageUrl: string
  canonicalUrl: string
  status: 'draft' | 'published'
  publishedAt: string
}

const EMPTY_FORM: PostForm = {
  title: '',
  slug: '',
  locale: 'id',
  category: '',
  excerpt: '',
  content: '',
  coverImageUrl: '',
  authorName: '',
  tags: '',
  seoTitle: '',
  seoDescription: '',
  ogImageUrl: '',
  canonicalUrl: '',
  status: 'draft',
  publishedAt: '',
}

function toLocalInput(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function BlogAdmin({
  apiBase,
  uploadUrl,
}: {
  /** mis. `/api/admin/blog` atau `/api/t/<slug>/admin/blog` */
  apiBase: string
  /** endpoint unggah gambar: `/api/admin/uploads` atau `/api/t/<slug>/admin/uploads` */
  uploadUrl: string
}) {
  const { lang } = useI18n()
  const tr = (id: string, en: string) => (lang === 'en' ? en : id)
  const queryClient = useQueryClient()

  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [localeFilter, setLocaleFilter] = useState('')
  const [form, setForm] = useState<PostForm | null>(null)
  const [slugTouched, setSlugTouched] = useState(false)
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const listKey = ['blog-admin', apiBase, page, q, statusFilter, localeFilter]
  const list = useQuery({
    queryKey: listKey,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '20' })
      if (q.trim()) params.set('q', q.trim())
      if (statusFilter) params.set('status', statusFilter)
      if (localeFilter) params.set('locale', localeFilter)
      return api.get<{ posts: BlogListItem[]; total: number; page: number; limit: number }>(`${apiBase}?${params}`)
    },
  })

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['blog-admin', apiBase] })
  }

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      form?.id
        ? api.patch<{ post: BlogListItem }>(`${apiBase}/${form.id}`, payload)
        : api.post<{ post: BlogListItem }>(apiBase, payload),
    onSuccess: (result) => {
      setError('')
      setNotice(
        result.post.status === 'published'
          ? tr('Artikel diterbitkan.', 'Article published.')
          : tr('Draf tersimpan.', 'Draft saved.'),
      )
      setForm(null)
      invalidate()
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : tr('Gagal menyimpan artikel', 'Failed to save article')),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`${apiBase}/${id}`),
    onSuccess: () => {
      setNotice(tr('Artikel dihapus.', 'Article deleted.'))
      invalidate()
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : tr('Gagal menghapus artikel', 'Failed to delete article')),
  })

  const patch = (partial: Partial<PostForm>) => setForm((prev) => (prev ? { ...prev, ...partial } : prev))

  const openCreate = () => {
    setError('')
    setNotice('')
    setSlugTouched(false)
    setForm({ ...EMPTY_FORM })
  }

  const openEdit = async (item: BlogListItem) => {
    setError('')
    setNotice('')
    setLoadingId(item.id)
    try {
      const { post } = await api.get<{ post: PostForm & BlogListItem }>(`${apiBase}/${item.id}`)
      setSlugTouched(true)
      setForm({
        id: post.id,
        title: post.title ?? '',
        slug: post.slug ?? '',
        locale: post.locale === 'en' ? 'en' : 'id',
        category: post.category ?? '',
        excerpt: post.excerpt ?? '',
        content: (post as unknown as { content: string }).content ?? '',
        coverImageUrl: post.coverImageUrl ?? '',
        authorName: post.authorName ?? '',
        tags: Array.isArray(post.tagsJson) ? post.tagsJson.join(', ') : '',
        seoTitle: post.seoTitle ?? '',
        seoDescription: post.seoDescription ?? '',
        ogImageUrl: post.ogImageUrl ?? '',
        canonicalUrl: post.canonicalUrl ?? '',
        status: post.status === 'published' ? 'published' : 'draft',
        publishedAt: toLocalInput(post.publishedAt),
      })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tr('Gagal memuat artikel', 'Failed to load article'))
    } finally {
      setLoadingId(null)
    }
  }

  const submit = (nextStatus: 'draft' | 'published') => {
    if (!form) return
    setError('')
    const payload = {
      title: form.title.trim(),
      slug: form.slug.trim() || undefined,
      locale: form.locale,
      category: form.category.trim(),
      excerpt: form.excerpt.trim(),
      content: form.content,
      coverImageUrl: form.coverImageUrl.trim() || null,
      authorName: form.authorName.trim(),
      tags: form.tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      seoTitle: form.seoTitle.trim() || null,
      seoDescription: form.seoDescription.trim() || null,
      ogImageUrl: form.ogImageUrl.trim() || null,
      canonicalUrl: form.canonicalUrl.trim() || null,
      status: nextStatus,
      publishedAt: form.publishedAt ? new Date(form.publishedAt).toISOString() : null,
    }
    save.mutate(payload)
  }

  const onPickCover = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    setError('')
    try {
      const result = await uploadFile(uploadUrl, file)
      patch({ coverImageUrl: result.url })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tr('Gagal mengunggah gambar', 'Failed to upload image'))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  if (form) {
    const seoTitle = form.seoTitle.trim() || form.title.trim()
    const seoDesc = form.seoDescription.trim() || form.excerpt.trim() || autoExcerpt(form.content)
    const titleHint = seoLengthHint(seoTitle, 30, 60)
    const descHint = seoLengthHint(seoDesc, 70, 160)
    const canSave = form.title.trim().length >= 3 && form.content.trim().length >= 20 && !save.isPending
    const words = form.content.trim() ? form.content.trim().split(/\s+/).length : 0

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" onClick={() => setForm(null)} className="px-3">
              <ArrowLeft size={16} /> {tr('Kembali', 'Back')}
            </Button>
            <div>
              <h2 className="text-base font-bold">{form.id ? tr('Ubah artikel', 'Edit article') : tr('Tulis artikel', 'New article')}</h2>
              <p className="text-xs text-ink-500">
                {tr(
                  'Konten memakai Markdown. Halaman publik dirender di server agar terbaca mesin pencari.',
                  'Content uses Markdown. Public pages are rendered on the server for search engines.',
                )}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" disabled={!canSave} onClick={() => submit('draft')}>
              {save.isPending ? <Loader2 size={15} className="animate-spin" /> : null}
              {tr('Simpan draf', 'Save draft')}
            </Button>
            <Button disabled={!canSave} onClick={() => submit('published')}>
              {form.status === 'published' ? tr('Perbarui & terbitkan', 'Update & publish') : tr('Terbitkan', 'Publish')}
            </Button>
          </div>
        </div>

        {error ? <Alert tone="error">{error}</Alert> : null}

        <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
          <section className="card space-y-4 p-5">
            <Field label={tr('Judul', 'Title')} hint={`${form.title.length}/160`}>
              <Input
                value={form.title}
                maxLength={160}
                onChange={(e) => {
                  const title = e.target.value
                  setForm((prev) =>
                    prev
                      ? { ...prev, title, slug: slugTouched ? prev.slug : slugify(title) }
                      : prev,
                  )
                }}
                placeholder={tr('Panduan lengkap TOEFL ITP untuk pemula', 'A complete TOEFL ITP guide for beginners')}
              />
            </Field>
            <Field
              label={tr('Slug URL', 'URL slug')}
              hint={tr('Huruf kecil, angka, dan tanda hubung. Kosongkan untuk dibuat otomatis dari judul.', 'Lowercase letters, numbers, and hyphens. Leave empty to generate from the title.')}
            >
              <Input
                value={form.slug}
                maxLength={90}
                onChange={(e) => {
                  setSlugTouched(true)
                  patch({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })
                }}
                placeholder="panduan-toefl-itp"
              />
            </Field>
            <Field
              label={tr('Isi artikel (Markdown)', 'Article body (Markdown)')}
              hint={tr(
                'Gunakan ## untuk subjudul, **tebal**, *miring*, - untuk daftar, > untuk kutipan, dan ``` untuk blok kode.',
                'Use ## for subheadings, **bold**, *italic*, - for lists, > for quotes, and ``` for code blocks.',
              )}
            >
              <Textarea
                value={form.content}
                onChange={(e) => patch({ content: e.target.value })}
                className="min-h-[420px] font-mono text-[13px] leading-relaxed"
                placeholder={'## Kenapa TOEFL ITP penting\n\nTulis paragraf pembuka yang menjawab pertanyaan pembaca…'}
              />
            </Field>
            <div className="flex flex-wrap gap-4 text-xs text-ink-500">
              <span>{words} {tr('kata', 'words')}</span>
              <span>{readingMinutes(form.content)} {tr('menit baca', 'min read')}</span>
              <span>{form.content.length.toLocaleString('id-ID')} {tr('karakter', 'characters')}</span>
            </div>
          </section>

          <aside className="space-y-4">
            <section className="card space-y-3 p-5">
              <h3 className="text-sm font-bold">{tr('Publikasi', 'Publishing')}</h3>
              <div className="grid grid-cols-2 gap-3">
                <Field label={tr('Bahasa', 'Language')}>
                  <Select value={form.locale} onChange={(e) => patch({ locale: e.target.value as 'id' | 'en' })}>
                    <option value="id">Bahasa Indonesia</option>
                    <option value="en">English</option>
                  </Select>
                </Field>
                <Field label={tr('Status', 'Status')}>
                  <Select value={form.status} onChange={(e) => patch({ status: e.target.value as 'draft' | 'published' })}>
                    <option value="draft">{tr('Draf', 'Draft')}</option>
                    <option value="published">{tr('Terbit', 'Published')}</option>
                  </Select>
                </Field>
              </div>
              <Field label={tr('Tanggal terbit', 'Publish date')} hint={tr('Kosongkan untuk memakai waktu saat diterbitkan.', 'Leave empty to use the time of publishing.')}>
                <Input type="datetime-local" value={form.publishedAt} onChange={(e) => patch({ publishedAt: e.target.value })} />
              </Field>
              <Field label={tr('Kategori', 'Category')} hint={tr('Opsional, mis. TOEFL ITP, TOEIC, Tips Belajar.', 'Optional, e.g. TOEFL ITP, TOEIC, Study Tips.')}>
                <Input value={form.category} maxLength={60} onChange={(e) => patch({ category: e.target.value })} />
              </Field>
              <Field label={tr('Tag', 'Tags')} hint={tr('Pisahkan dengan koma, maksimal 12.', 'Comma separated, up to 12.')}>
                <Input value={form.tags} onChange={(e) => patch({ tags: e.target.value })} />
              </Field>
              <Field label={tr('Penulis', 'Author')} hint={tr('Kosongkan untuk memakai nama situs.', 'Leave empty to use the site name.')}>
                <Input value={form.authorName} maxLength={80} onChange={(e) => patch({ authorName: e.target.value })} />
              </Field>
            </section>

            <section className="card space-y-3 p-5">
              <h3 className="text-sm font-bold">{tr('Gambar sampul', 'Cover image')}</h3>
              {form.coverImageUrl ? (
                <img src={form.coverImageUrl} alt="" className="aspect-video w-full rounded-xl object-cover" />
              ) : (
                <div className="grid aspect-video w-full place-items-center rounded-xl border border-dashed border-ink-200 text-xs text-ink-400">
                  {tr('Belum ada gambar', 'No image yet')}
                </div>
              )}
              <div className="flex gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void onPickCover(e.target.files?.[0])}
                />
                <Button variant="soft" className="flex-1" disabled={uploading} onClick={() => fileRef.current?.click()}>
                  {uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                  {tr('Unggah gambar', 'Upload image')}
                </Button>
                {form.coverImageUrl ? (
                  <Button variant="ghost" onClick={() => patch({ coverImageUrl: '' })}>
                    {tr('Hapus', 'Remove')}
                  </Button>
                ) : null}
              </div>
              <Field label={tr('Atau tempel URL gambar', 'Or paste an image URL')}>
                <Input value={form.coverImageUrl} onChange={(e) => patch({ coverImageUrl: e.target.value })} placeholder="https://…" />
              </Field>
            </section>

            <section className="card space-y-3 p-5">
              <h3 className="text-sm font-bold">SEO</h3>
              <Field
                label={tr('Judul SEO', 'SEO title')}
                hint={`${seoTitle.length} ${tr('karakter', 'characters')} · ${titleHint === 'ok' ? tr('panjang ideal', 'ideal length') : titleHint === 'short' ? tr('terlalu pendek', 'too short') : tr('terlalu panjang', 'too long')}`}
              >
                <Input value={form.seoTitle} maxLength={200} onChange={(e) => patch({ seoTitle: e.target.value })} placeholder={form.title} />
              </Field>
              <Field
                label={tr('Deskripsi SEO', 'SEO description')}
                hint={`${seoDesc.length} ${tr('karakter', 'characters')} · ${descHint === 'ok' ? tr('panjang ideal', 'ideal length') : descHint === 'short' ? tr('terlalu pendek', 'too short') : tr('terlalu panjang', 'too long')}`}
              >
                <Textarea value={form.seoDescription} maxLength={400} onChange={(e) => patch({ seoDescription: e.target.value })} className="min-h-24" placeholder={form.excerpt || autoExcerpt(form.content)} />
              </Field>
              <Field label={tr('Ringkasan (excerpt)', 'Excerpt')} hint={tr('Tampil di daftar blog dan meta description bila deskripsi SEO kosong.', 'Shown on the blog list and used as meta description when SEO description is empty.')}>
                <Textarea value={form.excerpt} maxLength={320} onChange={(e) => patch({ excerpt: e.target.value })} className="min-h-20" placeholder={autoExcerpt(form.content)} />
              </Field>
              <Field label={tr('URL kanonis (opsional)', 'Canonical URL (optional)')} hint={tr('Isi hanya bila artikel ini pertama kali terbit di tempat lain.', 'Fill only if this article was first published elsewhere.')}>
                <Input value={form.canonicalUrl} onChange={(e) => patch({ canonicalUrl: e.target.value })} placeholder="https://…" />
              </Field>
            </section>
          </aside>
        </div>
      </div>
    )
  }

  const posts = list.data?.posts ?? []

  return (
    <div className="space-y-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
            className="pl-9"
            placeholder={tr('Cari judul, slug, atau kategori…', 'Search title, slug, or category…')}
          />
        </div>
        <Select
          value={statusFilter}
          className="w-auto"
          onChange={(e) => {
            setStatusFilter(e.target.value)
            setPage(1)
          }}
        >
          <option value="">{tr('Semua status', 'All statuses')}</option>
          <option value="published">{tr('Terbit', 'Published')}</option>
          <option value="draft">{tr('Draf', 'Draft')}</option>
        </Select>
        <Select
          value={localeFilter}
          className="w-auto"
          onChange={(e) => {
            setLocaleFilter(e.target.value)
            setPage(1)
          }}
        >
          <option value="">{tr('Semua bahasa', 'All languages')}</option>
          <option value="id">Bahasa Indonesia</option>
          <option value="en">English</option>
        </Select>
        <Button onClick={openCreate}>
          <Plus size={16} /> {tr('Tulis artikel', 'New article')}
        </Button>
      </div>

      {list.isLoading ? (
        <Spinner label={tr('Memuat artikel…', 'Loading articles…')} />
      ) : posts.length === 0 ? (
        <EmptyState
          title={tr('Belum ada artikel', 'No articles yet')}
          description={tr(
            'Mulai dengan satu panduan yang menjawab pertanyaan nyata calon peserta ujian.',
            'Start with one guide that answers a real question from test takers.',
          )}
          action={
            <Button onClick={openCreate}>
              <Plus size={16} /> {tr('Tulis artikel', 'New article')}
            </Button>
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="divide-y divide-ink-100">
            {posts.map((post) => (
              <div key={post.id} className="flex flex-wrap items-start gap-3 px-4 py-3.5">
                {post.coverImageUrl ? (
                  <img src={post.coverImageUrl} alt="" className="h-14 w-20 shrink-0 rounded-lg object-cover" />
                ) : (
                  <div className="grid h-14 w-20 shrink-0 place-items-center rounded-lg bg-ink-100 text-[10px] font-semibold text-ink-400">
                    {post.category || 'Blog'}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold">{post.title}</p>
                    <Badge tone={post.status === 'published' ? 'green' : 'slate'}>
                      {post.status === 'published' ? tr('Terbit', 'Published') : tr('Draf', 'Draft')}
                    </Badge>
                    <Badge tone={post.locale === 'en' ? 'blue' : 'purple'}>{post.locale === 'en' ? 'EN' : 'ID'}</Badge>
                    {post.category ? <Badge tone="slate">{post.category}</Badge> : null}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-ink-500">
                    /{post.slug} · {post.readingMinutes} {tr('menit', 'min')} · {tr('diperbarui', 'updated')} {dateTime(post.updatedAt, lang === 'en' ? 'en-US' : 'id-ID')}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {post.url ? (
                    <a
                      href={post.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg p-2 text-ink-500 hover:bg-ink-100 hover:text-ink-900"
                      title={tr('Lihat halaman', 'View page')}
                    >
                      <ExternalLink size={16} />
                    </a>
                  ) : null}
                  <button
                    onClick={() => void openEdit(post)}
                    disabled={loadingId === post.id}
                    className="rounded-lg p-2 text-ink-500 hover:bg-ink-100 hover:text-ink-900"
                    title={tr('Ubah', 'Edit')}
                  >
                    {loadingId === post.id ? <Loader2 size={16} className="animate-spin" /> : <Pencil size={16} />}
                  </button>
                  <button
                    onClick={() => {
                      if (window.confirm(tr(`Hapus artikel "${post.title}"?`, `Delete article "${post.title}"?`))) {
                        remove.mutate(post.id)
                      }
                    }}
                    className="rounded-lg p-2 text-ink-500 hover:bg-rose-50 hover:text-rose-600"
                    title={tr('Hapus', 'Delete')}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <Pager
            page={page}
            total={list.data?.total ?? 0}
            limit={list.data?.limit ?? 20}
            onPage={setPage}
            label="artikel"
            labelEn="articles"
          />
        </div>
      )}
    </div>
  )
}
