import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Check, ExternalLink, Image as ImageIcon, Loader2, QrCode, Search, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  Pager,
  Select,
  Spinner,
  StatusBadge,
  Tabs,
  Textarea,
} from '../../components/ui'
import { api, uploadFile } from '../../lib/api'
import { dateOnly } from '../../lib/format'
import { useI18n, useTr } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

interface CertificateRow {
  id: string
  serial: string
  verifyCode: string
  holderName: string
  examType: string
  scoreLabel: string
  status: string
  issuedAt: string
  revokedReason: string | null
}

interface CertificateTemplate {
  title: string
  subtitle: string
  awardLabel: string
  body: string
  footer: string
  validityLabel: string
  numberPrefix: string
  underTheAuspiecesOf: string | null
  logoUrl: string | null
  backgroundUrl: string | null
  fontFamily: 'sans' | 'serif'
  showQr: boolean
  showSerial: boolean
}

interface TemplateData {
  template: CertificateTemplate
  tier: string
  canCustomize: boolean
}

export default function ResellerCertificates() {
  const { slug = '' } = useParams()
  const { t } = useI18n()
  const tr = useTr()
  const queryClient = useQueryClient()

  const [tab, setTab] = useState<'list' | 'template'>('list')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(query)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [query])
  const [revoking, setRevoking] = useState<CertificateRow | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [uploading, setUploading] = useState<'logo' | 'background' | null>(null)
  const [form, setForm] = useState<CertificateTemplate | null>(null)
  const logoInput = useRef<HTMLInputElement>(null)
  const backgroundInput = useRef<HTMLInputElement>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['reseller-certificates', slug, page, search],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '50' })
      if (search) params.set('q', search)
      return api.get<{ certificates: CertificateRow[]; total: number; page: number; limit: number }>(
        `/api/t/${slug}/admin/certificates?${params}`,
      )
    },
  })

  const templateQuery = useQuery({
    queryKey: ['reseller-certificate-template', slug],
    queryFn: () => api.get<TemplateData>(`/api/t/${slug}/admin/certificate-template`),
    enabled: tab === 'template',
  })

  useEffect(() => {
    if (templateQuery.data?.template) setForm(templateQuery.data.template)
  }, [templateQuery.data])

  const revoke = useMutation({
    mutationFn: () => api.post(`/api/t/${slug}/admin/certificates/${revoking?.id}/revoke`, { reason }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['reseller-certificates', slug] })
      setRevoking(null)
      setReason('')
      setError('')
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal mencabut sertifikat'),
  })

  const save = useMutation({
    mutationFn: () => api.patch(`/api/t/${slug}/admin/certificate-template`, form),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['reseller-certificate-template', slug] })
      setSaved(true)
      setError('')
      window.setTimeout(() => setSaved(false), 2500)
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Gagal menyimpan template'),
  })

  const upload = async (file: File, field: 'logo' | 'background') => {
    setUploading(field)
    try {
      const result = await uploadFile(`/api/t/${slug}/admin/uploads`, file)
      setForm((previous) => (previous ? { ...previous, [`${field}Url`]: result.url } : previous))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah gambar')
    } finally {
      setUploading(null)
    }
  }

  if (isLoading) return <Spinner label={t('common.loading')} />

  const rows = (data?.certificates ?? []).filter((row) => {
    if (!query.trim()) return true
    const needle = query.toLowerCase()
    return row.holderName.toLowerCase().includes(needle) || row.serial.toLowerCase().includes(needle)
  })

  const set = (key: keyof CertificateTemplate) => (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => {
    const value = event.target.value
    setForm((previous) =>
      previous
        ? {
            ...previous,
            [key]: key === 'showQr' || key === 'showSerial' ? value === 'true' : value,
          }
        : previous,
    )
  }

  return (
    <ResellerLayout slug={slug} title={`${t('reseller.certificates')} · ${slug}`} subtitle="Terbitkan, verifikasi, dan sesuaikan sertifikat">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          tabs={[
            { id: 'list' as const, label: 'Sertifikat', count: rows.length },
            { id: 'template' as const, label: 'Template' },
          ]}
          value={tab}
          onChange={setTab}
        />
        {tab === 'list' ? (
          <div className="relative w-full max-w-xs">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr('Cari nama atau nomor seri…', 'Search name or serial number…')}
              className="pl-9"
            />
          </div>
        ) : null}
      </div>

      {tab === 'template' ? (
        templateQuery.isLoading || !form ? (
          <Spinner label={t('common.loading')} />
        ) : (
          <div className="card max-w-3xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-ink-900">Tampilan sertifikat</h2>
                <p className="mt-0.5 text-xs text-ink-500">Dipakai pada halaman sertifikat peserta dan halaman verifikasi publik.</p>
              </div>
              <Badge tone={templateQuery.data?.canCustomize ? 'green' : 'slate'}>
                Paket {templateQuery.data?.tier ?? 'free'}
              </Badge>
            </div>

            {!templateQuery.data?.canCustomize ? (
              <div className="mt-4">
                <Alert tone="warn">Kustom template tersedia mulai paket Starter. Buka menu Langganan untuk mengaktifkan.</Alert>
              </div>
            ) : null}

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="Judul utama">
                <Input value={form.title} onChange={set('title')} disabled={!templateQuery.data?.canCustomize} />
              </Field>
              <Field label="Subtitle lembaga">
                <Input value={form.subtitle} onChange={set('subtitle')} disabled={!templateQuery.data?.canCustomize} />
              </Field>
              <Field label="Label penerima">
                <Input value={form.awardLabel} onChange={set('awardLabel')} disabled={!templateQuery.data?.canCustomize} />
              </Field>
              <Field label="Prefiks nomor">
                <Input value={form.numberPrefix} onChange={set('numberPrefix')} disabled={!templateQuery.data?.canCustomize} />
              </Field>
              <Field label="Under the Auspices of" hint="Kosongkan untuk menyembunyikan label ini.">
                <Input
                  value={form.underTheAuspiecesOf ?? ''}
                  onChange={set('underTheAuspiecesOf')}
                  disabled={!templateQuery.data?.canCustomize}
                  placeholder="English Booster"
                />
              </Field>
              <Field label="Kalimat pembuka" className="sm:col-span-2">
                <Input value={form.body} onChange={set('body')} disabled={!templateQuery.data?.canCustomize} />
              </Field>
              <Field label="Catatan verifikasi" className="sm:col-span-2">
                <Textarea value={form.footer} onChange={set('footer')} disabled={!templateQuery.data?.canCustomize} />
              </Field>
              <Field label="Label keberlakuan" className="sm:col-span-2">
                <Input value={form.validityLabel} onChange={set('validityLabel')} disabled={!templateQuery.data?.canCustomize} />
              </Field>
              <Field label="Font">
                <Select value={form.fontFamily} onChange={set('fontFamily')} disabled={!templateQuery.data?.canCustomize}>
                  <option value="sans">Sans-serif</option>
                  <option value="serif">Serif</option>
                </Select>
              </Field>
              <Field label="Tampilkan QR">
                <Select value={String(form.showQr)} onChange={set('showQr')} disabled={!templateQuery.data?.canCustomize}>
                  <option value="true">Ya</option>
                  <option value="false">Tidak</option>
                </Select>
              </Field>
              <Field label="Tampilkan nomor seri">
                <Select value={String(form.showSerial)} onChange={set('showSerial')} disabled={!templateQuery.data?.canCustomize}>
                  <option value="true">Ya</option>
                  <option value="false">Tidak</option>
                </Select>
              </Field>
              <Field label="Logo sertifikat" hint="Kosongkan untuk memakai logo lembaga.">
                <div className="flex items-center gap-2">
                  <Input value={form.logoUrl ?? ''} onChange={set('logoUrl')} disabled={!templateQuery.data?.canCustomize} />
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={() => logoInput.current?.click()}
                    disabled={!templateQuery.data?.canCustomize || uploading !== null}
                  >
                    {uploading === 'logo' ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                  </Button>
                </div>
              </Field>
              <Field label="Gambar latar" hint="Opsional, akan ditampilkan sangat tipis.">
                <div className="flex items-center gap-2">
                  <Input value={form.backgroundUrl ?? ''} onChange={set('backgroundUrl')} disabled={!templateQuery.data?.canCustomize} />
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={() => backgroundInput.current?.click()}
                    disabled={!templateQuery.data?.canCustomize || uploading !== null}
                  >
                    {uploading === 'background' ? <Loader2 size={15} className="animate-spin" /> : <ImageIcon size={15} />}
                  </Button>
                </div>
              </Field>
            </div>

            <input
              ref={logoInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void upload(file, 'logo')
                event.target.value = ''
              }}
            />
            <input
              ref={backgroundInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void upload(file, 'background')
                event.target.value = ''
              }}
            />

            {error ? (
              <div className="mt-4">
                <Alert tone="error">{error}</Alert>
              </div>
            ) : null}

            <div className="mt-5 flex items-center gap-3">
              <Button
                onClick={() => save.mutate()}
                disabled={save.isPending || !templateQuery.data?.canCustomize}
              >
                {save.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                {t('common.save')}
              </Button>
              {saved ? <span className="text-xs font-semibold text-emerald-600">{t('common.success')}</span> : null}
            </div>
          </div>
        )
      ) : rows.length === 0 ? (
        <EmptyState
          title="Belum ada sertifikat"
          description="Sertifikat otomatis terbit setelah peserta menyelesaikan ujian dan hasilnya dinilai."
        />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Nomor seri</th>
                <th>{t('common.name')}</th>
                <th>{t('reseller.exam')}</th>
                <th>{t('student.score')}</th>
                <th>{t('common.date')}</th>
                <th>{t('common.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold">{row.serial}</span>
                      {row.status === 'valid' ? <Badge tone="green">QR</Badge> : null}
                    </div>
                  </td>
                  <td className="font-semibold">{row.holderName}</td>
                  <td className="text-xs text-ink-500">{row.examType}</td>
                  <td className="font-bold">{row.scoreLabel}</td>
                  <td className="whitespace-nowrap text-xs text-ink-500">{dateOnly(row.issuedAt)}</td>
                  <td>
                    <StatusBadge status={row.status} label={t(`status.${row.status}`)} />
                    {row.revokedReason ? <p className="mt-1 max-w-40 truncate text-[11px] text-rose-500">{row.revokedReason}</p> : null}
                  </td>
                  <td className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <a
                        href={`/v/${row.verifyCode}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                      >
                        <QrCode size={13} /> Verifikasi
                      </a>
                      <a
                        href={`/api/public/verify/${row.verifyCode}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-ink-800"
                      >
                        <ExternalLink size={13} />
                      </a>
                      {row.status === 'valid' ? (
                        <button
                          onClick={() => {
                            setRevoking(row)
                            setError('')
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline"
                        >
                          <Ban size={13} /> {t('reseller.revoke')}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager page={page} total={data?.total ?? 0} limit={50} onPage={setPage} label="sertifikat" labelEn="certificates" />
        </div>
      )}

      <Modal
        open={Boolean(revoking)}
        onClose={() => setRevoking(null)}
        title={t('reseller.revoke')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevoking(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => revoke.mutate()} disabled={reason.trim().length < 3 || revoke.isPending}>
              {t('reseller.revoke')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-600">
            Sertifikat <span className="font-mono font-bold">{revoking?.serial}</span> atas nama{' '}
            <span className="font-semibold">{revoking?.holderName}</span> akan ditandai tidak valid.
          </p>
          <Field label={t('reseller.revokeReason')}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Contoh: kesalahan data peserta" />
          </Field>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </div>
      </Modal>
    </ResellerLayout>
  )
}
