import { LogOut, Menu, ShieldCheck, X } from 'lucide-react'
import { useState } from 'react'
import { NavLink, Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'
import { LanguageToggle } from '../components/LanguageToggle'
import { NotificationBell } from '../components/NotificationBell'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { initials } from '../lib/format'

export interface NavItem {
  to: string
  label: string
  icon: React.ReactNode
  end?: boolean
}

export function AppShell({
  nav,
  title,
  subtitle,
  brand,
  brandHref,
  children,
  accent = 'brand',
  slug,
  notificationScope,
}: {
  nav: NavItem[]
  title: string
  subtitle?: string
  brand: string
  brandHref: string
  children: React.ReactNode
  accent?: 'brand' | 'slate'
  slug?: string
  notificationScope?: 'admin' | 'student'
}) {
  const { user, logout } = useAuth()
  const { t } = useI18n()
  const [open, setOpen] = useState(false)

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-sm font-extrabold text-white">
          {brand.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-white">{brand}</p>
          <p className="text-[11px] text-white/50">{t('nav.adminArea')}</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              twMerge(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                isActive ? 'bg-white/10 text-white' : 'text-white/60 hover:bg-white/5 hover:text-white',
              )
            }
          >
            <span className="text-white/70">{item.icon}</span>
            {item.label}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        <Link
          to={brandHref}
          className="mb-2 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-white/60 hover:bg-white/5 hover:text-white"
        >
          ← {t('nav.backToSite')}
        </Link>
        <div className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-xs font-bold text-white">
            {initials(user?.name ?? 'U')}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white">{user?.name}</p>
            <p className="truncate text-[11px] text-white/50">{user?.email}</p>
          </div>
          <Link to="/keamanan" title="Keamanan akun" className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white">
            <ShieldCheck size={15} />
          </Link>
          <button onClick={logout} title={t('common.logout')} className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white">
            <LogOut size={15} />
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-ink-50 lg:flex">
      <aside className="hidden w-64 shrink-0 bg-ink-900 lg:block">
        <div className="sticky top-0 h-screen">{sidebar}</div>
      </aside>

      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink-900/60" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-72 bg-ink-900">{sidebar}</aside>
        </div>
      ) : null}

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-ink-200 bg-white/90 px-4 py-3 backdrop-blur lg:px-8">
          <button className="rounded-lg p-2 text-ink-500 hover:bg-ink-100 lg:hidden" onClick={() => setOpen(true)}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-bold text-ink-900">{title}</h1>
            {subtitle ? <p className="truncate text-xs text-ink-500">{subtitle}</p> : null}
          </div>
          {slug && notificationScope ? <NotificationBell slug={slug} scope={notificationScope} /> : null}
          <LanguageToggle />
        </header>

        <main className="px-4 py-6 lg:px-8">{children}</main>
      </div>
    </div>
  )
}
