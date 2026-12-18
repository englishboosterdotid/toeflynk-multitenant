import { useQuery } from '@tanstack/react-query'
import { BookOpen, Dumbbell, LayoutDashboard, LifeBuoy, RotateCcw, ShieldCheck, Trophy } from 'lucide-react'
import { NavLink, Link } from 'react-router-dom'
import { LanguageToggle } from '../components/LanguageToggle'
import { NotificationBell } from '../components/NotificationBell'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { initials } from '../lib/format'

export function StudentShell({
  slug,
  title,
  children,
}: {
  slug: string
  title: string
  children: React.ReactNode
}) {
  const { user, logout } = useAuth()
  const { t } = useI18n()
  const { data } = useQuery({
    queryKey: ['public-tenant', slug],
    queryFn: () => api.get<{ tenant: { name: string; logoUrl: string | null; brand: any } }>(`/api/public/tenants/${slug}`),
  })

  const primary = data?.tenant.brand?.primary ?? '#1d4ed8'

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3">
          <Link to={`/${slug}`} className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-lg text-sm font-extrabold text-white" style={{ background: primary }}>
              {(data?.tenant.name ?? 'T').slice(0, 1)}
            </span>
            <span className="truncate text-sm font-bold">{data?.tenant.name ?? 'Toeflynk'}</span>
          </Link>

          <nav className="flex items-center gap-1">
            <NavLink
              to={`/${slug}/app`}
              end
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-50'}`
              }
            >
              <LayoutDashboard size={15} /> {t('nav.dashboard')}
            </NavLink>
            <NavLink
              to={`/${slug}/app/riwayat`}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-50'}`
              }
            >
              <BookOpen size={15} /> {t('nav.history')}
            </NavLink>
            <NavLink
              to={`/${slug}/app/latihan`}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-50'}`
              }
            >
              <Dumbbell size={15} /> Latihan
            </NavLink>
            <NavLink
              to={`/${slug}/app/papan-peringkat`}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-50'}`
              }
            >
              <Trophy size={15} /> Peringkat
            </NavLink>
            <NavLink
              to={`/${slug}/app/bantuan`}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-50'}`
              }
            >
              <LifeBuoy size={15} /> Bantuan
            </NavLink>
            <NavLink
              to={`/${slug}/app/refund`}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-50'}`
              }
            >
              <RotateCcw size={15} /> {t('nav.refund')}
            </NavLink>
          </nav>

          <div className="flex items-center gap-2">
            <NotificationBell slug={slug} scope="student" />
            <LanguageToggle />
            <div className="hidden items-center gap-2 sm:flex">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink-100 text-xs font-bold text-ink-600">
                {initials(user?.name ?? 'S')}
              </span>
              <span className="max-w-28 truncate text-xs font-semibold text-ink-600">{user?.name}</span>
            </div>
            <Link to="/keamanan" title="Keamanan akun" className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-50 hover:text-ink-700">
              <ShieldCheck size={15} />
            </Link>
            <button onClick={logout} className="text-xs font-semibold text-ink-400 hover:text-ink-700">
              {t('common.logout')}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8">
        <h1 className="text-xl font-extrabold">{title}</h1>
        <div className="mt-6">{children}</div>
      </main>
    </div>
  )
}
