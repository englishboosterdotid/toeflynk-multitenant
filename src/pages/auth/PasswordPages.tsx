import { useState } from 'react'
import { ArrowLeft, CheckCircle2, KeyRound, Mail } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Button, Field, Input } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useI18n } from '../../lib/i18n'

function Shell({ children, title, subtitle }: { children: React.ReactNode; title: string; subtitle: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-50 px-5 py-12">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-8 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-500 hover:text-ink-800">
          <ArrowLeft size={15} /> Toeflynk
        </Link>
        <div className="card p-7">
          <h1 className="text-xl font-extrabold text-ink-900">{title}</h1>
          <p className="mt-1.5 text-sm text-ink-500">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  )
}

export function ForgotPassword() {
  const { t } = useI18n()
  const { slug } = useParams()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const loginPath = slug ? `/${slug}/masuk` : '/login'

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.post('/api/auth/password/forgot', { email })
      setSent(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengirim tautan reset')
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <Shell title="Periksa email Anda" subtitle="Kami sudah memproses permintaan Anda.">
        <div className="flex items-start gap-3 rounded-xl bg-emerald-50 px-4 py-3">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
          <div className="text-sm text-emerald-800">
            <p className="font-semibold">Tautan reset sudah dikirim</p>
            <p className="mt-1 text-emerald-700">
              Jika <span className="font-semibold">{email}</span> terdaftar, Anda akan menerima email berisi tautan untuk membuat kata sandi baru. Tautan berlaku 60 menit.
            </p>
          </div>
        </div>
        <p className="mt-4 text-xs text-ink-400">
          Tidak menerima email? Periksa folder spam, atau ulangi permintaan dalam beberapa menit.
        </p>
        <Link to={loginPath} className="btn-ghost mt-5 w-full">
          Kembali ke halaman masuk
        </Link>
      </Shell>
    )
  }

  return (
    <Shell title="Lupa kata sandi" subtitle="Masukkan email akun Anda, kami akan mengirim tautan untuk membuat kata sandi baru.">
      <form onSubmit={submit} className="space-y-4">
        <Field label={t('common.email')}>
          <Input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@email.com"
            autoComplete="email"
          />
        </Field>

        {error ? <Alert tone="error">{error}</Alert> : null}

        <Button type="submit" className="w-full" disabled={busy}>
          <Mail size={16} /> {busy ? 'Mengirim…' : 'Kirim tautan reset'}
        </Button>

        <Link to={loginPath} className="block text-center text-xs font-semibold text-ink-500 hover:text-ink-800">
          Kembali ke halaman masuk
        </Link>
      </form>
    </Shell>
  )
}

export function ResetPassword() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { slug } = useParams()
  const token = params.get('token') ?? ''

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const loginPath = slug ? `/${slug}/masuk` : '/login'
  const mismatch = confirm.length > 0 && password !== confirm

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (mismatch) return
    setBusy(true)
    setError('')
    try {
      await api.post('/api/auth/password/reset', { token, password })
      setDone(true)
      setTimeout(() => navigate(loginPath, { replace: true }), 2500)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan kata sandi')
    } finally {
      setBusy(false)
    }
  }

  if (!token) {
    return (
      <Shell title="Tautan tidak valid" subtitle="Tautan reset tidak lengkap atau sudah kedaluwarsa.">
        <Alert tone="error">Token reset tidak ditemukan pada tautan ini.</Alert>
        <Link to="/forgot" className="btn-primary mt-5 w-full">
          Minta tautan baru
        </Link>
      </Shell>
    )
  }

  if (done) {
    return (
      <Shell title="Kata sandi diperbarui" subtitle="Anda akan diarahkan ke halaman masuk.">
        <div className="flex items-start gap-3 rounded-xl bg-emerald-50 px-4 py-3">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
          <p className="text-sm text-emerald-800">Kata sandi baru sudah tersimpan. Silakan masuk dengan kata sandi tersebut.</p>
        </div>
        <Link to={loginPath} className="btn-primary mt-5 w-full">
          Masuk sekarang
        </Link>
      </Shell>
    )
  }

  return (
    <Shell title="Buat kata sandi baru" subtitle="Minimal 8 karakter. Gunakan kombinasi yang tidak dipakai di layanan lain.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Kata sandi baru">
          <Input
            required
            type="password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        </Field>
        <Field label="Ulangi kata sandi" hint={mismatch ? 'Kata sandi belum sama.' : undefined}>
          <Input
            required
            type="password"
            minLength={8}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
          />
        </Field>

        {error ? <Alert tone="error">{error}</Alert> : null}

        <Button type="submit" className="w-full" disabled={busy || mismatch || password.length < 8}>
          <KeyRound size={16} /> {busy ? 'Menyimpan…' : 'Simpan kata sandi'}
        </Button>

        <Link to={loginPath} className="block text-center text-xs font-semibold text-ink-500 hover:text-ink-800">
          Kembali ke halaman masuk
        </Link>
      </form>
    </Shell>
  )
}
