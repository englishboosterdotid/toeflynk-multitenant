import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { SiteRenderer } from '../../builder/blocks'
import { LanguageToggle } from '../../components/LanguageToggle'
import { Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import type { SiteDocument } from '@shared/types'

interface PublicTenant {
  tenant: {
    id: string
    slug: string
    name: string
    logoUrl: string | null
    description: string | null
    brand: any
    contact: any
    locale: 'id' | 'en'
  }
  packages: {
    id: string
    name: string
    examType: string
    priceIdr: number
    durationDays: number
    attemptLimit: number
    features: string[]
  }[]
}

export default function TenantSite() {
  const { slug = '' } = useParams()
  const [params] = useSearchParams()
  const { user, memberships } = useAuth()
  const preview = params.get('preview') === '1'

  // Tautan afiliasi berbentuk /:slug?ref=KODE. Simpan di storage tenant supaya
  // tetap melekat sampai pembeli menyelesaikan checkout.
  useEffect(() => {
    const code = params.get('ref')?.trim().toUpperCase()
    if (!code || preview) return
    localStorage.setItem(`toeflynk:ref:${slug}`, code)
    void api.post(`/api/t/${slug}/checkout/affiliate/click`, { code }).catch(() => {})
  }, [slug, params, preview])

  const { data, isLoading } = useQuery({
    queryKey: ['public-tenant', slug],
    queryFn: () => api.get<PublicTenant>(`/api/public/tenants/${slug}`),
  })

  const { data: siteData } = useQuery({
    queryKey: ['public-site', slug, preview],
    queryFn: () => api.get<{ site: SiteDocument | null; preview: boolean }>(`/api/public/site/${slug}${preview ? '?preview=1' : ''}`),
  })

  if (isLoading) return <Spinner label="Memuat halaman…" />
  if (!data) return <div className="p-10 text-center text-sm text-ink-500">Tenant tidak ditemukan.</div>

  const membership = memberships.find((m) => m.slug === slug)
  const primary = data.tenant.brand?.primary ?? '#1d4ed8'

  return (
    <div className="min-h-screen bg-white">
      {preview ? (
        <div className="bg-amber-400 px-4 py-2 text-center text-xs font-bold text-amber-950">
          Mode pratinjau — halaman ini belum dipublikasikan
        </div>
      ) : null}

      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3">
          <Link to={`/${slug}`} className="flex min-w-0 items-center gap-2.5">
            {data.tenant.logoUrl ? (
              <img src={data.tenant.logoUrl} alt="" className="h-9 w-9 rounded-lg object-cover" />
            ) : (
              <span className="grid h-9 w-9 place-items-center rounded-lg text-sm font-extrabold text-white" style={{ background: primary }}>
                {data.tenant.name.slice(0, 1)}
              </span>
            )}
            <span className="truncate text-sm font-extrabold">{data.tenant.name}</span>
          </Link>
          <div className="flex items-center gap-2">
            <a href={`/${slug}/blog`} className="btn-ghost hidden text-xs sm:inline-flex">Blog</a>
            <LanguageToggle />
            {membership ? (
              <Link
                to={membership.role === 'student' ? `/${slug}/app` : `/${slug}/admin`}
                className="btn-primary text-xs"
              >
                {membership.role === 'student' ? 'Area Siswa' : 'Panel'}
              </Link>
            ) : (
              <>
                <Link to={`/${slug}/masuk`} className="btn-ghost text-xs">Masuk</Link>
                <Link to={`/${slug}/daftar`} className="btn-primary text-xs">Daftar</Link>
              </>
            )}
          </div>
        </div>
      </header>

      {siteData?.site ? (
        <SiteRenderer
          doc={siteData.site}
          ctx={{
            slug,
            tenantName: data.tenant.name,
            packages: data.packages,
            locale: data.tenant.locale,
          }}
        />
      ) : (
        <div className="mx-auto max-w-3xl px-5 py-24 text-center">
          <h1 className="text-3xl font-extrabold">{data.tenant.name}</h1>
          <p className="mt-3 text-sm text-ink-500">
            Halaman ini belum dipublikasikan. Masuk ke panel reseller untuk menyusun website.
          </p>
          <Link to={`/${slug}/masuk`} className="btn-primary mt-6">Masuk</Link>
        </div>
      )}

      <div className="border-t border-ink-100 bg-ink-50 py-6 text-center text-xs text-ink-400">
        © {new Date().getFullYear()} {data.tenant.name}
      </div>
    </div>
  )
}
