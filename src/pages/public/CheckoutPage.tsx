import { useMutation, useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  BadgeCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Ticket,
  XCircle,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Button, Field, Input, Spinner } from '../../components/ui'
import { PaymentInstructions, type PaymentInstructionData } from '../../components/PaymentInstructions'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { embedSnap, loadSnap, usePaymentConfig } from '../../lib/snap'

interface CheckoutInfo {
  tenant: { slug: string; name: string; logoUrl: string | null; brand: any }
  package: {
    id: string
    name: string
    priceIdr: number
    durationDays: number
    attemptLimit: number
    examType: string
    features: string[]
  }
}

interface GuestOrderResult {
  order: { id: string; invoiceNo: string; amountIdr: number; status: string }
  mode: 'redirect' | 'embed' | 'va' | 'qris' | 'ewallet'
  redirectUrl: string | null
  embedToken: string | null
  instructions: PaymentInstructionData | null
  method?: string
  createdAccount: boolean
  email: string
}

const EXAM_LABEL: Record<string, string> = {
  toefl_itp: 'TOEFL ITP',
  toeic: 'TOEIC L&R',
  toeic_lr: 'TOEIC L&R',
  ielts: 'IELTS Academic',
  ielts_academic: 'IELTS Academic',
  marlins: 'Marlins',
}

const rupiah = (value: number) => `Rp ${value.toLocaleString('id-ID')}`

type PayState = 'form' | 'paying' | 'paid' | 'pending' | 'closed' | 'error'

/**
 * Checkout tanpa akun.
 *
 * Snap di-embed langsung di halaman ini (bukan redirect) supaya pembeli tetap
 * berada di domain tenant — penting karena tiap reseller punya branding sendiri.
 * Kalau embed gagal, `redirectUrl` tetap tersedia sebagai jalan keluar.
 */
