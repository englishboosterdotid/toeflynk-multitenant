import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CheckCircle2, Clock3, Mail, RefreshCw, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { PaymentInstructions, type PaymentInstructionData } from '../../components/PaymentInstructions'
import { Alert, Button, Field, Input, Spinner, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { dateTime, idr } from '../../lib/format'

interface StatusResult {
  tenant: { slug: string; name: string; logoUrl: string | null; brand: any }
  order: {
    id: string
    invoiceNo: string
    status: string
    isPaid: boolean
    packageName: string
    examType: string
    amountIdr: number
    discountIdr: number
    createdAt: string
    paidAt: string | null
    expiresAt: string
    instructions: PaymentInstructionData | null
  }
  accessUrl: string
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Menunggu pembayaran',
  paid: 'Lunas',
  fulfilled: 'Akses aktif',
  expired: 'Kedaluwarsa',
  failed: 'Gagal',
  refunded: 'Dikembalikan',
}

export default function OrderStatusPage() {
  const { slug = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const [invoice, setInvoice] = useState(params.get('invoice') ?? '')
  const [email, setEmail] = useState(params.get('email') ?? '')

  const invoiceNo = params.get('invoice') ?? ''
  const buyerEmail = params.get('email') ?? ''
  const queryKey = ['order-status', slug, invoiceNo, buyerEmail]
  const endpoint = `/api/t/${slug}/checkout/status?invoice=${encodeURIComponent(invoiceNo)}&email=${encodeURIComponent(buyerEmail)}`

  const status = useQuery({
    queryKey,
    queryFn: () => api.get<StatusResult>(endpoint),
    enabled: Boolean(invoiceNo && buyerEmail),
    retry: false,
  })

  const refresh = useMutation({
    mutationFn: () => api.get<StatusResult>(`${endpoint}&refresh=1`),
    onSuccess: (data) => queryClient.setQueryData(queryKey, data),
  })

  const resend = useMutation({
    mutationFn: () =>
      api.post<{ ok: boolean; message: string }>(`/api/t/${slug}/checkout/resend-access`, {
        invoiceNo,
        email: buyerEmail,
      }),
  })

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    setParams({ invoice: invoice.trim().toUpperCase(), email: email.trim().toLowerCase() })
  }

  const result = status.data
  const brand = result?.tenant.brand?.primary ?? '#1d4ed8'

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-ink-200/70 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-5 py-4">
          <Link to={`/${slug}`} className="flex items-center gap-2 text-sm font-semibold text-ink-600 hover:text-ink-900">
            <ArrowLeft size={16} /> {result?.tenant.name ?? 'Kembali'}
          </Link>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Status pesanan</span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-8">
        <div className="text-center">
          <h1 className="text-2xl font-extrabold text-ink-900">Cek status pesanan</h1>
          <p className="mx-auto mt-2 max-w-lg text-sm text-ink-500">
            Masukkan nomor pesanan dan email yang dipakai saat checkout. Tidak perlu masuk ke akun.
          </p>
        </div>

        <form className="card mx-auto mt-6 max-w-xl space-y-4 p-5" onSubmit={submit}>
          <Field label="Nomor pesanan" hint="Misal: INV-20261203-ABC123">
            <Input
              required
              value={invoice}
              onChange={(event) => setInvoice(event.target.value)}
              placeholder="INV-YYYYMMDD-XXXXXX"
              autoCapitalize="characters"
            />
          </Field>
          <Field label="Email pembeli">
            <Input
              required
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nama@email.com"
              autoComplete="email"
            />
          </Field>
          <Button type="submit" className="w-full" disabled={status.isFetching}>
            <Search size={16} /> Cek status
          </Button>
        </form>

        {status.isFetching ? <div className="mt-6"><Spinner label="Mencari pesanan…" /></div> : null}

        {status.error ? (
          <div className="mx-auto mt-6 max-w-xl">
            <Alert tone="error">{(status.error as Error).message}</Alert>
          </div>
        ) : null}

        {result ? (
          <section className="mt-7 space-y-5">
            <div className="card overflow-hidden">
              <div className="h-1.5" style={{ backgroundColor: brand }} />
              <div className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">{result.tenant.name}</p>
                    <h2 className="mt-1 text-lg font-extrabold text-ink-900">{result.order.packageName}</h2>
                    <p className="mt-1 text-xs text-ink-500">{result.order.invoiceNo}</p>
                  </div>
                  <StatusBadge status={result.order.status} label={STATUS_LABEL[result.order.status]} />
                </div>

                <dl className="mt-5 grid gap-3 border-t border-ink-100 pt-4 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-ink-400">Total dibayar</dt>
                    <dd className="mt-0.5 font-bold text-ink-900">{idr(result.order.amountIdr)}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-400">Dipesan</dt>
                    <dd className="mt-0.5 font-semibold text-ink-800">{dateTime(result.order.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-400">
                      {result.order.paidAt ? 'Dibayar' : 'Batas pembayaran'}
                    </dt>
                    <dd className="mt-0.5 font-semibold text-ink-800">
                      {dateTime(result.order.paidAt ?? result.order.expiresAt)}
                    </dd>
                  </div>
                </dl>

                {result.order.isPaid ? (
                  <div className="mt-5">
                    <Alert tone="success">
                      <span className="flex items-center gap-2 font-semibold">
                        <CheckCircle2 size={15} /> Pembayaran diterima dan akses simulasi sudah aktif.
                      </span>
                    </Alert>
                    <Link to={result.accessUrl} className="btn-primary mt-4 w-full">
                      Masuk ke akun
                    </Link>
                  </div>
                ) : result.order.status === 'pending' ? (
                  <div className="mt-5">
                    <Alert tone="warn">
                      <span className="flex items-center gap-2 font-semibold">
                        <Clock3 size={15} /> Menunggu pembayaran. Instruksi di bawah bisa dipakai lagi.
                      </span>
                    </Alert>
                    {result.order.instructions ? (
                      <div className="mt-4">
                        <PaymentInstructions
                          instructions={result.order.instructions}
                          brand={result.tenant.name}
                          brandColor={brand}
                          invoiceNo={result.order.invoiceNo}
                        />
                      </div>
                    ) : null}
                    <Button
                      variant="ghost"
                      className="mt-4 w-full"
                      disabled={refresh.isPending}
                      onClick={() => refresh.mutate()}
                    >
                      <RefreshCw size={15} className={refresh.isPending ? 'animate-spin' : ''} />
                      {refresh.isPending ? 'Mengecek…' : 'Perbarui status dari Midtrans'}
                    </Button>
                    {refresh.error ? (
                      <p className="mt-2 text-center text-[11px] text-rose-600">
                        {(refresh.error as Error).message}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div className="mt-5">
                    <Alert tone="warn">
                      Pesanan ini {STATUS_LABEL[result.order.status] ?? result.order.status}. Hubungi dukungan tenant jika Anda merasa ini keliru.
                    </Alert>
                  </div>
                )}

                <div className="mt-5 border-t border-ink-100 pt-4">
                  <Button
                    variant="ghost"
                    className="w-full"
                    disabled={resend.isPending}
                    onClick={() => resend.mutate()}
                  >
                    <Mail size={15} />
                    {resend.isPending ? 'Mengirim…' : 'Kirim ulang tautan akses'}
                  </Button>
                  {resend.isSuccess ? (
                    <p className="mt-2 text-center text-[11px] text-emerald-600">
                      {resend.data.message}
                    </p>
                  ) : null}
                  {resend.error ? (
                    <p className="mt-2 text-center text-[11px] text-rose-600">
                      {(resend.error as Error).message}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  )
}
