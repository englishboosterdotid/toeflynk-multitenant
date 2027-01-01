import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Globe, Loader2, RefreshCw, Sparkles, Trash2, Upload, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Badge, Button, Field, Input, Pager, Select, Spinner, StatusBadge, Textarea } from '../../components/ui'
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

          <AiSettingsCard slug={slug} />

          <DomainCard slug={slug} />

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

interface AiSettingsView {
  settings: {
    provider: 'inherit' | 'openai-compatible' | 'anthropic' | 'gemini' | 'ollama'
    hasKey: boolean
    keyHint: string | null
    model: string
    baseUrl: string
    monthlyLimit: number
    autoGrade: boolean
  }
  effective: {
    source: 'tenant' | 'env' | 'off'
    configured: boolean
    provider: string | null
    model: string | null
    baseUrl: string | null
  }
  platform: { configured: boolean; provider: string | null; model: string | null }
  usage: { month: string; count: number; limit: number; remaining: number | null }
}

interface AiTestResult {
  ok: boolean
  source: string
  provider: string
  model: string
  band: number
  rationale: string
}

type AiForm = {
  provider: AiSettingsView['settings']['provider']
  apiKey: string
  model: string
  baseUrl: string
  monthlyLimit: number
  autoGrade: boolean
}

/** Pengaturan penilaian esai AI milik tenant (BYOK) — env platform sebagai fallback. */
function AiSettingsCard({ slug }: { slug: string }) {
  const tr = useTr()
  const { lang } = useI18n()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ['reseller-ai-settings', slug],
    queryFn: () => api.get<AiSettingsView>(`/api/t/${slug}/admin/ai-settings`),
  })
  const [form, setForm] = useState<AiForm>({
    provider: 'inherit',
    apiKey: '',
    model: '',
    baseUrl: '',
    monthlyLimit: 0,
    autoGrade: false,
  })
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [testResult, setTestResult] = useState<AiTestResult | null>(null)
  const hydrated = useRef(false)

  useEffect(() => {
    const data = query.data
    if (!data || hydrated.current) return
    setForm({
      provider: data.settings.provider,
      apiKey: '',
      model: data.settings.model,
      baseUrl: data.settings.baseUrl,
      monthlyLimit: data.settings.monthlyLimit,
      autoGrade: data.settings.autoGrade,
    })
    hydrated.current = true
  }, [query.data])

  const applyView = (data: AiSettingsView) => {
    queryClient.setQueryData(['reseller-ai-settings', slug], data)
    setForm({
      provider: data.settings.provider,
      apiKey: '',
      model: data.settings.model,
      baseUrl: data.settings.baseUrl,
      monthlyLimit: data.settings.monthlyLimit,
      autoGrade: data.settings.autoGrade,
    })
  }

  const save = useMutation({
    mutationFn: (override: Partial<AiForm>) => {
      const next = { ...form, ...override }
      return api.put<AiSettingsView>(`/api/t/${slug}/admin/ai-settings`, {
        provider: next.provider,
        apiKey: next.apiKey.trim() || undefined,
        model: next.model,
        baseUrl: next.baseUrl,
        monthlyLimit: Number(next.monthlyLimit) || 0,
        autoGrade: next.autoGrade,
      })
    },
    onSuccess: (data) => {
      applyView(data)
      setError('')
      setTestResult(null)
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal menyimpan'),
  })

  const test = useMutation({
    mutationFn: () => api.post<{ result: AiTestResult }>(`/api/t/${slug}/admin/ai-settings/test`, { language: lang }),
    onSuccess: (data) => {
      setError('')
      setTestResult(data.result)
    },
    onError: (err) => {
      setTestResult(null)
      setError(err instanceof Error ? err.message : 'Gagal menguji koneksi')
    },
  })

  if (query.isLoading || !query.data) {
    return (
      <div className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
          <Sparkles size={15} /> {tr('Penilaian esai AI', 'AI essay grading')}
        </h2>
        <div className="mt-3">
          <Spinner />
        </div>
      </div>
    )
  }

  const data = query.data
  const effective = data.effective
  const custom = form.provider !== 'inherit'
  const defaultModel =
    form.provider === 'anthropic'
      ? 'claude-3-5-haiku-latest'
      : form.provider === 'gemini'
        ? 'gemini-2.0-flash'
        : form.provider === 'ollama'
          ? 'llama3.1'
          : 'gpt-4o-mini'
  const isOllama = form.provider === 'ollama'

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
            <Sparkles size={15} /> {tr('Penilaian esai AI', 'AI essay grading')}
          </h2>
          <p className="mt-0.5 text-xs text-ink-500">
            {tr(
              'Saran skor esai untuk guru. Pakai kunci API sendiri (BYOK) atau ikuti konfigurasi platform.',
              'Essay score suggestions for teachers. Use your own API key (BYOK) or follow the platform configuration.',
            )}
          </p>
        </div>
        {effective.configured ? (
          <Badge tone={effective.source === 'tenant' ? 'green' : 'blue'}>
            {effective.source === 'tenant'
              ? tr('Aktif · kunci sendiri', 'Active · own key')
              : tr('Aktif · kunci platform', 'Active · platform key')}
          </Badge>
        ) : (
          <Badge tone="slate">{tr('Nonaktif', 'Inactive')}</Badge>
        )}
      </div>

      <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-[11px] text-ink-500">
        {tr('Efektif', 'Effective')}:{' '}
        {effective.configured ? `${effective.provider} · ${effective.model}` : tr('belum dikonfigurasi', 'not configured')}
        {effective.source === 'env' ? ` · ${tr('fallback env platform', 'platform env fallback')}` : ''}
        {effective.source === 'tenant' ? ` · ${tr('kunci sendiri', 'own key')}` : ''}
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label={tr('Provider', 'Provider')}>
          <Select
            value={form.provider}
            onChange={(e) => setForm((prev) => ({ ...prev, provider: e.target.value as AiForm['provider'] }))}
          >
            <option value="inherit">{tr('Ikuti platform (env)', 'Follow platform (env)')}</option>
            <option value="openai-compatible">OpenAI-compatible</option>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="gemini">Google Gemini</option>
            <option value="ollama">Ollama (lokal)</option>
          </Select>
        </Field>

        <Field
          label={tr('Batas saran AI per bulan', 'Monthly AI suggestion limit')}
          hint={tr(`0 = tanpa batas. Terpakai bulan ini: ${data.usage.count}`, `0 = unlimited. Used this month: ${data.usage.count}`)}
        >
          <Input
            type="number"
            min={0}
            value={form.monthlyLimit}
            onChange={(e) => setForm((prev) => ({ ...prev, monthlyLimit: Number(e.target.value) }))}
          />
        </Field>

        {custom ? (
          <>
            <Field
              label={isOllama ? tr('API key (opsional)', 'API key (optional)') : 'API key'}
              className="sm:col-span-2"
              hint={
                isOllama
                  ? tr(
                      'Opsional untuk Ollama lokal. Kosongkan bila server tidak memakai autentikasi.',
                      'Optional for local Ollama. Leave blank if the server does not use authentication.',
                    )
                  : data.settings.hasKey
                    ? tr(
                        `Tersimpan (${data.settings.keyHint}). Kosongkan untuk mempertahankan kunci lama.`,
                        `Saved (${data.settings.keyHint}). Leave blank to keep the existing key.`,
                      )
                    : tr('Disimpan terenkripsi di server.', 'Stored encrypted on the server.')
              }
            >
              <Input
                type="password"
                autoComplete="new-password"
                value={form.apiKey}
                onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
                placeholder={data.settings.hasKey ? '••••••••' : 'sk-...'}
              />
            </Field>
            <Field label={tr('Model', 'Model')} hint={tr('Kosongkan untuk default provider.', 'Leave blank for the provider default.')}>
              <Input
                value={form.model}
                onChange={(e) => setForm((prev) => ({ ...prev, model: e.target.value }))}
                placeholder={defaultModel}
              />
            </Field>
            <Field
              label={tr('Base URL (opsional)', 'Base URL (optional)')}
              hint={
                isOllama
                  ? tr('Contoh: http://localhost:11434 (tanpa /v1).', 'Example: http://localhost:11434 (without /v1).')
                  : tr('Untuk gateway/proxy atau Ollama: http://localhost:11434/v1', 'For a gateway/proxy or Ollama: http://localhost:11434/v1')
              }
            >
              <Input
                value={form.baseUrl}
                onChange={(e) => setForm((prev) => ({ ...prev, baseUrl: e.target.value }))}
                placeholder={isOllama ? 'http://localhost:11434' : 'https://api.openai.com/v1'}
              />
            </Field>
          </>
        ) : null}

        <label className="flex items-start gap-2 text-xs font-semibold text-ink-700 sm:col-span-2">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={form.autoGrade}
            onChange={(e) => setForm((prev) => ({ ...prev, autoGrade: e.target.checked }))}
          />
          <span>
            {tr(
              'Nilai esai otomatis dengan AI saat peserta mengumpulkan',
              'Auto-grade essays with AI when a student submits',
            )}
            <span className="mt-0.5 block font-normal text-ink-400">
              {tr(
                'Hanya berlaku bila AI aktif (kunci sendiri atau platform). Jawaban yang gagal dinilai AI tetap menunggu penilaian guru.',
                'Only applies when AI is active (own key or platform). Answers that fail AI grading still wait for a teacher.',
              )}
            </span>
          </span>
        </label>
      </div>

      {testResult ? (
        <Alert tone="success">
          {tr('Koneksi berhasil', 'Connection OK')}: {testResult.provider} · {testResult.model} · {tr('band contoh', 'sample band')}{' '}
          {testResult.band}
        </Alert>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button onClick={() => save.mutate({})} disabled={save.isPending}>
          {save.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
          {tr('Simpan pengaturan AI', 'Save AI settings')}
        </Button>
        <Button variant="ghost" onClick={() => test.mutate()} disabled={test.isPending || !effective.configured}>
          {test.isPending ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />}
          {tr('Uji koneksi', 'Test connection')}
        </Button>
        {data.settings.provider !== 'inherit' ? (
          <Button
            variant="ghost"
            onClick={() => save.mutate({ provider: 'inherit', apiKey: '', model: '', baseUrl: '' })}
            disabled={save.isPending}
          >
            {tr('Kembalikan ke platform', 'Revert to platform')}
          </Button>
        ) : null}
        {saved ? <span className="text-xs font-semibold text-emerald-600">{tr('Tersimpan', 'Saved')}</span> : null}
      </div>
    </div>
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

interface DomainView {
  customDomain: string | null
  status: 'none' | 'pending' | 'active'
  verifiedAt: string | null
  checkedAt: string | null
  token: string | null
  txtName: string | null
  txtValue: string | null
  cnameTarget: string | null
  cloudflare: boolean
  url: string | null
}

interface DomainVerifyResult {
  domain: DomainView
  verified: boolean
  detail: string
  checks: { name: string; ok: boolean; detail: string }[]
}

function DomainCard({ slug }: { slug: string }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['tenant-domain', slug],
    queryFn: () => api.get<{ domain: DomainView }>(`/api/t/${slug}/admin/domain`),
  })
  const [input, setInput] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [checks, setChecks] = useState<{ name: string; ok: boolean; detail: string }[]>([])
  const hydrated = useRef(false)

  useEffect(() => {
    if (!data?.domain || hydrated.current) return
    setInput(data.domain.customDomain ?? '')
    hydrated.current = true
  }, [data])

  const save = useMutation({
    mutationFn: () => api.put<{ domain: DomainView; warning: string | null }>(`/api/t/${slug}/admin/domain`, { domain: input }),
    onSuccess: (res) => {
      queryClient.setQueryData(['tenant-domain', slug], { domain: res.domain })
      setError('')
      setChecks([])
      setMessage(res.warning ?? 'Domain disimpan. Tambahkan record DNS di bawah, lalu tekan Verifikasi.')
    },
    onError: (err) => {
      setMessage('')
      setError(err instanceof Error ? err.message : 'Gagal menyimpan domain')
    },
  })

  const verify = useMutation({
    mutationFn: () => api.post<DomainVerifyResult>(`/api/t/${slug}/admin/domain/verify`),
    onSuccess: (res) => {
      queryClient.setQueryData(['tenant-domain', slug], { domain: res.domain })
      setError('')
      setChecks(res.checks ?? [])
      setMessage(res.verified ? 'Domain aktif dan siap dipakai.' : res.detail)
    },
    onError: (err) => {
      setMessage('')
      setError(err instanceof Error ? err.message : 'Gagal memverifikasi domain')
    },
  })

  const remove = useMutation({
    mutationFn: () => api.del<{ domain: DomainView }>(`/api/t/${slug}/admin/domain`),
    onSuccess: (res) => {
      queryClient.setQueryData(['tenant-domain', slug], { domain: res.domain })
      setInput('')
      setChecks([])
      setError('')
      setMessage('Domain kustom dihapus.')
    },
    onError: (err) => {
      setMessage('')
      setError(err instanceof Error ? err.message : 'Gagal menghapus domain')
    },
  })

  const domain = data?.domain
  const active = domain?.status === 'active'
  const busy = save.isPending || verify.isPending || remove.isPending

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
          <Globe size={15} /> Domain kustom
        </h2>
        {domain?.status === 'active' ? (
          <Badge tone="green">Aktif</Badge>
        ) : domain?.status === 'pending' ? (
          <Badge tone="amber">Menunggu verifikasi</Badge>
        ) : (
          <Badge tone="slate">Belum diatur</Badge>
        )}
      </div>
      <p className="mt-0.5 text-xs text-ink-500">
        Pakai domain sendiri (mis. <span className="font-semibold">ujian.lpkcerdas.id</span>) agar siswa mengakses lembaga Anda tanpa subdomain platform.
      </p>

      {isLoading ? (
        <p className="mt-3 text-xs text-ink-400">{t('common.loading')}</p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <Field label="Domain kustom" className="min-w-56 flex-1" hint="Tulis hostname saja, tanpa https:// atau garis miring.">
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="ujian.lpkcerdas.id"
                maxLength={253}
                aria-label="Domain kustom"
              />
            </Field>
            <Button onClick={() => save.mutate()} disabled={busy || input.trim().length < 4}>
              {save.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              Simpan domain
            </Button>
            {domain?.customDomain ? (
              <Button variant="ghost" onClick={() => verify.mutate()} disabled={busy}>
                {verify.isPending ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                Verifikasi
              </Button>
            ) : null}
            {domain?.customDomain ? (
              <Button variant="ghost" onClick={() => remove.mutate()} disabled={busy}>
                <Trash2 size={15} /> Hapus
              </Button>
            ) : null}
          </div>

          {domain?.customDomain ? (
            <div className="mt-4 space-y-3 rounded-xl border border-ink-200 bg-ink-50/60 p-4 text-xs">
              <p className="font-semibold text-ink-700">
                Pengaturan DNS untuk <span className="font-mono">{domain.customDomain}</span>
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="text-ink-400">
                    <tr>
                      <th className="pr-3 pb-1 font-bold uppercase tracking-wide">Tipe</th>
                      <th className="pr-3 pb-1 font-bold uppercase tracking-wide">Nama</th>
                      <th className="pb-1 font-bold uppercase tracking-wide">Nilai</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-ink-700">
                    {domain.cnameTarget ? (
                      <tr>
                        <td className="pr-3 py-1">CNAME</td>
                        <td className="pr-3 py-1">{domain.customDomain}</td>
                        <td className="py-1">{domain.cnameTarget}</td>
                      </tr>
                    ) : null}
                    {domain.txtName && domain.txtValue ? (
                      <tr>
                        <td className="pr-3 py-1">TXT</td>
                        <td className="pr-3 py-1">{domain.txtName}</td>
                        <td className="py-1 break-all">{domain.txtValue}</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] leading-relaxed text-ink-500">
                {domain.cloudflare
                  ? 'Hostname didaftarkan otomatis ke Cloudflare for SaaS. Verifikasi berhasil bila hostname dan SSL sudah aktif.'
                  : 'Verifikasi berhasil bila record TXT di atas sudah terpasang (atau CNAME mengarah ke target yang diminta).'}{' '}
                Setelah aktif, halaman lembaga bisa dibuka di{' '}
                <span className="font-mono">https://{domain.customDomain}</span> dan seluruh tautan email/notifikasi memakai domain ini.
              </p>
              {domain.verifiedAt ? (
                <p className="text-[11px] text-emerald-700">Terverifikasi {dateTime(domain.verifiedAt)}</p>
              ) : domain.checkedAt ? (
                <p className="text-[11px] text-ink-400">Pemeriksaan terakhir {dateTime(domain.checkedAt)}</p>
              ) : null}
              {checks.length ? (
                <ul className="space-y-1">
                  {checks.map((check) => (
                    <li key={check.name} className={check.ok ? 'text-emerald-700' : 'text-ink-500'}>
                      {check.ok ? '✓' : '•'} {check.detail}
                    </li>
                  ))}
                </ul>
              ) : null}
              {active && domain.url ? (
                <a href={domain.url} target="_blank" rel="noreferrer" className="inline-block font-semibold text-brand-600 hover:underline">
                  Buka {domain.url}
                </a>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {message ? (
        <div className="mt-3">
          <Alert tone="info">{message}</Alert>
        </div>
      ) : null}
      {error ? (
        <div className="mt-3">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}
    </div>
  )
}