export default function CheckoutPage() {
  const { slug = '' } = useParams()
  const [params] = useSearchParams()
  const packageId = params.get('package') ?? ''
  const { user } = useAuth()

  const [form, setForm] = useState({ name: '', email: '', phone: '', method: 'snap' })
  const [promoInput, setPromoInput] = useState('')
  const [promo, setPromo] = useState<{ code: string; discountIdr: number; totalIdr: number } | null>(null)
  const [promoError, setPromoError] = useState('')
  const [error, setError] = useState('')
  const [payState, setPayState] = useState<PayState>('form')
  const [order, setOrder] = useState<GuestOrderResult | null>(null)
  const embeddedToken = useRef<string | null>(null)

  const info = useQuery({
    queryKey: ['checkout', slug, packageId],
    queryFn: () => api.get<CheckoutInfo>(`/api/t/${slug}/checkout/${packageId}`),
    enabled: Boolean(slug && packageId),
    retry: false,
  })

  const paymentConfig = usePaymentConfig(slug)

  useEffect(() => {
    if (!user) return
    setForm((prev) => ({
      name: prev.name || user.name,
      email: prev.email || user.email,
      phone: prev.phone,
      method: prev.method,
    }))
  }, [user])

  const checkPromo = useMutation({
    mutationFn: (code: string) =>
      api.get<{ code: string; discountIdr: number; totalIdr: number }>(
        `/api/t/${slug}/checkout/promo/${encodeURIComponent(code.trim().toUpperCase())}?packageId=${encodeURIComponent(packageId)}`,
      ),
    onSuccess: (data) => {
      setPromo(data)
      setPromoInput(data.code)
      setPromoError('')
    },
    onError: (err) => {
      setPromo(null)
      setPromoError(err instanceof Error ? err.message : 'Kode promo tidak berlaku')
    },
  })

  const submit = useMutation({
    mutationFn: () =>
      api.post<GuestOrderResult>(`/api/t/${slug}/checkout/guest`, {
        packageId,
        ...form,
        promoCode: promo?.code,
        affiliateCode: localStorage.getItem(`toeflynk:ref:${slug}`) ?? undefined,
      }),
    onSuccess: (data) => {
      setOrder(data)
      if (data.mode === 'redirect' && data.redirectUrl && !data.instructions) {
        window.location.href = data.redirectUrl
        return
      }
      setPayState('paying')
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal membuat pesanan'),
  })

  // Pasang Snap setelah container benar-benar ada di DOM.
  //
  // Sengaja tanpa flag `cancelled`: React StrictMode menjalankan effect dua kali
  // di dev (run → cleanup → run), dan membatalkan promise akan membuat embed
  // tidak pernah terjadi sama sekali. Sebagai gantinya kita ingat token mana
  // yang sudah di-embed, sehingga pemanggilan kedua tidak mengulang.
  useEffect(() => {
    if (payState !== 'paying' || !order?.embedToken) return
    const snapCfg = paymentConfig.data?.snap
    if (!snapCfg) return
    if (embeddedToken.current === order.embedToken) return
    embeddedToken.current = order.embedToken

    loadSnap(snapCfg.scriptUrl, snapCfg.clientKey)
      .then(() =>
        embedSnap(order.embedToken!, 'snap-container', {
          onSuccess: () => setPayState('paid'),
          onPending: () => setPayState('pending'),
          onError: () => setPayState('error'),
          onClose: () => setPayState('closed'),
        }),
      )
      .catch(() => setPayState('error'))
  }, [payState, order, paymentConfig.data])

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }))

  if (!packageId) {
    return (
      <div className="mx-auto max-w-md px-5 py-20 text-center">
        <Ticket className="mx-auto text-ink-300" size={30} />
        <p className="mt-3 text-sm font-semibold text-ink-800">Paket belum dipilih</p>
        <p className="mt-1 text-xs text-ink-500">Kembali ke halaman utama dan pilih paket terlebih dahulu.</p>
        <Link to={`/${slug}`} className="btn-primary mt-5">
          Lihat paket
        </Link>
      </div>
    )
  }

  if (info.isLoading) return <Spinner label="Memuat paket…" />

  if (info.isError || !info.data) {
    return (
      <div className="mx-auto max-w-md px-5 py-20 text-center">
        <p className="text-sm font-semibold text-ink-800">Paket tidak tersedia</p>
        <p className="mt-1 text-xs text-ink-500">Paket mungkin sudah tidak aktif.</p>
        <Link to={`/${slug}`} className="btn-ghost mt-5">
          Kembali
        </Link>
      </div>
    )
  }

  const { tenant, package: pkg } = info.data
  const brandColor = tenant.brand?.primary ?? '#1d4ed8'
  const canSubmit =
    form.name.trim().length >= 2 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email) && !submit.isPending
  const showingPayment = payState !== 'form'

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-ink-200/70 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4">
          <Link to={`/${slug}`} className="flex items-center gap-2 text-sm font-semibold text-ink-600 hover:text-ink-900">
            <ArrowLeft size={16} /> {tenant.name}
          </Link>
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-ink-400">
            <Lock size={12} /> Pembayaran aman
          </span>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-6 px-5 py-8 lg:grid-cols-[1fr_360px]">
        <section className="order-2 lg:order-1">
          {showingPayment ? (
            <PaymentPanel
              state={payState}
              order={order}
              slug={slug}
              brand={tenant.name}
              brandColor={brandColor}
              onRetry={() => {
                embeddedToken.current = null
                setPayState('paying')
              }}
              onBack={() => {
                embeddedToken.current = null
                setPayState('form')
                setOrder(null)
              }}
            />
          ) : (
            <>
              <h1 className="text-xl font-extrabold text-ink-900">Selesaikan pendaftaran</h1>
              <p className="mt-1 text-sm text-ink-500">
                Isi data di bawah, lalu lanjut ke pembayaran. Tidak perlu membuat akun lebih dulu.
              </p>

              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  setError('')
                  submit.mutate()
                }}
                className="card mt-5 space-y-4 p-5"
              >
                <Field label="Nama lengkap" hint="Tercetak di sertifikat.">
                  <Input required value={form.name} onChange={set('name')} placeholder="Nama sesuai identitas" autoComplete="name" />
                </Field>

                <Field label="Email" hint="Tautan pembuatan kata sandi dan struk dikirim ke sini.">
                  <Input required type="email" value={form.email} onChange={set('email')} placeholder="nama@email.com" autoComplete="email" />
                </Field>

                <Field label="Nomor WhatsApp" hint="Opsional — untuk konfirmasi pesanan.">
                  <Input value={form.phone} onChange={set('phone')} placeholder="08xxxxxxxxxx" autoComplete="tel" />
                </Field>

                <Field
                  label="Metode pembayaran"
                  hint={form.method === 'snap' ? 'Semua metode tersedia di halaman Midtrans.' : `Instruksi akan menampilkan nama ${tenant.name}.`}
                >
                  <select
                    className="input"
                    value={form.method}
                    onChange={(event) => setForm((prev) => ({ ...prev, method: event.target.value }))}
                  >
                    <option value="snap">Snap — semua metode</option>
                    <option value="bca_va">BCA Virtual Account</option>
                    <option value="mandiri_va">Mandiri Virtual Account</option>
                    <option value="bni_va">BNI Virtual Account</option>
                    <option value="bri_va">BRI Virtual Account</option>
                    <option value="permata_va">Permata Virtual Account</option>
                    <option value="qris">QRIS</option>
                    <option value="gopay">GoPay</option>
                    <option value="shopeepay">ShopeePay</option>
                  </select>
                </Field>

                <Field label="Kode promo" hint="Opsional — tekan Pakai untuk melihat potongannya.">
                  <div className="flex gap-2">
                    <Input
                      value={promoInput}
                      onChange={(event) => {
                        setPromoInput(event.target.value.toUpperCase())
                        setPromoError('')
                      }}
                      placeholder="CONTOH: HEMAT15"
                      maxLength={24}
                    />
                    <Button
                      type="button"
                      variant="soft"
                      disabled={!promoInput.trim() || checkPromo.isPending}
                      onClick={() => checkPromo.mutate(promoInput)}
                    >
                      {checkPromo.isPending ? 'Mengecek…' : 'Pakai'}
                    </Button>
                  </div>
                  {promo ? (
                    <p className="mt-1.5 flex items-center justify-between text-[11px] text-emerald-700">
                      <span>
                        <CheckCircle2 size={12} className="mr-1 inline" />
                        {promo.code} — hemat {rupiah(promo.discountIdr)}
                      </span>
                      <button
                        type="button"
                        className="font-semibold text-ink-400 hover:underline"
                        onClick={() => {
                          setPromo(null)
                          setPromoInput('')
                          setPromoError('')
                        }}
                      >
                        Hapus
                      </button>
                    </p>
                  ) : null}
                  {promoError ? <p className="mt-1.5 text-[11px] text-rose-600">{promoError}</p> : null}
                </Field>

                {error ? <Alert tone="error">{error}</Alert> : null}

                <Button type="submit" disabled={!canSubmit} className="w-full">
                  {submit.isPending ? (
                    <>
                      <Loader2 size={15} className="animate-spin" /> Menyiapkan pembayaran…
                    </>
                  ) : (
                    <>Lanjut bayar {rupiah(promo?.totalIdr ?? pkg.priceIdr)}</>
                  )}
                </Button>

                <p className="flex items-start gap-2 text-[11px] leading-relaxed text-ink-400">
                  <Mail size={13} className="mt-0.5 shrink-0" />
                  Setelah melanjutkan, kami membuatkan akun dan mengirim tautan untuk membuat kata sandi ke email Anda.
                  Punya akun?{' '}
                  <Link to={`/${slug}/masuk`} className="font-semibold text-brand-600 hover:underline">
                    Masuk di sini
                  </Link>
                  .
                </p>
              </form>

              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-ink-400">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck size={13} /> Pembayaran diproses Midtrans
                </span>
                <span className="flex items-center gap-1.5">
                  <BadgeCheck size={13} /> Sertifikat ber-QR
                </span>
              </div>
            </>
          )}
        </section>

        <aside className="order-1 lg:order-2">
          <div className="card sticky top-6 overflow-hidden">
            <div className="h-1.5" style={{ backgroundColor: brandColor }} />
            <div className="p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Ringkasan pesanan</p>
              <h2 className="mt-2 text-base font-bold text-ink-900">{pkg.name}</h2>
              <p className="mt-0.5 text-xs text-ink-500">{EXAM_LABEL[pkg.examType] ?? pkg.examType}</p>

              <dl className="mt-4 space-y-2 border-t border-ink-100 pt-4 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="flex items-center gap-1.5 text-ink-500">
                    <Clock size={12} /> Kuota percobaan
                  </dt>
                  <dd className="font-semibold text-ink-800">{pkg.attemptLimit}×</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="flex items-center gap-1.5 text-ink-500">
                    <CalendarDays size={12} /> Masa aktif
                  </dt>
                  <dd className="font-semibold text-ink-800">{pkg.durationDays} hari</dd>
                </div>
              </dl>

              {pkg.features?.length ? (
                <ul className="mt-4 space-y-1.5 border-t border-ink-100 pt-4">
                  {pkg.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-1.5 text-[11px] text-ink-600">
                      <BadgeCheck size={12} className="mt-0.5 shrink-0 text-emerald-600" /> {feature}
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="mt-4 border-t border-ink-100 pt-4">
                {promo ? (
                  <>
                    <div className="flex items-center justify-between text-xs text-ink-400">
                      <span>{promo.code}</span>
                      <span className="line-through">{rupiah(pkg.priceIdr)}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs font-semibold text-emerald-700">
                      <span>Diskon</span>
                      <span>−{rupiah(promo.discountIdr)}</span>
                    </div>
                  </>
                ) : null}
                <div className="mt-2 flex items-end justify-between">
                  <span className="text-xs text-ink-500">Total</span>
                  <span className="text-lg font-extrabold text-ink-900">
                    {rupiah(promo?.totalIdr ?? pkg.priceIdr)}
                  </span>
                </div>
              </div>
              {order ? (
                <p className="mt-2 text-[10px] text-ink-400">No. pesanan {order.order.invoiceNo}</p>
              ) : null}
            </div>
          </div>
        </aside>
      </main>
    </div>
  )
}

function PaymentPanel({
  state,
  order,
  slug,
  brand,
  brandColor,
  onRetry,
  onBack,
}: {
  state: PayState
  order: GuestOrderResult | null
  slug: string
  brand: string
  brandColor: string
  onRetry: () => void
  onBack: () => void
}) {
  if (state === 'paid' || state === 'pending') {
    const paid = state === 'paid'
    return (
      <div className="card p-6 text-center">
        {paid ? (
          <CheckCircle2 className="mx-auto text-emerald-600" size={40} />
        ) : (
          <Clock className="mx-auto text-amber-500" size={40} />
        )}
        <h1 className="mt-4 text-xl font-extrabold text-ink-900">
          {paid ? 'Pembayaran diterima' : 'Menunggu pembayaran'}
        </h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-ink-500">
          {paid
            ? 'Akses Anda sedang disiapkan. Cek email untuk tautan membuat kata sandi, lalu masuk untuk mulai simulasi.'
            : 'Pembayaran belum kami terima. Setelah Anda membayar, muat ulang halaman ini beberapa saat lagi — status akan diperbarui.'}
        </p>
        {order ? <p className="mt-3 text-[11px] text-ink-400">No. pesanan {order.order.invoiceNo}</p> : null}

        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Link to={`/${slug}/masuk`} className="btn-primary">
            Masuk ke akun
          </Link>
          <Link to={`/${slug}`} className="btn-ghost">
            Kembali ke beranda
          </Link>
          {order ? (
            <Link
              to={`/${slug}/status-pesanan?invoice=${encodeURIComponent(order.order.invoiceNo)}&email=${encodeURIComponent(order.email)}`}
              className="btn-ghost"
            >
              Cek status pesanan
            </Link>
          ) : null}
        </div>
        {order?.createdAccount ? (
          <p className="mt-4 text-[11px] text-ink-400">
            Tautan pembuatan kata sandi dikirim ke {order.email}. Belum masuk? Cek folder spam.
          </p>
        ) : null}
      </div>
    )
  }

  if (state === 'error') {
    return (
      <div className="card p-6 text-center">
        <XCircle className="mx-auto text-rose-500" size={40} />
        <h1 className="mt-4 text-xl font-extrabold text-ink-900">Pembayaran gagal dimuat</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-ink-500">
          Halaman pembayaran tidak bisa ditampilkan. Coba lagi, atau lanjutkan lewat halaman Midtrans.
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Button onClick={onRetry}>Coba lagi</Button>
          {order?.redirectUrl ? (
            <a href={order.redirectUrl} className="btn-ghost">
              Buka halaman Midtrans
            </a>
          ) : null}
        </div>
      </div>
    )
  }

  if (state === 'closed') {
    return (
      <div className="card p-6 text-center">
        <Ticket className="mx-auto text-ink-300" size={36} />
        <h1 className="mt-4 text-lg font-extrabold text-ink-900">Pembayaran belum selesai</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-ink-500">
          Pesanan Anda sudah tersimpan di {brand}. Anda bisa melanjutkan pembayaran kapan saja.
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Button onClick={onRetry}>Lanjutkan pembayaran</Button>
          <Button variant="ghost" onClick={onBack}>
            Ubah data
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <h1 className="text-xl font-extrabold text-ink-900">Pembayaran</h1>
      <p className="mt-1 text-sm text-ink-500">
        {order?.instructions
          ? `Ikuti instruksi di bawah untuk menyelesaikan pembayaran ke ${brand}.`
          : 'Pilih metode pembayaran di bawah ini.'}
      </p>
      {order?.instructions ? (
        <div className="mt-4">
          <PaymentInstructions
            instructions={order.instructions}
            brand={brand}
            brandColor={brandColor}
            invoiceNo={order.order.invoiceNo}
          />
        </div>
      ) : (
        <div className="card mt-4 overflow-hidden p-2">
          <div id="snap-container" className="min-h-[420px] w-full" />
        </div>
      )}
      <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-400">
        <ShieldCheck size={12} /> Transaksi diproses oleh Midtrans.
        {order?.redirectUrl ? (
          <>
            <span className="text-ink-300">·</span>
            <a href={order.redirectUrl} className="font-semibold text-brand-600 hover:underline">
              Halaman pembayaran tidak muncul? Buka di tab baru
            </a>
          </>
        ) : null}
      </p>
    </div>
  )
}
