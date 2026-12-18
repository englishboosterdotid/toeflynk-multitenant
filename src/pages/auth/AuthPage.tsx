import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, GraduationCap, Store } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Alert, Button, Field, Input, PasswordInput, Select } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useI18n } from '../../lib/i18n'

export default function AuthPage({
  mode,
  tenantSlug,
}: {
  mode: 'login' | 'register'
  tenantSlug?: string
}) {
  const { t } = useI18n()
  const { refresh } = useAuth()
  const navigate = useNavigate()

  const [role, setRole] = useState<'reseller' | 'student'>(tenantSlug ? 'student' : 'reseller')
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    tenantName: '',
    slug: '',
    tenantCode: tenantSlug ?? '',
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [challengeToken, setChallengeToken] = useState('')
  const [code, setCode] = useState('')

  const { data: tenantInfo } = useQuery({
    queryKey: ['public-tenant', tenantSlug],
    queryFn: () => api.get<{ tenant: { name: string } }>(`/api/public/tenants/${tenantSlug}`),
    enabled: Boolean(tenantSlug),
  })

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }))

  const goAfterAuth = async () => {
    const session = await api.get<{ user: any; memberships: any[] }>('/api/auth/me')
    await refresh()
    if (session.user?.isSuperadmin) return navigate('/admin')
    const staff = session.memberships.find((m) => m.role === 'owner' || m.role === 'staff')
    if (staff) return navigate(`/${staff.slug}/admin`)
    const student = session.memberships.find((m) => m.role === 'student')
    if (student) return navigate(`/${student.slug}/app`)
    navigate('/')
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (mode === 'login') {
        const res = await api.post<{ twoFactorRequired?: boolean; challengeToken?: string }>('/api/auth/login', {
          email: form.email,
          password: form.password,
        })
        if (res?.twoFactorRequired && res.challengeToken) {
          setChallengeToken(res.challengeToken)
          setCode('')
          return
        }
      } else if (role === 'reseller') {
        await api.post('/api/auth/register', {
          mode: 'reseller',
          name: form.name,
          email: form.email,
          password: form.password,
          tenantName: form.tenantName,
          slug: form.slug,
        })
      } else {
        await api.post('/api/auth/register', {
          mode: 'student',
          name: form.name,
          email: form.email,
          password: form.password,
          tenantSlug: form.tenantCode,
        })
      }
      await goAfterAuth()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Terjadi kesalahan')
    } finally {
      setBusy(false)
    }
  }

  const submitTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await api.post('/api/auth/login/2fa', { challengeToken, code: code.trim() })
      await goAfterAuth()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Kode verifikasi tidak valid')
    } finally {
      setBusy(false)
    }
  }

  const title = tenantInfo?.tenant.name ?? 'Toeflynk'
  const isTenant = Boolean(tenantSlug)

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-ink-900 p-10 text-white lg:flex">
        <div className="pointer-events-none absolute -left-20 top-10 h-72 w-72 rounded-full bg-brand-500/30 blur-3xl" />
        <Link to="/" className="relative flex items-center gap-2 text-sm font-semibold text-white/70 hover:text-white">
          <ArrowLeft size={16} /> Toeflynk
        </Link>
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/50">
            {isTenant ? 'Portal siswa' : 'White-label exam platform'}
          </p>
          <h1 className="mt-4 max-w-md text-4xl font-extrabold leading-tight">
            {isTenant ? title : 'Satu platform untuk semua simulasi tes Anda.'}
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-white/60">
            {isTenant
              ? 'Masuk untuk melihat paket, mengerjakan simulasi, dan mengunduh sertifikat Anda.'
              : 'Kelola reseller, bank soal resmi, komisi, dan sertifikat ber-QR dalam satu dasbor.'}
          </p>
        </div>
        <div className="relative flex gap-3 text-xs text-white/50">
          <span>TOEFL ITP</span>
          <span>·</span>
          <span>TOEIC L&R</span>
          <span>·</span>
          <span>IELTS Academic</span>
        </div>
      </div>

      <div className="flex items-center justify-center bg-ink-50 px-5 py-12">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <Link to="/" className="text-sm font-semibold text-ink-500">← Toeflynk</Link>
          </div>

          <h2 className="text-2xl font-extrabold">
            {challengeToken ? 'Verifikasi dua langkah' : mode === 'login' ? t('auth.loginTitle') : t('auth.registerTitle')}
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {challengeToken
              ? 'Masukkan kode 6 digit dari aplikasi autentikator Anda.'
              : mode === 'login'
                ? t('auth.loginSubtitle')
                : t('auth.registerSubtitle')}
          </p>

          {challengeToken ? (
            <form onSubmit={submitTwoFactor} className="mt-7 space-y-4">
              <Field label="Kode verifikasi" hint="Kode 6 digit dari autentikator, atau kode pemulihan XXXX-XXXX.">
                <Input
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  maxLength={12}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                  placeholder="123456"
                  className="text-center font-mono text-lg tracking-[0.3em]"
                />
              </Field>
              {error ? <Alert tone="error">{error}</Alert> : null}
              <Button type="submit" disabled={busy || code.length < 6} className="w-full">
                {busy ? t('common.loading') : 'Verifikasi'}
                <ArrowRight size={16} />
              </Button>
              <button
                type="button"
                className="w-full text-center text-xs font-semibold text-ink-500 hover:text-ink-800"
                onClick={() => {
                  setChallengeToken('')
                  setCode('')
                  setError('')
                }}
              >
                ← Kembali ke halaman masuk
              </button>
            </form>
          ) : (
          <form onSubmit={submit} className="mt-7 space-y-4">
            {mode === 'register' ? (
              <>
                {!isTenant ? (
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-ink-100 p-1">
                    <button
                      type="button"
                      onClick={() => setRole('reseller')}
                      className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${role === 'reseller' ? 'bg-white shadow-sm' : 'text-ink-500'}`}
                    >
                      <Store size={14} /> {t('auth.reseller')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('student')}
                      className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${role === 'student' ? 'bg-white shadow-sm' : 'text-ink-500'}`}
                    >
                      <GraduationCap size={14} /> {t('auth.student')}
                    </button>
                  </div>
                ) : null}

                <Field label={t('common.name')}>
                  <Input required value={form.name} onChange={set('name')} placeholder="Nama lengkap" />
                </Field>
              </>
            ) : null}

            <Field label={t('common.email')}>
              <Input required type="email" value={form.email} onChange={set('email')} placeholder="nama@email.com" />
            </Field>

            <Field label={t('common.password')} hint={mode === 'register' ? 'Minimal 8 karakter' : undefined}>
              <PasswordInput required minLength={mode === 'register' ? 8 : 1} value={form.password} onChange={set('password')} />
            </Field>

            {mode === 'login' ? (
              <div className="text-right">
                <Link to={isTenant ? `/${tenantSlug}/lupa` : '/forgot'} className="text-xs font-semibold text-brand-600 hover:underline">
                  {t('auth.forgot')}
                </Link>
              </div>
            ) : null}

            {mode === 'register' && role === 'reseller' && !isTenant ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('auth.tenantName')}>
                  <Input required value={form.tenantName} onChange={set('tenantName')} placeholder="LPK Cerdas" />
                </Field>
                <Field label={t('auth.slug')} hint={t('auth.slugHint')}>
                  <Input required value={form.slug} onChange={set('slug')} placeholder="lpkcerdas" />
                </Field>
              </div>
            ) : null}

            {mode === 'register' && role === 'student' ? (
              <Field label={t('auth.tenantSlug')}>
                <Input
                  required
                  value={form.tenantCode}
                  onChange={set('tenantCode')}
                  placeholder="lpkcerdas"
                  readOnly={Boolean(tenantSlug)}
                />
              </Field>
            ) : null}

            {error ? <Alert tone="error">{error}</Alert> : null}

            <Button type="submit" disabled={busy} className="w-full">
              {busy ? t('common.loading') : mode === 'login' ? t('auth.loginCta') : t('auth.registerCta')}
              <ArrowRight size={16} />
            </Button>
          </form>
          )}

          <div className="mt-5 flex items-center justify-between text-sm">
            <span className="text-ink-500">{mode === 'login' ? t('auth.noAccount') : t('auth.alreadyHave')}</span>
            <Link
              to={mode === 'login' ? (isTenant ? `/${tenantSlug}/daftar` : '/register') : isTenant ? `/${tenantSlug}/masuk` : '/login'}
              className="font-semibold text-brand-600 hover:text-brand-700"
            >
              {mode === 'login' ? t('common.register') : t('common.login')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
