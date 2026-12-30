import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  KeyRound,
  Loader2,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Ticket,
  XCircle,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Alert, Badge, Button, EmptyState, Modal, Spinner, Stat, StatusBadge } from '../../components/ui'
import { PaymentInstructions, type PaymentInstructionData } from '../../components/PaymentInstructions'
import { StudentShell } from '../../layouts/StudentShell'
import { api, ApiError } from '../../lib/api'
import { getDeviceFingerprint } from '../../lib/device'
import { idr, dateOnly, dateTime } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { embedSnap, loadSnap, usePaymentConfig } from '../../lib/snap'

interface Catalog {
  packages: {
    id: string
    name: string
    examId: string
    examType: string
    examTitle: string
    priceIdr: number
    durationDays: number
    attemptLimit: number
    features: string[]
  }[]
  entitlements: {
    id: string
    examId: string
    examType: string
    attemptsTotal: number
    attemptsUsed: number
    expiresAt: string
    status: string
    examTitle?: string | null
    requiresToken?: boolean
    scheduleStart?: string | null
    scheduleEnd?: string | null
    examActive?: boolean
  }[]
}

interface AttemptRow {
  id: string
  examTitle: string
  examType: string
  status: string
  startedAt: string
  submittedAt: string | null
  totalScore: number | null
  band: number | null
  flagged: boolean
  integrityScore: number
}

interface OrderResult {
  order: { id: string; invoiceNo: string; amountIdr: number; status: string; provider: string }
  mode: 'redirect' | 'embed' | 'va' | 'qris' | 'ewallet'
  redirectUrl: string | null
  embedToken: string | null
  instructions: PaymentInstructionData | null
  method?: string
  reused?: boolean
}

interface OrderRow {
  id: string
  invoiceNo: string
  packageId: string
  packageName: string
  amountIdr: number
  status: string
  redirectUrl: string | null
  embedToken: string | null
  method: string
  instructions: PaymentInstructionData | null
  expiresAt: string
  createdAt: string
}

type PayState = 'paying' | 'paid' | 'pending' | 'error'

interface WaitingState {
  examId: string
  accessToken?: string
  reason: 'full' | 'not_open'
  active?: number
  capacity?: number
  until: number
}

const PAID_STATUSES = new Set(['paid', 'fulfilled'])

