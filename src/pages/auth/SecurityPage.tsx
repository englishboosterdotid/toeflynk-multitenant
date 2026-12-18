import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, Copy, KeyRound, Loader2, LogOut, Monitor, ShieldCheck, Smartphone } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Badge, Button, Field, Input, Modal, PasswordInput, Spinner } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { dateTime } from '../../lib/format'

interface SessionRow {
  id: string
  ip: string | null
  userAgent: string | null
  createdAt: string
  expiresAt: string
  current: boolean
}

function deviceLabel(userAgent: string | null) {
  if (!userAgent) return 'Perangkat tidak dikenal'
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Chrome\//.test(userAgent) && !/OPR\//.test(userAgent)
      ? 'Chrome'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : 'Browser'
  const os = /Android/.test(userAgent)
    ? 'Android'
    : /iPhone|iPad|iOS/.test(userAgent)
      ? 'iOS'
      : /Windows/.test(userAgent)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : ''
  return os ? `${browser} · ${os}` : browser
}

export default function SecurityPage() {
  const { user, memberships, refresh, logout } = useAuth()
  const queryClient = useQueryClient()
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null)
  const [qr, setQr] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)
  const [disableOpen, setDisableOpen] = useState(false)
  const [disableForm, setDisableForm] = useState({ password: '', code: '' })
  const [disableError, setDisableError] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [regenOpen, setRegenOpen] = useState(false)
  const [regenPassword, setRegenPassword] = useState('')
  const [regenError, setRegenError] = useState('')
  const [pwForm, setPwForm] = useState({ current: '', next: '', confirm: '' })
  const [pwError, setPwError] = useState('')

  const sessions = useQuery({
    queryKey: ['auth-sessions'],
    queryFn: () => api.get<{ sessions: SessionRow[] }>('/api/auth/sessions'),
  })

  useEffect(() => {
    if (!setup) {
      setQr('')
      return
    }
    let active = true
    QRCode.toDataURL(setup.otpauthUrl, { width: 200, margin: 1 })
      .then((url) => {
        if (active) setQr(url)
      })
      .catch(() => {
        /* QR gagal dibuat — kunci manual tetap tersedia */
      })
    return () => {
      active = false
    }
  }, [setup])

  const startSetup = useMutation({
    mutationFn: () => api.post<{ secret: string; otpauthUrl: string }>('/api/auth/2fa/setup'),
    onSuccess: (data) => {
      setSetup(data)
      setCode('')
      setError('')
      setNotice('')
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Gagal memulai penyiapan 2FA'),
  })

  const enable = useMutation({
    mutationFn: () => api.post<{ ok: boolean; recoveryCodes?: string[] }>('/api/auth/2fa/enable', { code: code.trim() }),
    onSuccess: async (data) => {
      await refresh()
      setSetup(null)
      setQr('')
      setCode('')
      setError('')
      setRecoveryCodes(data.recoveryCodes ?? [])
      setNotice('Verifikasi dua langkah aktif. Saat masuk berikutnya Anda akan diminta kode 6 digit.')
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Kode verifikasi tidak valid'),
  })

  const regenerate = useMutation({
    mutationFn: () =>
      api.post<{ recoveryCodes: string[] }>('/api/auth/2fa/recovery-codes', { password: regenPassword }),
    onSuccess: (data) => {
      setRecoveryCodes(data.recoveryCodes)
      setRegenOpen(false)
      setRegenPassword('')
      setRegenError('')
      setNotice('Kode pemulihan baru dibuat. Kode lama sudah tidak berlaku.')
    },
    onError: (err) => setRegenError(err instanceof ApiError ? err.message : 'Gagal membuat kode pemulihan'),
  })

  const changePassword = useMutation({
    mutationFn: () =>
      api.post('/api/auth/password/change', {
        currentPassword: pwForm.current,
        newPassword: pwForm.next,
      }),
    onSuccess: () => {
      setPwForm({ current: '', next: '', confirm: '' })
      setPwError('')
      setNotice('Kata sandi diperbarui. Sesi di perangkat lain telah dikeluarkan.')
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] })
    },
    onError: (err) => setPwError(err instanceof ApiError ? err.message : 'Gagal mengganti kata sandi'),
  })

  const copyRecovery = () => {
    void navigator.clipboard.writeText(recoveryCodes.join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const disable = useMutation({
    mutationFn: () => api.post('/api/auth/2fa/disable', disableForm),
    onSuccess: async () => {
      await refresh()
      setDisableOpen(false)
      setDisableForm({ password: '', code: '' })
      setDisableError('')
      setNotice('Verifikasi dua langkah dinonaktifkan.')
    },
    onError: (err) => setDisableError(err instanceof ApiError ? err.message : 'Gagal menonaktifkan 2FA'),
  })

  const revoke = useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean; current: boolean }>(`/api/auth/sessions/${id}`),
    onSuccess: async (data) => {
      if (data.current) {
        await logout()
        return
      }
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] })
      setNotice('Sesi berhasil dikeluarkan.')
    },
  })

  const revokeOthers = useMutation({
    mutationFn: () => api.post<{ ok: boolean; revoked: number }>('/api/auth/sessions/revoke-others'),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] })
      setNotice(`${data.revoked} sesi lain berhasil dikeluarkan.`)
    },
  })

  const staff = memberships.find((m) => m.role === 'owner' || m.role === 'staff')
  const student = memberships.find((m) => m.role === 'student')
  const home = user?.isSuperadmin ? '/admin' : staff ? `/${staff.slug}/admin` : student ? `/${student.slug}/app` : '/'

  const copySecret = () => {
    if (!setup) return
    void navigator.clipboard.writeText(setup.secret)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-5 py-4">
          <Link to={home} className="flex items-center gap-2 text-sm font-semibold text-ink-600 hover:text-ink-900">
            <ArrowLeft size={16} /> Kembali ke dasbor
          </Link>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Keamanan akun</span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-8">
        <h1 className="text-2xl font-extrabold">Keamanan akun</h1>
        <p className="mt-1 text-sm text-ink-500">
          Masuk sebagai <b>{user?.email}</b>. Lindungi akun dengan verifikasi dua langkah dan kelola perangkat yang masih masuk.
        </p>

        {notice ? (
          <div className="mt-4">
            <Alert tone="success">{notice}</Alert>
          </div>
        ) : null}

        <section className="card mt-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold">
                <ShieldCheck size={18} className="text-brand-600" /> Verifikasi dua langkah (2FA)
              </h2>
              <p className="mt-1 max-w-xl text-sm text-ink-500">
                Gunakan aplikasi autentikator (Google Authenticator, Authy, 1Password, dsb.) untuk mendapatkan kode 6 digit saat masuk.
              </p>
            </div>
            {user?.twoFactorEnabled ? (
              <Badge tone="green">Aktif</Badge>
            ) : (
              <Badge tone="slate">Nonaktif</Badge>
            )}
          </div>

          {user?.twoFactorEnabled ? (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                <span>Akun Anda dilindungi verifikasi dua langkah.</span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setRegenOpen(true)
                      setRegenPassword('')
                      setRegenError('')
                    }}
                  >
                    Buat ulang kode pemulihan
                  </Button>
                  <Button variant="ghost" onClick={() => { setDisableOpen(true); setDisableError(''); setDisableForm({ password: '', code: '' }) }}>
                    Nonaktifkan 2FA
                  </Button>
                </div>
              </div>
              <p className="text-[11px] text-ink-400">
                Kode pemulihan dipakai sekali saat aplikasi autentikator tidak dapat diakses. Setiap kode hanya berlaku satu kali.
              </p>
            </div>
          ) : setup ? (
            <div className="mt-5 space-y-4">
              {error ? <Alert tone="error">{error}</Alert> : null}
              <div className="flex flex-col gap-5 sm:flex-row">
                <div className="flex h-52 w-52 shrink-0 items-center justify-center rounded-2xl border border-ink-200 bg-white p-3">
                  {qr ? <img src={qr} alt="QR 2FA" className="h-full w-full" /> : <Loader2 className="animate-spin text-ink-400" size={22} />}
                </div>
                <div className="min-w-0 flex-1 space-y-3">
                  <p className="text-sm text-ink-600">
                    1. Pindai QR dengan aplikasi autentikator, atau masukkan kunci manual berikut:
                  </p>
                  <div className="flex items-center gap-2 rounded-xl bg-ink-50 px-3 py-2">
                    <code className="min-w-0 flex-1 break-all font-mono text-xs font-bold">{setup.secret}</code>
                    <button type="button" onClick={copySecret} className="shrink-0 text-ink-400 hover:text-brand-600" title="Salin kunci">
                      {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
                    </button>
                  </div>
                  <p className="text-sm text-ink-600">2. Masukkan kode 6 digit yang muncul di aplikasi:</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={8}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, ''))}
                      placeholder="123456"
                      className="w-40 text-center font-mono text-lg tracking-[0.3em]"
                    />
                    <Button disabled={code.length < 6 || enable.isPending} onClick={() => enable.mutate()}>
                      {enable.isPending ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
                      Verifikasi &amp; aktifkan
                    </Button>
                    <Button variant="ghost" onClick={() => { setSetup(null); setError('') }}>
                      Batal
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {error ? <Alert tone="error">{error}</Alert> : null}
              <Button disabled={startSetup.isPending} onClick={() => startSetup.mutate()}>
                {startSetup.isPending ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                Aktifkan 2FA
              </Button>
            </div>
          )}
        </section>

        <section className="card mt-5 p-6">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <KeyRound size={18} className="text-brand-600" /> Ganti kata sandi
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            Setelah kata sandi diganti, semua sesi di perangkat lain otomatis dikeluarkan.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Field label="Kata sandi saat ini">
              <PasswordInput
                value={pwForm.current}
                autoComplete="current-password"
                onChange={(e) => setPwForm((prev) => ({ ...prev, current: e.target.value }))}
              />
            </Field>
            <Field label="Kata sandi baru" hint="Minimal 8 karakter.">
              <PasswordInput
                value={pwForm.next}
                autoComplete="new-password"
                onChange={(e) => setPwForm((prev) => ({ ...prev, next: e.target.value }))}
              />
            </Field>
            <Field label="Ulangi kata sandi baru">
              <PasswordInput
                value={pwForm.confirm}
                autoComplete="new-password"
                onChange={(e) => setPwForm((prev) => ({ ...prev, confirm: e.target.value }))}
              />
            </Field>
          </div>
          {pwForm.confirm && pwForm.next !== pwForm.confirm ? (
            <p className="mt-2 text-xs text-rose-600">Konfirmasi kata sandi tidak sama.</p>
          ) : null}
          {pwError ? (
            <div className="mt-3">
              <Alert tone="error">{pwError}</Alert>
            </div>
          ) : null}
          <Button
            className="mt-4"
            disabled={
              changePassword.isPending ||
              !pwForm.current ||
              pwForm.next.length < 8 ||
              pwForm.next !== pwForm.confirm
            }
            onClick={() => changePassword.mutate()}
          >
            {changePassword.isPending ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
            Simpan kata sandi baru
          </Button>
        </section>

        <section className="card mt-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Monitor size={18} className="text-brand-600" /> Sesi &amp; perangkat aktif
              </h2>
              <p className="mt-1 text-sm text-ink-500">Keluarkan perangkat yang tidak Anda kenali. Sesi saat ini tetap dipertahankan.</p>
            </div>
            <Button
              variant="ghost"
              disabled={revokeOthers.isPending || (sessions.data?.sessions.length ?? 0) <= 1}
              onClick={() => revokeOthers.mutate()}
            >
              {revokeOthers.isPending ? <Loader2 size={15} className="animate-spin" /> : <LogOut size={15} />}
              Keluarkan semua perangkat lain
            </Button>
          </div>

          {sessions.isLoading ? (
            <Spinner />
          ) : (
            <ul className="mt-4 divide-y divide-ink-100">
              {(sessions.data?.sessions ?? []).map((session) => (
                <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 rounded-lg bg-ink-100 p-2 text-ink-500">
                      {/Android|iPhone|iPad|iOS/.test(session.userAgent ?? '') ? <Smartphone size={15} /> : <Monitor size={15} />}
                    </span>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        {deviceLabel(session.userAgent)}
                        {session.current ? <Badge tone="green">Perangkat ini</Badge> : null}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-500">
                        IP {session.ip || '—'} · masuk {dateTime(session.createdAt)} · berlaku sampai {dateTime(session.expiresAt)}
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    className="px-2.5 py-1.5 text-xs"
                    disabled={revoke.isPending}
                    onClick={() => revoke.mutate(session.id)}
                  >
                    {session.current ? 'Keluar' : 'Keluarkan'}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <Modal
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        title="Nonaktifkan verifikasi dua langkah"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDisableOpen(false)}>Batal</Button>
            <Button
              variant="danger"
              disabled={
                !disableForm.password ||
                (user?.twoFactorEnabled && disableForm.code.replace(/[^A-Za-z0-9]/g, '').length < 6) ||
                disable.isPending
              }
              onClick={() => disable.mutate()}
            >
              {disable.isPending ? <Loader2 size={15} className="animate-spin" /> : null}
              Nonaktifkan
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {disableError ? <Alert tone="error">{disableError}</Alert> : null}
          <Field label="Kata sandi akun">
            <PasswordInput value={disableForm.password} onChange={(e) => setDisableForm((prev) => ({ ...prev, password: e.target.value }))} />
          </Field>
          <Field label="Kode autentikator atau kode pemulihan" hint="Kode 6 digit dari aplikasi autentikator, atau kode pemulihan format XXXX-XXXX.">
            <Input
              maxLength={12}
              value={disableForm.code}
              onChange={(e) => setDisableForm((prev) => ({ ...prev, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') }))}
              placeholder="123456 atau ABCD-EFGH"
              className="font-mono"
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={regenOpen}
        onClose={() => setRegenOpen(false)}
        title="Buat ulang kode pemulihan"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRegenOpen(false)}>Batal</Button>
            <Button disabled={!regenPassword || regenerate.isPending} onClick={() => regenerate.mutate()}>
              {regenerate.isPending ? <Loader2 size={15} className="animate-spin" /> : null}
              Buat kode baru
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {regenError ? <Alert tone="error">{regenError}</Alert> : null}
          <p className="text-sm text-ink-500">Kode pemulihan lama akan langsung tidak berlaku. Masukkan kata sandi akun untuk melanjutkan.</p>
          <Field label="Kata sandi akun">
            <PasswordInput value={regenPassword} onChange={(e) => setRegenPassword(e.target.value)} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={recoveryCodes.length > 0}
        onClose={() => setRecoveryCodes([])}
        title="Simpan kode pemulihan Anda"
        footer={
          <Button onClick={() => setRecoveryCodes([])}>
            <Check size={15} /> Saya sudah menyimpan
          </Button>
        }
      >
        <div className="space-y-3">
          <Alert tone="warn">
            Kode ini hanya ditampilkan sekali. Simpan di tempat aman — setiap kode dapat dipakai satu kali untuk masuk bila aplikasi
            autentikator tidak dapat diakses.
          </Alert>
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-ink-200 bg-ink-50 p-4">
            {recoveryCodes.map((item) => (
              <code key={item} className="text-center font-mono text-sm font-bold tracking-wide">
                {item}
              </code>
            ))}
          </div>
          <Button variant="ghost" className="w-full" onClick={copyRecovery}>
            {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Tersalin' : 'Salin semua kode'}
          </Button>
        </div>
      </Modal>
    </div>
  )
}
