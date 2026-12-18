import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Bell, Check, Copy, Download, KeyRound, Loader2, LogOut, Monitor, ShieldCheck, Smartphone, Trash2 } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Badge, Button, Field, Input, Modal, PasswordInput, Spinner } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { dateTime } from '../../lib/format'
import { useTr } from '../../lib/i18n'

interface SessionRow {
  id: string
  ip: string | null
  userAgent: string | null
  createdAt: string
  expiresAt: string
  current: boolean
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(base64)
  const output = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i)
  return output
}

function deviceLabel(userAgent: string | null) {
  if (!userAgent) return 'Unknown device'
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /Chrome\//.test(userAgent) && !/OPR\//.test(userAgent) ? 'Chrome' : /Firefox\//.test(userAgent) ? 'Firefox' : /Safari\//.test(userAgent) ? 'Safari' : 'Browser'
  const os = /Android/.test(userAgent) ? 'Android' : /iPhone|iPad|iOS/.test(userAgent) ? 'iOS' : /Windows/.test(userAgent) ? 'Windows' : /Mac OS X|Macintosh/.test(userAgent) ? 'macOS' : /Linux/.test(userAgent) ? 'Linux' : ''
  return os ? `${browser} · ${os}` : browser
}

export default function SecurityPage() {
  const { user, memberships, refresh, logout } = useAuth()
  const tr = useTr()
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
  const [exporting, setExporting] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteForm, setDeleteForm] = useState({ password: '', confirm: '' })
  const [deleteError, setDeleteError] = useState('')
  const [pushSupported, setPushSupported] = useState(false)
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)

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
      .catch(() => {})
    return () => {
      active = false
    }
  }, [setup])

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return
    setPushSupported(true)
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => (reg ? reg.pushManager.getSubscription() : null))
      .then((sub) => setPushEnabled(Boolean(sub)))
      .catch(() => {})
  }, [])

  const startSetup = useMutation({
    mutationFn: () => api.post<{ secret: string; otpauthUrl: string }>('/api/auth/2fa/setup'),
    onSuccess: (data) => {
      setSetup(data)
      setCode('')
      setError('')
      setNotice('')
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : tr('Gagal memulai penyiapan 2FA', 'Failed to start 2FA setup')),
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
      setNotice(tr('Verifikasi dua langkah aktif. Saat masuk berikutnya Anda akan diminta kode 6 digit.', 'Two-step verification is active. You will be asked for a 6-digit code next time you sign in.'))
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : tr('Kode verifikasi tidak valid', 'Invalid verification code')),
  })

  const regenerate = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>('/api/auth/2fa/recovery-codes', { password: regenPassword }),
    onSuccess: (data) => {
      setRecoveryCodes(data.recoveryCodes)
      setRegenOpen(false)
      setRegenPassword('')
      setRegenError('')
      setNotice(tr('Kode pemulihan baru dibuat. Kode lama sudah tidak berlaku.', 'New recovery codes generated. Old codes no longer work.'))
    },
    onError: (err) => setRegenError(err instanceof ApiError ? err.message : tr('Gagal membuat kode pemulihan', 'Failed to generate recovery codes')),
  })

  const disable = useMutation({
    mutationFn: () => api.post('/api/auth/2fa/disable', disableForm),
    onSuccess: async () => {
      await refresh()
      setDisableOpen(false)
      setDisableForm({ password: '', code: '' })
      setDisableError('')
      setNotice(tr('Verifikasi dua langkah dinonaktifkan.', 'Two-step verification disabled.'))
    },
    onError: (err) => setDisableError(err instanceof ApiError ? err.message : tr('Gagal menonaktifkan 2FA', 'Failed to disable 2FA')),
  })

  const changePassword = useMutation({
    mutationFn: () => api.post('/api/auth/password/change', { currentPassword: pwForm.current, newPassword: pwForm.next }),
    onSuccess: () => {
      setPwForm({ current: '', next: '', confirm: '' })
      setPwError('')
      setNotice(tr('Kata sandi diperbarui. Sesi di perangkat lain telah dikeluarkan.', 'Password updated. Sessions on other devices have been signed out.'))
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] })
    },
    onError: (err) => setPwError(err instanceof ApiError ? err.message : tr('Gagal mengganti kata sandi', 'Failed to change password')),
  })

  const deleteAccount = useMutation({
    mutationFn: () => api.del('/api/auth/account', { password: deleteForm.password, confirm: deleteForm.confirm }),
    onSuccess: async () => {
      await logout()
    },
    onError: (err) => setDeleteError(err instanceof ApiError ? err.message : tr('Gagal menghapus akun', 'Failed to delete account')),
  })

  const revoke = useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean; current: boolean }>(`/api/auth/sessions/${id}`),
    onSuccess: async (data) => {
      if (data.current) {
        await logout()
        return
      }
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] })
      setNotice(tr('Sesi berhasil dikeluarkan.', 'Session signed out.'))
    },
  })

  const revokeOthers = useMutation({
    mutationFn: () => api.post<{ ok: boolean; revoked: number }>('/api/auth/sessions/revoke-others'),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] })
      setNotice(tr(`${data.revoked} sesi lain berhasil dikeluarkan.`, `${data.revoked} other sessions signed out.`))
    },
  })

  const copySecret = () => {
    if (!setup) return
    void navigator.clipboard.writeText(setup.secret)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const copyRecovery = () => {
    void navigator.clipboard.writeText(recoveryCodes.join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const enablePush = async () => {
    setPushBusy(true)
    try {
      const keyRes = await api.get<{ publicKey: string | null }>('/api/push/key')
      if (!keyRes.publicKey) {
        setNotice(tr('Notifikasi browser belum dikonfigurasi di server (VAPID belum diisi).', 'Browser notifications are not configured on the server yet (VAPID missing).'))
        return
      }
      const reg = await navigator.serviceWorker.getRegistration()
      if (!reg) {
        setNotice(tr('Service worker belum aktif. Muat ulang halaman ini terlebih dahulu.', 'Service worker is not active yet. Reload this page first.'))
        return
      }
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setNotice(tr('Izin notifikasi ditolak oleh browser.', 'Notification permission was denied by the browser.'))
        return
      }
      const existing = await reg.pushManager.getSubscription()
      const subscription =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey),
        }))
      const json = subscription.toJSON()
      await api.post('/api/push/subscribe', {
        endpoint: subscription.endpoint,
        keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
        tenantSlug: memberships[0]?.slug,
      })
      setPushEnabled(true)
      setNotice(tr('Notifikasi browser diaktifkan di perangkat ini.', 'Browser notifications enabled on this device.'))
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : tr('Gagal mengaktifkan notifikasi browser.', 'Failed to enable browser notifications.'))
    } finally {
      setPushBusy(false)
    }
  }

  const disablePush = async () => {
    setPushBusy(true)
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      const subscription = reg ? await reg.pushManager.getSubscription() : null
      if (subscription) {
        await api.del('/api/push/subscribe', { endpoint: subscription.endpoint }).catch(() => {})
        await subscription.unsubscribe().catch(() => {})
      }
      setPushEnabled(false)
      setNotice(tr('Notifikasi browser dimatikan di perangkat ini.', 'Browser notifications disabled on this device.'))
    } finally {
      setPushBusy(false)
    }
  }

  const exportData = async () => {
    setExporting(true)
    try {
      const data = await api.get<Record<string, unknown>>('/api/auth/export')
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `toeflynk-data-${user?.email ?? 'akun'}.json`
      link.click()
      URL.revokeObjectURL(url)
      setNotice(tr('Data pribadi Anda berhasil diunduh sebagai file JSON.', 'Your personal data was downloaded as a JSON file.'))
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : tr('Gagal mengunduh data', 'Failed to download data'))
    } finally {
      setExporting(false)
    }
  }

  const staff = memberships.find((m) => m.role === 'owner' || m.role === 'staff')
  const student = memberships.find((m) => m.role === 'student')
  const home = user?.isSuperadmin ? '/admin' : staff ? `/${staff.slug}/admin` : student ? `/${student.slug}/app` : '/'

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-5 py-4">
          <Link to={home} className="flex items-center gap-2 text-sm font-semibold text-ink-600 hover:text-ink-900">
            <ArrowLeft size={16} /> {tr('Kembali ke dasbor', 'Back to dashboard')}
          </Link>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">{tr('Keamanan akun', 'Account security')}</span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-8">
        <h1 className="text-2xl font-extrabold">{tr('Keamanan akun', 'Account security')}</h1>
        <p className="mt-1 text-sm text-ink-500">
          {tr('Masuk sebagai', 'Signed in as')} <b>{user?.email}</b>. {tr('Lindungi akun dengan verifikasi dua langkah dan kelola perangkat yang masih masuk.', 'Protect your account with two-step verification and manage signed-in devices.')}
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
                <ShieldCheck size={18} className="text-brand-600" /> {tr('Verifikasi dua langkah (2FA)', 'Two-step verification (2FA)')}
              </h2>
              <p className="mt-1 max-w-xl text-sm text-ink-500">
                {tr('Gunakan aplikasi autentikator (Google Authenticator, Authy, 1Password, dsb.) untuk mendapatkan kode 6 digit saat masuk.', 'Use an authenticator app (Google Authenticator, Authy, 1Password, etc.) to get a 6-digit code when signing in.')}
              </p>
            </div>
            {user?.twoFactorEnabled ? <Badge tone="green">{tr('Aktif', 'Active')}</Badge> : <Badge tone="slate">{tr('Nonaktif', 'Inactive')}</Badge>}
          </div>

          {user?.twoFactorEnabled ? (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                <span>{tr('Akun Anda dilindungi verifikasi dua langkah.', 'Your account is protected by two-step verification.')}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setRegenOpen(true)
                      setRegenPassword('')
                      setRegenError('')
                    }}
                  >
                    {tr('Buat ulang kode pemulihan', 'Regenerate recovery codes')}
                  </Button>
                  <Button variant="ghost" onClick={() => { setDisableOpen(true); setDisableError(''); setDisableForm({ password: '', code: '' }) }}>
                    {tr('Nonaktifkan 2FA', 'Disable 2FA')}
                  </Button>
                </div>
              </div>
              <p className="text-[11px] text-ink-400">
                {tr('Kode pemulihan dipakai sekali saat aplikasi autentikator tidak dapat diakses. Setiap kode hanya berlaku satu kali.', 'Recovery codes are single-use when your authenticator app is unavailable. Each code works once.')}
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
                    {tr('1. Pindai QR dengan aplikasi autentikator, atau masukkan kunci manual berikut:', '1. Scan the QR with your authenticator app, or enter this manual key:')}
                  </p>
                  <div className="flex items-center gap-2 rounded-xl bg-ink-50 px-3 py-2">
                    <code className="min-w-0 flex-1 break-all font-mono text-xs font-bold">{setup.secret}</code>
                    <button type="button" onClick={copySecret} className="shrink-0 text-ink-400 hover:text-brand-600" title={tr('Salin kunci', 'Copy key')}>
                      {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
                    </button>
                  </div>
                  <p className="text-sm text-ink-600">{tr('2. Masukkan kode 6 digit yang muncul di aplikasi:', '2. Enter the 6-digit code shown in the app:')}</p>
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
                      {tr('Verifikasi & aktifkan', 'Verify & enable')}
                    </Button>
                    <Button variant="ghost" onClick={() => { setSetup(null); setError('') }}>
                      {tr('Batal', 'Cancel')}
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
                {tr('Aktifkan 2FA', 'Enable 2FA')}
              </Button>
            </div>
          )}
        </section>

        <section className="card mt-5 p-6">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <KeyRound size={18} className="text-brand-600" /> {tr('Ganti kata sandi', 'Change password')}
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {tr('Setelah kata sandi diganti, semua sesi di perangkat lain otomatis dikeluarkan.', 'After changing your password, sessions on all other devices are signed out.')}
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Field label={tr('Kata sandi saat ini', 'Current password')}>
              <PasswordInput value={pwForm.current} autoComplete="current-password" onChange={(e) => setPwForm((prev) => ({ ...prev, current: e.target.value }))} />
            </Field>
            <Field label={tr('Kata sandi baru', 'New password')} hint={tr('Minimal 8 karakter.', 'At least 8 characters.')}>
              <PasswordInput value={pwForm.next} autoComplete="new-password" onChange={(e) => setPwForm((prev) => ({ ...prev, next: e.target.value }))} />
            </Field>
            <Field label={tr('Ulangi kata sandi baru', 'Repeat new password')}>
              <PasswordInput value={pwForm.confirm} autoComplete="new-password" onChange={(e) => setPwForm((prev) => ({ ...prev, confirm: e.target.value }))} />
            </Field>
          </div>
          {pwForm.confirm && pwForm.next !== pwForm.confirm ? (
            <p className="mt-2 text-xs text-rose-600">{tr('Konfirmasi kata sandi tidak sama.', 'Password confirmation does not match.')}</p>
          ) : null}
          {pwError ? (
            <div className="mt-3">
              <Alert tone="error">{pwError}</Alert>
            </div>
          ) : null}
          <Button
            className="mt-4"
            disabled={changePassword.isPending || !pwForm.current || pwForm.next.length < 8 || pwForm.next !== pwForm.confirm}
            onClick={() => changePassword.mutate()}
          >
            {changePassword.isPending ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
            {tr('Simpan kata sandi baru', 'Save new password')}
          </Button>
        </section>

        <section className="card mt-5 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Bell size={18} className="text-brand-600" /> {tr('Notifikasi browser (PWA)', 'Browser notifications (PWA)')}
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-ink-500">
                {tr('Terima pengumuman dan info penting langsung di perangkat ini, meskipun aplikasi sedang tidak terbuka.', 'Receive announcements and important updates on this device even when the app is closed.')}
              </p>
            </div>
            {pushEnabled ? <Badge tone="green">{tr('Aktif', 'Active')}</Badge> : <Badge tone="slate">{tr('Nonaktif', 'Inactive')}</Badge>}
          </div>
          <div className="mt-4">
            {!pushSupported ? (
              <p className="text-xs text-ink-400">{tr('Browser ini tidak mendukung Web Push.', 'This browser does not support Web Push.')}</p>
            ) : pushEnabled ? (
              <Button variant="ghost" disabled={pushBusy} onClick={() => void disablePush()}>
                {pushBusy ? <Loader2 size={15} className="animate-spin" /> : <Bell size={15} />} {tr('Matikan di perangkat ini', 'Turn off on this device')}
              </Button>
            ) : (
              <Button disabled={pushBusy} onClick={() => void enablePush()}>
                {pushBusy ? <Loader2 size={15} className="animate-spin" /> : <Bell size={15} />} {tr('Aktifkan di perangkat ini', 'Enable on this device')}
              </Button>
            )}
          </div>
        </section>

        <section className="card mt-5 p-6">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Download size={18} className="text-brand-600" /> {tr('Privasi & data pribadi', 'Privacy & personal data')}
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-500">
            {tr(
              'Unduh salinan data pribadi Anda (profil, pesanan, paket, riwayat ujian, sertifikat) atau hapus akun. Penghapusan akun bersifat anonimisasi: data ujian & transaksi tetap tersimpan tanpa identitas untuk kewajiban hukum dan akuntansi.',
              'Download a copy of your personal data (profile, orders, packages, exam history, certificates) or delete your account. Deletion anonymises your account: exam and transaction records remain without identity for legal and accounting obligations.',
            )}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button variant="ghost" disabled={exporting} onClick={() => void exportData()}>
              {exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
              {tr('Unduh data saya', 'Download my data')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setDeleteOpen(true)
                setDeleteForm({ password: '', confirm: '' })
                setDeleteError('')
              }}
            >
              <Trash2 size={15} /> {tr('Hapus akun', 'Delete account')}
            </Button>
          </div>
        </section>

        <section className="card mt-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Monitor size={18} className="text-brand-600" /> {tr('Sesi & perangkat aktif', 'Active sessions & devices')}
              </h2>
              <p className="mt-1 text-sm text-ink-500">
                {tr('Keluarkan perangkat yang tidak Anda kenali. Sesi saat ini tetap dipertahankan.', 'Sign out devices you do not recognise. The current session is kept.')}
              </p>
            </div>
            <Button
              variant="ghost"
              disabled={revokeOthers.isPending || (sessions.data?.sessions.length ?? 0) <= 1}
              onClick={() => revokeOthers.mutate()}
            >
              {revokeOthers.isPending ? <Loader2 size={15} className="animate-spin" /> : <LogOut size={15} />}
              {tr('Keluarkan semua perangkat lain', 'Sign out all other devices')}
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
                        {session.current ? <Badge tone="green">{tr('Perangkat ini', 'This device')}</Badge> : null}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-500">
                        IP {session.ip || '—'} · {tr('masuk', 'signed in')} {dateTime(session.createdAt)} · {tr('berlaku sampai', 'valid until')} {dateTime(session.expiresAt)}
                      </p>
                    </div>
                  </div>
                  <Button variant="ghost" className="px-2.5 py-1.5 text-xs" disabled={revoke.isPending} onClick={() => revoke.mutate(session.id)}>
                    {session.current ? tr('Keluar', 'Sign out') : tr('Keluarkan', 'Sign out')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={tr('Hapus akun', 'Delete account')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>{tr('Batal', 'Cancel')}</Button>
            <Button
              variant="danger"
              disabled={deleteAccount.isPending || !deleteForm.password || deleteForm.confirm.trim().toUpperCase() !== 'HAPUS'}
              onClick={() => deleteAccount.mutate()}
            >
              {deleteAccount.isPending ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
              {tr('Hapus akun permanen', 'Delete account permanently')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {deleteError ? <Alert tone="error">{deleteError}</Alert> : null}
          <Alert tone="warn">
            {tr('Tindakan ini tidak dapat dibatalkan. Anda akan keluar dari semua perangkat dan tidak dapat masuk lagi dengan email ini.', 'This action cannot be undone. You will be signed out everywhere and can no longer sign in with this email.')}
          </Alert>
          <Field label={tr('Kata sandi akun', 'Account password')}>
            <PasswordInput value={deleteForm.password} onChange={(e) => setDeleteForm((prev) => ({ ...prev, password: e.target.value }))} />
          </Field>
          <Field label={tr('Konfirmasi', 'Confirmation')} hint={tr('Ketik HAPUS (huruf kapital) untuk melanjutkan.', 'Type HAPUS (uppercase) to continue.')}>
            <Input value={deleteForm.confirm} onChange={(e) => setDeleteForm((prev) => ({ ...prev, confirm: e.target.value }))} placeholder="HAPUS" />
          </Field>
        </div>
      </Modal>

      <Modal
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        title={tr('Nonaktifkan verifikasi dua langkah', 'Disable two-step verification')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDisableOpen(false)}>{tr('Batal', 'Cancel')}</Button>
            <Button
              variant="danger"
              disabled={!disableForm.password || (user?.twoFactorEnabled && disableForm.code.replace(/[^A-Za-z0-9]/g, '').length < 6) || disable.isPending}
              onClick={() => disable.mutate()}
            >
              {disable.isPending ? <Loader2 size={15} className="animate-spin" /> : null}
              {tr('Nonaktifkan', 'Disable')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {disableError ? <Alert tone="error">{disableError}</Alert> : null}
          <Field label={tr('Kata sandi akun', 'Account password')}>
            <PasswordInput value={disableForm.password} onChange={(e) => setDisableForm((prev) => ({ ...prev, password: e.target.value }))} />
          </Field>
          <Field
            label={tr('Kode autentikator atau kode pemulihan', 'Authenticator or recovery code')}
            hint={tr('Kode 6 digit dari aplikasi autentikator, atau kode pemulihan format XXXX-XXXX.', '6-digit code from your authenticator app, or a recovery code in XXXX-XXXX format.')}
          >
            <Input
              maxLength={12}
              value={disableForm.code}
              onChange={(e) => setDisableForm((prev) => ({ ...prev, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') }))}
              placeholder="123456 / ABCD-EFGH"
              className="font-mono"
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={regenOpen}
        onClose={() => setRegenOpen(false)}
        title={tr('Buat ulang kode pemulihan', 'Regenerate recovery codes')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRegenOpen(false)}>{tr('Batal', 'Cancel')}</Button>
            <Button disabled={!regenPassword || regenerate.isPending} onClick={() => regenerate.mutate()}>
              {regenerate.isPending ? <Loader2 size={15} className="animate-spin" /> : null}
              {tr('Buat kode baru', 'Generate new codes')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {regenError ? <Alert tone="error">{regenError}</Alert> : null}
          <p className="text-sm text-ink-500">
            {tr('Kode pemulihan lama akan langsung tidak berlaku. Masukkan kata sandi akun untuk melanjutkan.', 'Old recovery codes will stop working immediately. Enter your account password to continue.')}
          </p>
          <Field label={tr('Kata sandi akun', 'Account password')}>
            <PasswordInput value={regenPassword} onChange={(e) => setRegenPassword(e.target.value)} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={recoveryCodes.length > 0}
        onClose={() => setRecoveryCodes([])}
        title={tr('Simpan kode pemulihan Anda', 'Save your recovery codes')}
        footer={
          <Button onClick={() => setRecoveryCodes([])}>
            <Check size={15} /> {tr('Saya sudah menyimpan', 'I have saved them')}
          </Button>
        }
      >
        <div className="space-y-3">
          <Alert tone="warn">
            {tr(
              'Kode ini hanya ditampilkan sekali. Simpan di tempat aman — setiap kode dapat dipakai satu kali untuk masuk bila aplikasi autentikator tidak dapat diakses.',
              'These codes are shown only once. Store them safely — each code can be used once to sign in if your authenticator app is unavailable.',
            )}
          </Alert>
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-ink-200 bg-ink-50 p-4">
            {recoveryCodes.map((item) => (
              <code key={item} className="text-center font-mono text-sm font-bold tracking-wide">
                {item}
              </code>
            ))}
          </div>
          <Button variant="ghost" className="w-full" onClick={copyRecovery}>
            {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? tr('Tersalin', 'Copied') : tr('Salin semua kode', 'Copy all codes')}
          </Button>
        </div>
      </Modal>
    </div>
  )
}