export default function StudentDashboard() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [payOrder, setPayOrder] = useState<OrderResult | null>(null)
  const [payState, setPayState] = useState<PayState>('paying')
  const [notice, setNotice] = useState('')
  const [method, setMethod] = useState('snap')
  const [promoInput, setPromoInput] = useState('')
  const [promoMap, setPromoMap] = useState<Record<string, { code: string; discountIdr: number; totalIdr: number }>>({})
  const [promoError, setPromoError] = useState('')
  const [voucherInput, setVoucherInput] = useState('')
  const [voucherResult, setVoucherResult] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [tokenFor, setTokenFor] = useState<Catalog['entitlements'][number] | null>(null)
  const [tokenInput, setTokenInput] = useState('')
  const [startNotice, setStartNotice] = useState('')
  const [waiting, setWaiting] = useState<WaitingState | null>(null)
  const [waitSeconds, setWaitSeconds] = useState(0)
  const waitingRef = useRef<WaitingState | null>(null)
  const embeddedToken = useRef<string | null>(null)

  const tenantInfo = useQuery({
    queryKey: ['public-tenant', slug],
    queryFn: () => api.get<{ tenant: { name: string; brand: any } }>(`/api/public/tenants/${slug}`),
  })
  const brandName = tenantInfo.data?.tenant.name ?? slug
  const brandColor = tenantInfo.data?.tenant.brand?.primary ?? '#1d4ed8'

  const paymentConfig = usePaymentConfig(slug)

  const catalog = useQuery({ queryKey: ['catalog', slug], queryFn: () => api.get<Catalog>(`/api/t/${slug}/student/catalog`) })
  const attempts = useQuery({
    queryKey: ['student-attempts', slug],
    queryFn: () => api.get<{ attempts: AttemptRow[] }>(`/api/t/${slug}/student/attempts`),
  })
  const orderList = useQuery({
    queryKey: ['student-orders', slug],
    queryFn: () => api.get<{ orders: OrderRow[] }>(`/api/t/${slug}/student/orders`),
    // Pesanan pending bisa berubah status kapan saja lewat webhook, jadi daftar
    // ini menyegarkan diri selama masih ada yang menunggu pembayaran.
    refetchInterval: (query) =>
      query.state.data?.orders.some((o) => o.status === 'pending') ? 20_000 : false,
  })

  const start = useMutation({
    mutationFn: (input: { examId: string; accessToken?: string }) =>
      api.post<{ attempt: { id: string } }>(`/api/t/${slug}/student/attempts`, {
        ...input,
        deviceFingerprint: getDeviceFingerprint(),
      }),
    onSuccess: (data) => {
      setTokenFor(null)
      setTokenInput('')
      setStartNotice('')
      setWaiting(null)
      queryClient.invalidateQueries({ queryKey: ['catalog', slug] })
      navigate(`/${slug}/app/ujian/${data.attempt.id}`)
    },
    onError: (err, variables) => {
      if (!(err instanceof ApiError) || !err.data) return
      const code = err.data.code
      if (code === 'waiting_room') {
        setWaiting({
          examId: variables.examId,
          accessToken: variables.accessToken,
          reason: 'full',
          active: Number(err.data.active) || 0,
          capacity: Number(err.data.capacity) || 0,
          until: Date.now() + (Number(err.data.retryAfterSec) || 10) * 1000,
        })
      } else if (code === 'not_open' && err.data.opensAt) {
        setWaiting({
          examId: variables.examId,
          accessToken: variables.accessToken,
          reason: 'not_open',
          until: new Date(err.data.opensAt).getTime(),
        })
      }
    },
  })

  const startRef = useRef(start)
  useEffect(() => {
    startRef.current = start
  })
  useEffect(() => {
    waitingRef.current = waiting
  }, [waiting])

  // Ruang tunggu: hitung mundur dan coba masuk lagi otomatis.
  useEffect(() => {
    if (!waiting) return
    const tick = () => {
      const current = waitingRef.current
      if (!current) return
      const left = Math.max(0, Math.ceil((current.until - Date.now()) / 1000))
      setWaitSeconds(left)
      if (left > 0 || startRef.current.isPending) return
      if (current.reason === 'full') {
        setWaiting({ ...current, until: Date.now() + 10_000 })
      } else {
        setWaiting(null)
      }
      startRef.current.mutate({
        examId: current.examId,
        accessToken: current.accessToken,
      })
    }
    tick()
    const timer = setInterval(tick, 500)
    return () => clearInterval(timer)
  }, [Boolean(waiting)])

  const beginExam = (ent: Catalog['entitlements'][number]) => {
    const now = Date.now()
    setStartNotice('')
    setWaiting(null)
    start.reset()
    if (ent.scheduleStart && now < new Date(ent.scheduleStart).getTime()) {
      setWaiting({ examId: ent.examId, reason: 'not_open', until: new Date(ent.scheduleStart).getTime() })
      return
    }
    if (ent.scheduleEnd && now > new Date(ent.scheduleEnd).getTime()) {
      setStartNotice(`Jadwal ujian sudah berakhir (${dateTime(ent.scheduleEnd)}).`)
      return
    }
    if (ent.requiresToken) {
      setTokenInput('')
      setTokenFor(ent)
      return
    }
    start.mutate({ examId: ent.examId })
  }

  const refreshAfterPaid = () => {
    queryClient.invalidateQueries({ queryKey: ['catalog', slug] })
    queryClient.invalidateQueries({ queryKey: ['student-attempts', slug] })
    queryClient.invalidateQueries({ queryKey: ['student-orders', slug] })
  }

  // Endpoint validasi checkout dipakai juga di sini: publik, tenant-scoped, dan
  // tidak membuat pesanan. Satu kode bisa berlaku berbeda untuk tiap paket.
  const checkPromo = useMutation({
    mutationFn: ({ code, packageIds }: { code: string; packageIds: string[] }) =>
      Promise.all(
        packageIds.map(async (packageId) => {
          const result = await api.get<{ code: string; discountIdr: number; totalIdr: number }>(
            `/api/t/${slug}/checkout/promo/${encodeURIComponent(code.trim().toUpperCase())}?packageId=${encodeURIComponent(packageId)}`,
          )
          return [packageId, result] as const
        }),
      ),
    onSuccess: (entries) => {
      setPromoMap(Object.fromEntries(entries))
      setPromoError('')
    },
    onError: (err) => {
      setPromoMap({})
      setPromoError(err instanceof Error ? err.message : 'Kode promo tidak berlaku')
    },
  })

  const redeemVoucher = useMutation({
    mutationFn: (code: string) =>
      api.post<{ packageName: string; entitlement: { attemptsTotal: number } }>(
        `/api/t/${slug}/student/vouchers/redeem`,
        { code },
      ),
    onSuccess: (result) => {
      setVoucherInput('')
      setVoucherResult({
        tone: 'success',
        text: `Kode ditukai — ${result.packageName} aktif dengan ${result.entitlement.attemptsTotal} percobaan.`,
      })
      queryClient.invalidateQueries({ queryKey: ['catalog', slug] })
      queryClient.invalidateQueries({ queryKey: ['student-attempts', slug] })
    },
    onError: (err) =>
      setVoucherResult({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Kode voucher gagal ditukai',
      }),
  })

  const buy = useMutation({
    mutationFn: (packageId: string) =>
      api.post<OrderResult>(`/api/t/${slug}/student/orders`, {
        packageId,
        method,
        promoCode: promoMap[packageId]?.code,
        affiliateCode:
          new URLSearchParams(window.location.search).get('ref')?.toUpperCase() ??
          localStorage.getItem(`toeflynk:ref:${slug}`) ??
          undefined,
      }),
    onSuccess: async (data) => {
      if (data.redirectUrl?.includes('/bayar/mock/')) {
        await api.post(`/api/t/${slug}/student/orders/${data.order.id}/mock-pay`)
        refreshAfterPaid()
        return
      }
      // Snap di-embed sebagai popup; metode Core API memakai halaman instruksi
      // bermerek tenant. `redirectUrl` tetap jalan keluar terakhir.
      if (data.embedToken || data.instructions) {
        embeddedToken.current = null
        setNotice(data.reused ? 'Melanjutkan pesanan yang sudah dibuat sebelumnya.' : '')
        setPayState('paying')
        setPayOrder(data)
        return
      }
      if (data.redirectUrl) window.location.href = data.redirectUrl
    },
  })

  /** Tanya Midtrans langsung — untuk pembeli yang webhook-nya belum sampai. */
  const reconcile = useMutation({
    mutationFn: (orderId: string) =>
      api.post<{ outcome: string; status: string; detail?: string }>(
        `/api/t/${slug}/student/orders/${orderId}/reconcile`,
      ),
    onSuccess: (data) => {
      if (PAID_STATUSES.has(data.status) || data.outcome === 'paid') {
        setNotice('')
        setPayState('paid')
        refreshAfterPaid()
        return
      }
      if (data.outcome === 'expired' || data.outcome === 'failed') {
        setNotice('Pesanan ini sudah tidak bisa dibayar. Silakan buat pesanan baru.')
        refreshAfterPaid()
        return
      }
      setNotice('Kami belum menerima pembayaran Anda. Kalau baru saja membayar, tunggu sebentar lalu cek lagi.')
    },
    onError: () => setNotice('Gagal memeriksa status. Coba lagi sebentar lagi.'),
  })

  // Polling selama masih ada yang perlu dibayar. Webhook tetap jalur utama;
  // polling hanya menjaga layar tetap jujur kalau notifikasi itu terlambat.
  const activeOrderId = payOrder?.order.id
  const polling = payState === 'paying' || payState === 'pending'
  const orderStatus = useQuery({
    queryKey: ['order-status', slug, activeOrderId],
    queryFn: () =>
      api.get<{ id: string; status: string }>(`/api/t/${slug}/student/orders/${activeOrderId}`),
    enabled: Boolean(activeOrderId) && polling,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
  })

  useEffect(() => {
    const status = orderStatus.data?.status
    if (!status || !PAID_STATUSES.has(status)) return
    if (payState === 'paid') return
    setPayState('paid')
    setNotice('')
    refreshAfterPaid()
  }, [orderStatus.data?.status, payState])

  // Pasang Snap setelah container modal benar-benar ada di DOM. Tanpa flag
  // `cancelled` karena StrictMode menjalankan effect dua kali di dev; kita
  // ingat token mana yang sudah di-embed agar tidak mengulang.
  useEffect(() => {
    const token = payOrder?.embedToken
    if (!token || payState !== 'paying') return
    const snapCfg = paymentConfig.data?.snap
    if (!snapCfg) return
    if (embeddedToken.current === token) return
    embeddedToken.current = token

    loadSnap(snapCfg.scriptUrl, snapCfg.clientKey)
      .then(() =>
        embedSnap(token, 'dashboard-snap-container', {
          onSuccess: () => {
            setPayState('paid')
            refreshAfterPaid()
          },
          onPending: () => {
            setPayState('pending')
            refreshAfterPaid()
          },
          onError: () => setPayState('error'),
        }),
      )
      .catch(() => setPayState('error'))
  }, [payOrder, payState, paymentConfig.data])

  const closePayment = () => {
    embeddedToken.current = null
    setPayOrder(null)
    setNotice('')
    // Pesanan yang tadi dibuka tetap pending — segarkan daftar supaya kartu
    // "Lanjutkan pembayaran" langsung muncul.
    queryClient.invalidateQueries({ queryKey: ['student-orders', slug] })
  }

  if (catalog.isLoading) return <Spinner label={t('common.loading')} />
  const data = catalog.data
  if (!data) return <Spinner />

  const activeEntitlements = data.entitlements.filter((e) => e.status === 'active' && new Date(e.expiresAt) > new Date())
  // Satu kartu per paket. Server sudah merapikan duplikat, tapi data lama bisa
  // masih punya beberapa pesanan pending untuk paket yang sama — menampilkan
  // semuanya hanya membingungkan. Sengaja tanpa useMemo: hitungannya murah dan
  // hook tidak boleh dipanggil setelah return awal `catalog.isLoading`.
  const liveOrders = (orderList.data?.orders ?? []).filter(
    (o) => o.status === 'pending' && new Date(o.expiresAt) > new Date(),
  )
  const newestByPackage = new Map<string, OrderRow>()
  for (const order of liveOrders) {
    // Daftar sudah terurut createdAt desc, jadi kemunculan pertama paling baru.
    if (!newestByPackage.has(order.packageId)) newestByPackage.set(order.packageId, order)
  }
  const pendingOrders = [...newestByPackage.values()]
  const attemptsLeft = activeEntitlements.reduce((sum, e) => sum + Math.max(0, e.attemptsTotal - e.attemptsUsed), 0)
  const inProgress = (attempts.data?.attempts ?? []).filter((a) => a.status === 'in_progress')
  const done = (attempts.data?.attempts ?? []).filter((a) => a.status !== 'in_progress')

  const packageForExam = (examId: string) => data.packages.find((p) => p.examId === examId)
  const examOptions = Array.from(
    new Map(
      data.packages.map((p) => [p.examId, { examId: p.examId, title: p.examTitle, examType: p.examType }]),
    ).values(),
  )

  return (
    <StudentShell slug={slug} title={t('nav.dashboard')}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label={t('student.remaining')} value={attemptsLeft} icon={<RefreshCw size={18} />} />
        <Stat label={t('student.myPackages')} value={activeEntitlements.length} icon={<ShoppingBag size={18} />} />
        <Stat label={t('student.history')} value={done.length} icon={<FileText size={18} />} />
      </div>

      {startNotice ? (
        <div className="mt-4">
          <Alert tone="warn">{startNotice}</Alert>
        </div>
      ) : null}
      {waiting ? (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <p className="flex items-center gap-2 text-sm font-bold text-amber-900">
            <Clock size={16} />
            {waiting.reason === 'full' ? 'Ruang ujian sedang penuh' : 'Ujian belum dibuka'}
          </p>
          <p className="mt-1 text-xs text-amber-800">
            {waiting.reason === 'full'
              ? `Peserta yang sedang mengerjakan: ${waiting.active ?? '-'} dari ${waiting.capacity ?? '-'}. Anda berada di ruang tunggu dan akan dicoba masuk otomatis.`
              : 'Halaman akan otomatis mencoba masuk saat jadwal ujian tiba.'}
          </p>
          <p className="mt-3 font-mono text-2xl font-bold text-amber-900">{waitSeconds} dtk</p>
          <Button
            variant="ghost"
            className="mt-2 px-3 py-1.5 text-xs"
            onClick={() => {
              setWaiting(null)
              start.reset()
            }}
          >
            Batalkan antrean
          </Button>
        </div>
      ) : null}
      {start.error && !waiting ? (
        <div className="mt-4">
          <Alert tone="error">{start.error instanceof ApiError ? start.error.message : 'Gagal memulai ujian'}</Alert>
        </div>
      ) : null}
      {buy.error ? (
        <div className="mt-4">
          <Alert tone="error">{buy.error instanceof ApiError ? buy.error.message : 'Gagal membuat pesanan'}</Alert>
        </div>
      ) : null}

      {pendingOrders.length ? (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">Menunggu pembayaran</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {pendingOrders.map((order) => (
              <div key={order.id} className="card flex items-center justify-between gap-4 border-amber-200 bg-amber-50/40 p-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{order.packageName}</p>
                  <p className="text-xs text-ink-500">
                    {idr(order.amountIdr)} · {order.invoiceNo}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] text-ink-400">
                    <Clock size={11} /> Berlaku sampai {dateTime(order.expiresAt)}
                  </p>
                </div>
                <Button
                  className="shrink-0"
                  onClick={() => {
                    if (!order.embedToken && !order.instructions) {
                      if (order.redirectUrl) window.location.href = order.redirectUrl
                      return
                    }
                    embeddedToken.current = null
                    setNotice('')
                    setPayState('paying')
                    setPayOrder({
                      order: {
                        id: order.id,
                        invoiceNo: order.invoiceNo,
                        amountIdr: order.amountIdr,
                        status: order.status,
                        provider: 'midtrans',
                      },
                      mode: order.instructions?.method === 'qris' ? 'qris' : order.instructions ? 'va' : 'embed',
                      method: order.method,
                      redirectUrl: order.redirectUrl,
                      embedToken: order.embedToken,
                      instructions: order.instructions,
                    })
                  }}
                >
                  Lanjutkan
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {inProgress.length ? (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">{t('student.continueExam')}</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {inProgress.map((attempt) => (
              <div key={attempt.id} className="card flex items-center justify-between gap-4 border-brand-200 p-5">
                <div>
                  <p className="text-sm font-bold">{attempt.examTitle}</p>
                  <p className="text-xs text-ink-500">Dimulai {dateTime(attempt.startedAt)}</p>
                </div>
                <Button onClick={() => navigate(`/${slug}/app/ujian/${attempt.id}`)}>
                  <PlayCircle size={16} /> {t('student.continueExam')}
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">{t('student.myPackages')}</h2>
        {activeEntitlements.length === 0 ? (
          <EmptyState
            title={t('student.noPackage')}
            description="Pilih paket di bawah untuk membuka akses simulasi."
            action={<a href="#paket" className="btn-primary">{t('student.buyNow')}</a>}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {activeEntitlements.map((ent) => {
              const pkg = packageForExam(ent.examId)
              const remaining = ent.attemptsTotal - ent.attemptsUsed
              return (
                <div key={ent.id} className="card p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{ent.examType.replace(/_/g, ' ')}</p>
                      <p className="mt-1 text-sm font-bold">{pkg?.name ?? pkg?.examTitle ?? 'Paket'}</p>
                    </div>
                    <Badge tone={remaining > 0 ? 'green' : 'slate'}>{remaining} {t('student.remaining')}</Badge>
                  </div>
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-500">
                    <Clock size={13} /> {t('student.validUntil')} {dateOnly(ent.expiresAt)}
                  </p>
                  {ent.requiresToken ? (
                    <p className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-amber-600">
                      <KeyRound size={12} /> Butuh token ujian
                    </p>
                  ) : null}
                  {ent.scheduleStart || ent.scheduleEnd ? (
                    <p className="mt-1 flex items-start gap-1.5 text-[11px] text-ink-400">
                      <CalendarClock size={12} className="mt-0.5 shrink-0" />
                      <span>
                        {ent.scheduleStart ? dateTime(ent.scheduleStart) : 'Kapan saja'}
                        {' – '}
                        {ent.scheduleEnd ? dateTime(ent.scheduleEnd) : 'tanpa batas'}
                      </span>
                    </p>
                  ) : null}
                  <Button
                    className="mt-4 w-full"
                    disabled={remaining <= 0 || start.isPending}
                    onClick={() => beginExam(ent)}
                  >
                    {start.isPending ? t('common.loading') : t('student.startExam')} <ArrowRight size={16} />
                  </Button>
                </div>
              )
            })}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-ink-200 bg-white px-4 py-3">
          <span className="flex items-center gap-2 text-xs font-semibold text-ink-600">
            <Ticket size={15} className="text-brand-600" /> Punya kode voucher akses?
          </span>
          <div className="flex items-center gap-2">
            <input
              className="input w-40 py-1.5 text-xs uppercase"
              value={voucherInput}
              maxLength={40}
              placeholder="AKSES-XXXXXX"
              onChange={(event) => {
                setVoucherInput(event.target.value.toUpperCase())
                setVoucherResult(null)
              }}
            />
            <Button
              type="button"
              variant="soft"
              className="py-1.5 text-xs"
              disabled={!voucherInput.trim() || redeemVoucher.isPending}
              onClick={() => redeemVoucher.mutate(voucherInput)}
            >
              {redeemVoucher.isPending ? 'Menukai…' : 'Tukai'}
            </Button>
          </div>
          {voucherResult ? (
            <p className={`w-full text-[11px] ${voucherResult.tone === 'success' ? 'text-emerald-700' : 'text-rose-600'}`}>
              {voucherResult.text}
            </p>
          ) : null}
        </div>
      </section>

      <section id="paket" className="mt-10">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">{t('student.buyNow')}</h2>
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-ink-200 bg-white px-4 py-3">
          <label htmlFor="pay-method" className="text-xs font-semibold text-ink-600">
            Metode pembayaran
          </label>
          <select
            id="pay-method"
            className="input w-auto py-1.5 text-xs"
            value={method}
            onChange={(event) => setMethod(event.target.value)}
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
          {method !== 'snap' ? (
            <span className="text-[11px] text-ink-400">Halaman instruksi akan menampilkan nama {brandName}.</span>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label htmlFor="promo-code" className="text-xs font-semibold text-ink-600">
              Kode promo
            </label>
            <input
              id="promo-code"
              className="input w-36 py-1.5 text-xs uppercase"
              value={promoInput}
              maxLength={24}
              placeholder="HEMAT15"
              onChange={(event) => {
                setPromoInput(event.target.value.toUpperCase())
                setPromoMap({})
                setPromoError('')
              }}
            />
            <Button
              type="button"
              variant="soft"
              className="py-1.5 text-xs"
              disabled={!data.packages.length || !promoInput.trim() || checkPromo.isPending}
              onClick={() => {
                checkPromo.mutate({ code: promoInput, packageIds: data.packages.map((pkg) => pkg.id) })
              }}
            >
              {checkPromo.isPending ? 'Mengecek…' : 'Pakai'}
            </Button>
          </div>
          {promoError ? <p className="w-full text-[11px] text-rose-600">{promoError}</p> : null}
          {Object.keys(promoMap).length ? (
            <p className="w-full text-[11px] text-emerald-700">
              Promo {Object.values(promoMap)[0].code} aktif — diskon otomatis muncul di paket yang memenuhi syarat.
            </p>
          ) : null}
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {data.packages.map((pkg) => (
            <div key={pkg.id} className="card flex flex-col p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{pkg.examTitle}</p>
              <p className="mt-1 text-sm font-bold">{pkg.name}</p>
              {promoMap[pkg.id] ? (
                <>
                  <p className="mt-3 text-xs text-ink-400 line-through">{idr(pkg.priceIdr)}</p>
                  <p className="text-2xl font-extrabold text-emerald-700">{idr(promoMap[pkg.id].totalIdr)}</p>
                  <p className="text-[11px] font-semibold text-emerald-700">
                    {promoMap[pkg.id].code} · hemat {idr(promoMap[pkg.id].discountIdr)}
                  </p>
                </>
              ) : (
                <p className="mt-3 text-2xl font-extrabold">{idr(pkg.priceIdr)}</p>
              )}
              <p className="text-xs text-ink-500">
                {pkg.durationDays} hari · {pkg.attemptLimit} percobaan
              </p>
              <ul className="mt-3 flex-1 space-y-1.5 text-xs text-ink-600">
                {pkg.features.map((f, i) => (
                  <li key={i}>• {f}</li>
                ))}
              </ul>
              <Button
                variant="soft"
                className="mt-4 w-full"
                disabled={buy.isPending}
                onClick={() => buy.mutate(pkg.id)}
              >
                {buy.isPending && buy.variables === pkg.id ? (
                  <>
                    <Loader2 size={16} className="animate-spin" /> Menyiapkan…
                  </>
                ) : (
                  <>
                    <CreditCard size={16} /> {t('student.buyNow')}
                  </>
                )}
              </Button>
            </div>
          ))}
          {data.packages.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3">
              <EmptyState title="Belum ada paket" description="Reseller belum menambahkan paket." />
            </div>
          ) : null}
        </div>
      </section>

      {done.length ? (
        <section className="mt-10">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-500">{t('student.history')}</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('reseller.exam')}</th>
                  <th>{t('common.date')}</th>
                  <th>{t('student.score')}</th>
                  <th>{t('common.status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {done.slice(0, 6).map((attempt) => (
                  <tr key={attempt.id}>
                    <td className="font-semibold">{attempt.examTitle}</td>
                    <td className="text-xs text-ink-500">{dateTime(attempt.submittedAt ?? attempt.startedAt)}</td>
                    <td className="font-bold">
                      {attempt.band != null ? `Band ${(attempt.band / 10).toFixed(1)}` : attempt.totalScore ?? '—'}
                    </td>
                    <td>
                      <StatusBadge status={attempt.status} label={t(`status.${attempt.status}`)} />
                    </td>
                    <td className="text-right">
                      <Link to={`/${slug}/app/hasil/${attempt.id}`} className="text-xs font-semibold text-brand-600 hover:underline">
                        {t('student.viewResult')}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {examOptions.length === 0 ? null : null}

      <Modal
        open={Boolean(tokenFor)}
        onClose={() => {
          setTokenFor(null)
          setTokenInput('')
          start.reset()
        }}
        title="Token ujian"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setTokenFor(null)
                setTokenInput('')
                start.reset()
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              disabled={!tokenInput.trim() || start.isPending}
              onClick={() => tokenFor && start.mutate({ examId: tokenFor.examId, accessToken: tokenInput })}
            >
              {start.isPending ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> Memeriksa…
                </>
              ) : (
                <>
                  <KeyRound size={15} /> Mulai ujian
                </>
              )}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {start.error ? (
            <Alert tone="error">{start.error instanceof ApiError ? start.error.message : 'Token ujian tidak valid'}</Alert>
          ) : null}
          <p className="text-sm text-ink-500">
            Ujian <b>{tokenFor?.examTitle ?? tokenFor?.examType.replace(/_/g, ' ')}</b> memerlukan token dari pengajar. Masukkan token untuk memulai.
          </p>
          <input
            className="input font-mono uppercase"
            value={tokenInput}
            maxLength={40}
            placeholder="TOKEN-UJIAN"
            autoFocus
            onChange={(event) => setTokenInput(event.target.value.toUpperCase())}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && tokenInput.trim() && tokenFor) {
                start.mutate({ examId: tokenFor.examId, accessToken: tokenInput })
              }
            }}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(payOrder)}
        onClose={closePayment}
        title={payState === 'paying' ? 'Pembayaran' : 'Status pesanan'}
        wide
        footer={
          payState === 'paid' || payState === 'pending' ? (
            <Button onClick={closePayment}>{t('common.close')}</Button>
          ) : payState === 'error' ? (
            <>
              {payOrder?.redirectUrl ? (
                <a href={payOrder.redirectUrl} className="btn-ghost">
                  Buka halaman Midtrans
                </a>
              ) : null}
              <Button
                onClick={() => {
                  embeddedToken.current = null
                  setNotice('')
                  setPayState('paying')
                }}
              >
                Coba lagi
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                disabled={reconcile.isPending}
                onClick={() => payOrder && reconcile.mutate(payOrder.order.id)}
              >
                {reconcile.isPending ? (
                  <>
                    <Loader2 size={15} className="animate-spin" /> Memeriksa…
                  </>
                ) : (
                  'Saya sudah bayar'
                )}
              </Button>
              <Button variant="ghost" onClick={closePayment}>
                {t('common.close')}
              </Button>
            </>
          )
        }
      >
        {payState === 'paid' || payState === 'pending' ? (
          <div className="py-4 text-center">
            {payState === 'paid' ? (
              <CheckCircle2 className="mx-auto text-emerald-600" size={40} />
            ) : (
              <Clock className="mx-auto text-amber-500" size={40} />
            )}
            <p className="mt-4 text-base font-bold text-ink-900">
              {payState === 'paid' ? 'Pembayaran diterima' : 'Menunggu pembayaran'}
            </p>
            <p className="mx-auto mt-2 max-w-sm text-sm text-ink-500">
              {payState === 'paid'
                ? 'Paket Anda sudah aktif. Kuota percobaan bertambah dan siap dipakai.'
                : 'Kalau Anda sudah membayar, tunggu beberapa saat — status akan diperbarui otomatis.'}
            </p>
            {payOrder ? (
              <p className="mt-3 text-[11px] text-ink-400">No. pesanan {payOrder.order.invoiceNo}</p>
            ) : null}
          </div>
        ) : payState === 'error' ? (
          <div className="py-4 text-center">
            <XCircle className="mx-auto text-rose-500" size={40} />
            <p className="mt-4 text-base font-bold text-ink-900">Pembayaran gagal dimuat</p>
            <p className="mx-auto mt-2 max-w-sm text-sm text-ink-500">
              Halaman pembayaran tidak bisa ditampilkan di sini. Coba lagi, atau lanjutkan lewat halaman Midtrans.
            </p>
          </div>
        ) : payOrder?.instructions ? (
          <>
            <PaymentInstructions
              instructions={payOrder.instructions}
              brand={brandName}
              brandColor={brandColor}
              invoiceNo={payOrder.order.invoiceNo}
            />
            {notice ? (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">{notice}</p>
            ) : null}
            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-ink-400">
              <ShieldCheck size={12} /> Transaksi diproses oleh Midtrans dengan instruksi bermerek {brandName}.
            </p>
          </>
        ) : (
          <>
            <div id="dashboard-snap-container" className="min-h-[420px] w-full" />
            {notice ? (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">{notice}</p>
            ) : null}
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-400">
              <ShieldCheck size={12} /> Transaksi diproses oleh Midtrans.
              {payOrder?.redirectUrl ? (
                <>
                  <span className="text-ink-300">·</span>
                  <a href={payOrder.redirectUrl} className="font-semibold text-brand-600 hover:underline">
                    Metode tidak muncul? Buka di tab baru
                  </a>
                </>
              ) : null}
            </p>
          </>
        )}
      </Modal>
    </StudentShell>
  )
}
