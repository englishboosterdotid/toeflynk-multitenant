import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Loader2, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Button, Field, Input, Pager, Select, Spinner, StatusBadge, Textarea } from '../../components/ui'
import { api, uploadFile } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { useI18n, useTr } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface TenantPayload {
  tenant: {
    id: string
    slug: string
    name: string
    logoUrl: string | null
    description: string | null
    brand: { primary?: string; secondary?: string; accent?: string } | null
    contact: Record<string, string> | null
    locale: 'id' | 'en'
  }
}

export default function ResellerSettings() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['public-tenant', slug],
    queryFn: () => api.get<TenantPayload>(`/api/public/tenants/${slug}`),
  })

  const [form, setForm] = useState({
    name: '',
    description: '',
    logoUrl: '',
    defaultLocale: 'id' as 'id' | 'en',
    primary: '#1d4ed8',
    secondary: '#0f172a',
    accent: '#f59e0b',
    whatsapp: '',
    email: '',
    address: '',
    instagram: '',
  })
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const hydrated = useRef(false)

  useEffect(() => {
    if (!data?.tenant || hydrated.current) return
    const tenant = data.tenant
    setForm({
      name: tenant.name,
      description: tenant.description ?? '',
      logoUrl: tenant.logoUrl ?? '',
      defaultLocale: tenant.locale,
      primary: tenant.brand?.primary ?? '#1d4ed8',
      secondary: tenant.brand?.secondary ?? '#0f172a',
      accent: tenant.brand?.accent ?? '#f59e0b',
      whatsapp: tenant.contact?.whatsapp ?? '',
      email: tenant.contact?.email ?? '',
      address: tenant.contact?.address ?? '',
      instagram: tenant.contact?.instagram ?? '',
    })
    hydrated.current = true
  }, [data])

  const save = useMutation({
    mutationFn: () =>
      api.patch(`/api/t/${slug}/admin/settings`, {
        name: form.name,
        description: form.description,
        logoUrl: form.logoUrl,
        defaultLocale: form.defaultLocale,
        brand: { primary: form.primary, secondary: form.secondary, accent: form.accent },
        contact: {
          whatsapp: form.whatsapp,
          email: form.email,
          address: form.address,
          instagram: form.instagram,
        },
      }),
    onSuccess: () => {
      setSaved(true)
      setError('')
      setTimeout(() => setSaved(false), 2500)
      void queryClient.invalidateQueries({ queryKey: ['public-tenant', slug] })
      void queryClient.invalidateQueries({ queryKey: ['session'] })
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal menyimpan'),
  })

  const upload = async (file: File) => {
    setUploading(true)
    try {
      const res = await uploadFile(`/api/t/${slug}/admin/uploads`, file)
      setForm((prev) => ({ ...prev, logoUrl: res.url }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah logo')
    } finally {
      setUploading(false)
    }
  }

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }))

  if (isLoading) return <Spinner label={t('common.loading')} />

  return (
    <ResellerLayout slug={slug} title={`${t('nav.settings')} · ${slug}`} subtitle="Identitas, branding, dan kontak lembaga">
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <div className="card p-5">
            <h2 className="text-sm font-bold text-ink-900">Identitas lembaga</h2>
            <p className="mt-0.5 text-xs text-ink-500">Tampil di mini-website, sertifikat, dan email.</p>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label={t('reseller.siteTitle')} className="sm:col-span-2">
                <Input value={form.name} onChange={set('name')} maxLength={80} />
              </Field>
              <Field label={t('reseller.siteDescription')} className="sm:col-span-2" hint="Maksimal 500 karakter.">
                <Textarea value={form.description} onChange={set('description')} maxLength={500} />
              </Field>
              <Field label={t('common.language')}>
                <Select value={form.defaultLocale} onChange={set('defaultLocale')}>
                  <option value="id">Bahasa Indonesia</option>
                  <option value="en">English</option>
                </Select>
              </Field>
              <Field label="Alamat mini" hint={`/${slug}`}>
                <Input value={`/${slug}`} readOnly className="bg-ink-50 text-ink-400" />
              </Field>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-bold text-ink-900">Kontak</h2>
            <p className="mt-0.5 text-xs text-ink-500">Dipakai pada blok kontak di website dan footer sertifikat.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="WhatsApp">
                <Input value={form.whatsapp} onChange={set('whatsapp')} placeholder="628123456789" />
              </Field>
              <Field label={t('common.email')}>
                <Input value={form.email} onChange={set('email')} type="email" />
              </Field>
              <Field label="Alamat">
                <Input value={form.address} onChange={set('address')} />
              </Field>
              <Field label="Instagram">
                <Input value={form.instagram} onChange={set('instagram')} placeholder="@lembaga" />
              </Field>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-bold text-ink-900">{t('reseller.brand')}</h2>
            <p className="mt-0.5 text-xs text-ink-500">Warna ini dipakai di website, area siswa, dan sertifikat.</p>

            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {(
                [
                  { key: 'primary', label: t('reseller.primaryColor') },
                  { key: 'secondary', label: 'Warna sekunder' },
                  { key: 'accent', label: 'Warna aksen' },
                ] as const
              ).map((item) => (
                <Field key={item.key} label={item.label}>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={form[item.key]}
                      onChange={set(item.key)}
                      className="h-10 w-12 cursor-pointer rounded-lg border border-ink-200 bg-white p-1"
                    />
                    <Input value={form[item.key]} onChange={set(item.key)} />
                  </div>
                </Field>
              ))}
            </div>

            <div className="mt-4">
              <Field label={t('reseller.logo')} hint="PNG/JPG/SVG, maksimal 8 MB.">
                <div className="flex items-center gap-2">
                  <Input value={form.logoUrl} onChange={set('logoUrl')} placeholder="https://…" />
                  <Button variant="ghost" type="button" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    {uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                  </Button>
                </div>
              </Field>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void upload(file)
                  e.target.value = ''
                }}
              />
            </div>
          </div>

          {error ? <Alert tone="error">{error}</Alert> : null}

          <div className="flex items-center gap-3">
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              {t('common.save')}
            </Button>
            {saved ? <span className="text-xs font-semibold text-emerald-600">{t('common.success')}</span> : null}
          </div>
        </div>

        <div className="space-y-4">
          <div className="card overflow-hidden p-0">
            <div className="px-5 py-4 text-white" style={{ background: `linear-gradient(135deg, ${form.primary}, ${form.secondary})` }}>
              <div className="flex items-center gap-2.5">
                {form.logoUrl ? (
                  <img src={form.logoUrl} alt="" className="h-10 w-10 rounded-lg object-cover" />
                ) : (
                  <span className="grid h-10 w-10 place-items-center rounded-lg bg-white/20 text-sm font-extrabold">
                    {form.name.slice(0, 1) || 'T'}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{form.name || 'Nama lembaga'}</p>
                  <p className="truncate text-[11px] text-white/70">/{slug}</p>
                </div>
              </div>
              <p className="mt-3 line-clamp-2 text-xs text-white/80">{form.description || 'Deskripsi lembaga Anda.'}</p>
            </div>
            <div className="space-y-2 px-5 py-4 text-xs">
              <p className="font-bold uppercase tracking-wide text-ink-400">Pratinjau tombol</p>
              <div className="flex flex-wrap gap-2">
                <span className="rounded-lg px-3 py-1.5 text-[11px] font-bold text-white" style={{ background: form.primary }}>
                  Mulai ujian
                </span>
                <span className="rounded-lg px-3 py-1.5 text-[11px] font-bold" style={{ background: form.accent, color: '#1a1a1a' }}>
                  Lihat paket
                </span>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-400">Tautan publik</p>
            <ul className="mt-3 space-y-2 text-xs">
              {[
                { label: 'Website', path: `/${slug}` },
                { label: 'Masuk siswa', path: `/${slug}/masuk` },
                { label: 'Panel reseller', path: `/${slug}/admin` },
              ].map((item) => (
                <li key={item.path} className="flex items-center justify-between gap-2">
                  <span className="text-ink-500">{item.label}</span>
                  <a href={item.path} target="_blank" rel="noreferrer" className="truncate font-semibold text-brand-600 hover:underline">
                    {item.path}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="mt-5">
        <EmailLogCard slug={slug} />
      </div>
    </ResellerLayout>
  )
}

interface EmailLogRow {
  id: string
  to: string
  subject: string
  status: 'pending' | 'sent' | 'failed'
  attempts: number
  lastError: string | null
  sentAt: string | null
  createdAt: string
}

/** Riwayat email tenant — tanpa isi email, cukup untuk menjawab pertanyaan siswa. */
function EmailLogCard({ slug }: { slug: string }) {
  const tr = useTr()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])
  const { data, isLoading } = useQuery({
    queryKey: ['reseller-emails', slug, page, debouncedSearch],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '50' })
      if (debouncedSearch) params.set('q', debouncedSearch)
      return api.get<{ emails: EmailLogRow[]; total: number; page: number; limit: number }>(
        `/api/t/${slug}/admin/emails?${params}`,
      )
    },
  })
  const rows = data?.emails ?? []

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-ink-900">Riwayat email</h2>
          <p className="mt-0.5 text-xs text-ink-500">
            Status pengiriman email milik tenant ini (undangan, struk, pengumuman, balasan tiket).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={tr('Cari penerima/subjek…', 'Search recipient/subject…')}
            className="w-48"
          />
          <span className="text-[11px] text-ink-400">{data?.total ?? 0} email</span>
        </div>
      </div>
      {isLoading ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <p className="mt-4 text-xs text-ink-400">Belum ada email yang dikirim.</p>
      ) : (
        <div className="table-wrap mt-4">
          <table className="table">
            <thead>
              <tr>
                <th>Penerima</th>
                <th>Subjek</th>
                <th>Status</th>
                <th>Waktu</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="text-xs font-medium">{row.to}</td>
                  <td className="max-w-md truncate text-xs text-ink-600">{row.subject}</td>
                  <td>
                    <StatusBadge
                      status={row.status === 'sent' ? 'paid' : row.status === 'failed' ? 'failed' : 'pending'}
                      label={row.status === 'sent' ? 'Terkirim' : row.status === 'failed' ? 'Gagal' : 'Antre'}
                    />
                    {row.lastError ? <span className="mt-0.5 block max-w-52 truncate text-[10px] text-rose-600">{row.lastError}</span> : null}
                  </td>
                  <td className="whitespace-nowrap text-[11px] text-ink-500">{dateTime(row.sentAt ?? row.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager page={page} total={data?.total ?? 0} limit={50} onPage={setPage} label="email" labelEn="emails" />
        </div>
      )}
    </div>
  )
}
