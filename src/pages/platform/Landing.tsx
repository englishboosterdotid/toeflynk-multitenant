import { ArrowRight, BadgeCheck, Globe2, Layers, ShieldCheck, Sparkles, Ticket, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { LanguageToggle } from '../../components/LanguageToggle'
import { useI18n } from '../../lib/i18n'

const demoAccounts = [
  { role: 'Superadmin', email: 'super@toeflynk.id' },
  { role: 'Reseller', email: 'owner@lpkcerdas.id' },
  { role: 'Siswa', email: 'siswa1@lpkcerdas.id' },
]

export default function Landing() {
  const { t } = useI18n()

  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3.5">
          <Link to="/" className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-sm font-extrabold text-white">T</span>
            <span className="text-base font-extrabold tracking-tight">Toeflynk</span>
          </Link>
          <nav className="hidden items-center gap-6 text-sm font-medium text-ink-600 md:flex">
            <a href="#fitur" className="hover:text-ink-900">{t('platform.featuresTitle')}</a>
            <a href="#demo" className="hover:text-ink-900">{t('platform.demoTitle')}</a>
            <a href="/blog" className="hover:text-ink-900">Blog</a>
            <Link to="/lpkcerdas" className="hover:text-ink-900">Demo site</Link>
          </nav>
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <Link to="/login" className="btn-ghost hidden sm:inline-flex">{t('common.login')}</Link>
            <Link to="/register" className="btn-primary">{t('common.register')}</Link>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden bg-ink-900 text-white">
        <div className="pointer-events-none absolute -left-32 top-0 h-96 w-96 rounded-full bg-brand-500/30 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-amber-400/20 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 lg:grid-cols-2 lg:py-28">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white/80">
              <Sparkles size={14} /> {t('platform.badge')}
            </span>
            <h1 className="mt-6 text-4xl font-extrabold leading-[1.08] sm:text-5xl">{t('platform.heroTitle')}</h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-white/70">{t('platform.heroSubtitle')}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register" className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-ink-900 hover:bg-ink-100">
                {t('platform.ctaPrimary')} <ArrowRight size={16} />
              </Link>
              <Link to="/lpkcerdas" className="inline-flex items-center gap-2 rounded-xl border border-white/25 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10">
                {t('platform.ctaSecondary')}
              </Link>
            </div>
            <div className="mt-10 grid max-w-md grid-cols-3 gap-4 text-center">
              {[
                ['3', 'Exam types'],
                ['/username', 'Mini-site'],
                ['QR', 'Certificate'],
              ].map(([value, label]) => (
                <div key={label} className="rounded-xl border border-white/10 bg-white/5 px-3 py-3">
                  <p className="text-lg font-extrabold">{value}</p>
                  <p className="text-[11px] text-white/60">{label}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-white/15 bg-white/5 p-5 backdrop-blur">
            <div className="rounded-2xl bg-white p-5 text-ink-900 shadow-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Reseller dashboard</p>
                  <p className="text-lg font-extrabold">LPK Cerdas</p>
                </div>
                <span className="badge bg-emerald-50 text-emerald-700">Live</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                {[
                  ['Pendapatan', 'Rp 3.450.000'],
                  ['Siswa', '128'],
                  ['Ujian', '342'],
                  ['Saldo', 'Rp 1.120.000'],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-ink-50 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">{label}</p>
                    <p className="mt-1 text-sm font-bold">{value}</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 rounded-xl border border-ink-100 p-3">
                <div className="flex items-center justify-between text-xs font-semibold text-ink-500">
                  <span>TOEFL ITP Simulation</span>
                  <span className="text-emerald-600">Skor 587</span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-ink-100">
                  <div className="h-2 w-[86%] rounded-full bg-brand-600" />
                </div>
                <p className="mt-2 text-[11px] text-ink-400">Listening · Structure · Reading</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="fitur" className="mx-auto max-w-6xl px-5 py-20">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-extrabold">{t('platform.featuresTitle')}</h2>
        </div>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {[
            { icon: Globe2, title: t('platform.f1'), text: t('platform.f1d') },
            { icon: Layers, title: t('platform.f2'), text: t('platform.f2d') },
            { icon: Ticket, title: t('platform.f3'), text: t('platform.f3d') },
            { icon: ShieldCheck, title: t('platform.f4'), text: t('platform.f4d') },
            { icon: BadgeCheck, title: t('platform.f5'), text: t('platform.f5d') },
            { icon: Users, title: t('platform.f6'), text: t('platform.f6d') },
          ].map((item) => (
            <div key={item.title} className="rounded-2xl border border-ink-100 p-6 transition hover:border-brand-200 hover:shadow-md">
              <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <item.icon size={20} />
              </div>
              <h3 className="text-base font-bold">{item.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-500">{item.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="demo" className="bg-ink-50 py-20">
        <div className="mx-auto max-w-4xl px-5">
          <h2 className="text-center text-3xl font-extrabold">{t('platform.demoTitle')}</h2>
          <p className="mt-2 text-center text-sm text-ink-500">{t('platform.demoNote')}</p>
          <div className="mt-8 overflow-hidden rounded-2xl border border-ink-200 bg-white">
            <table className="table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Email</th>
                  <th>Password</th>
                </tr>
              </thead>
              <tbody>
                {demoAccounts.map((row) => (
                  <tr key={row.email}>
                    <td className="font-semibold">{row.role}</td>
                    <td className="font-mono text-xs">{row.email}</td>
                    <td className="font-mono text-xs">Demo1234!</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-center text-xs text-ink-400">
            Verifikasi sertifikat demo: <span className="font-mono">/v/VALID00001</span> (valid) dan{' '}
            <span className="font-mono">/v/REVOKED001</span> (dicabut).
          </p>
        </div>
      </section>

      <footer className="border-t border-ink-100 bg-white py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 text-sm text-ink-500 sm:flex-row">
          <p>© {new Date().getFullYear()} Toeflynk</p>
          <nav className="flex flex-wrap items-center justify-center gap-4 text-xs font-semibold">
            <Link to="/legal/terms" className="hover:text-brand-700">Syarat &amp; Ketentuan</Link>
            <Link to="/legal/privacy" className="hover:text-brand-700">Kebijakan Privasi</Link>
            <Link to="/legal/refund" className="hover:text-brand-700">Kebijakan Refund</Link>
            <Link to="/docs/api" className="hover:text-brand-700">Dokumentasi API</Link>
          </nav>
          <p className="text-xs text-ink-400">TOEFL ITP · TOEIC · IELTS Academic</p>
        </div>
      </footer>
    </div>
  )
}
