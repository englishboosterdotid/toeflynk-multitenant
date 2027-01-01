import {
  BadgeCheck,
  BookOpen,
  Check,
  GraduationCap,
  Headphones,
  Mail,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Ship,
  Sparkles,
  Star,
} from 'lucide-react'
import type { BlockNode, SiteDocument, SiteTheme } from '@shared/types'
import { idr } from '../lib/format'

export interface PublicPackage {
  id: string
  name: string
  examType: string
  priceIdr: number
  durationDays: number
  attemptLimit: number
  features: string[]
}

export interface SiteContextValue {
  slug: string
  tenantName: string
  packages: PublicPackage[]
  locale: 'id' | 'en'
}

export const examIcon: Record<string, any> = {
  toefl_itp: BookOpen,
  toeic_lr: Headphones,
  ielts_academic: GraduationCap,
  marlins: Ship,
}

function Section({
  children,
  style,
  theme,
  id,
  className = '',
}: {
  children: React.ReactNode
  style?: BlockNode['style']
  theme: SiteTheme
  id?: string
  className?: string
}) {
  const dark = theme.mode === 'dark'
  return (
    <section
      id={id}
      className={className}
      style={{
        background: style?.background ?? (dark ? '#0b1120' : '#ffffff'),
        color: style?.textColor ?? (dark ? '#e2e8f0' : '#0f172a'),
        paddingTop: style?.paddingY ?? 72,
        paddingBottom: style?.paddingY ?? 72,
        textAlign: style?.align ?? 'left',
      }}
    >
      <div className="mx-auto w-full px-5" style={{ maxWidth: style?.maxWidth ?? 1120 }}>
        {children}
      </div>
    </section>
  )
}

function Heading({ eyebrow, title, subtitle, center }: { eyebrow?: string; title?: string; subtitle?: string; center?: boolean }) {
  return (
    <div className={center ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}>
      {eyebrow ? (
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em]" style={{ color: 'var(--accent)' }}>
          {eyebrow}
        </p>
      ) : null}
      {title ? <h2 className="text-3xl font-extrabold leading-tight sm:text-4xl">{title}</h2> : null}
      {subtitle ? <p className="mt-3 text-base opacity-70">{subtitle}</p> : null}
    </div>
  )
}

export function Hero({ props, theme, ctx }: { props: any; theme: SiteTheme; ctx: SiteContextValue }) {
  return (
    <section
      className="relative overflow-hidden"
      style={{
        background: `linear-gradient(135deg, ${theme.primary} 0%, ${theme.secondary} 100%)`,
        color: '#fff',
        paddingTop: 96,
        paddingBottom: 96,
      }}
    >
      <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full opacity-20 blur-3xl" style={{ background: theme.accent }} />
      <div className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-5 lg:grid-cols-2">
        <div>
          {props.eyebrow ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider">
              <Sparkles size={14} /> {props.eyebrow}
            </span>
          ) : null}
          <h1 className="mt-5 text-4xl font-extrabold leading-[1.1] sm:text-5xl">{props.title}</h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-white/80">{props.subtitle}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            {props.primaryLabel ? (
              <a
                href={props.primaryHref || '#paket'}
                className="inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold"
                style={{ background: theme.accent, color: '#0f172a' }}
              >
                {props.primaryLabel}
              </a>
            ) : null}
            {props.secondaryLabel ? (
              <a
                href={props.secondaryHref || `/${ctx.slug}/daftar`}
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10"
              >
                {props.secondaryLabel}
              </a>
            ) : null}
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-white/70">
            <span className="inline-flex items-center gap-1.5"><ShieldCheck size={14} /> Anti-cheat</span>
            <span className="inline-flex items-center gap-1.5"><BadgeCheck size={14} /> Sertifikat QR</span>
            <span className="inline-flex items-center gap-1.5"><Star size={14} /> Format resmi</span>
          </div>
        </div>
        <div className="relative">
          {props.image ? (
            <img src={props.image} alt="" className="w-full rounded-3xl object-cover shadow-2xl" />
          ) : (
            <div className="rounded-3xl border border-white/20 bg-white/10 p-6 backdrop-blur">
              <div className="rounded-2xl bg-white p-5 text-ink-900 shadow-xl">
                <div className="flex items-center justify-between text-xs font-semibold text-ink-500">
                  <span>TOEFL ITP Simulation</span>
                  <span className="rounded-full bg-emerald-50 px-2 py-1 text-emerald-700">Live</span>
                </div>
                <p className="mt-4 text-4xl font-extrabold">587</p>
                <p className="text-xs text-ink-500">Total score · 310–677</p>
                <div className="mt-4 space-y-2">
                  {[
                    ['Listening', 92],
                    ['Structure', 88],
                    ['Reading', 90],
                  ].map(([label, value]) => (
                    <div key={String(label)}>
                      <div className="flex justify-between text-[11px] font-medium text-ink-500">
                        <span>{label}</span>
                        <span>{value}%</span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-ink-100">
                        <div className="h-1.5 rounded-full" style={{ width: `${value}%`, background: theme.primary }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export function Features({ props, theme, style }: { props: any; theme: SiteTheme; style?: BlockNode['style'] }) {
  return (
    <Section theme={theme} style={style}>
      <Heading title={props.title} subtitle={props.subtitle} center />
      <div className="mt-10 grid gap-5 md:grid-cols-3">
        {(props.items ?? []).map((item: any, i: number) => (
          <div key={i} className="rounded-2xl border p-6" style={{ borderColor: `${theme.primary}22` }}>
            <div
              className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl"
              style={{ background: `${theme.primary}14`, color: theme.primary }}
            >
              {i === 0 ? <ShieldCheck size={20} /> : i === 1 ? <BadgeCheck size={20} /> : <Sparkles size={20} />}
            </div>
            <h3 className="text-base font-bold">{item.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed opacity-70">{item.text}</p>
          </div>
        ))}
      </div>
    </Section>
  )
}

export function TestTypes({ props, theme, style, ctx }: { props: any; theme: SiteTheme; style?: BlockNode['style']; ctx: SiteContextValue }) {
  return (
    <Section theme={theme} style={style}>
      <Heading title={props.title} subtitle={props.subtitle} center />
      <div className="mt-10 grid gap-5 md:grid-cols-3">
        {(props.items ?? []).map((item: any, i: number) => {
          const Icon = examIcon[item.code] ?? BookOpen
          return (
            <div
              key={i}
              className="group rounded-2xl border bg-white/60 p-6 transition hover:-translate-y-1 hover:shadow-lg"
              style={{ borderColor: `${theme.primary}22` }}
            >
              <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-xl text-white" style={{ background: theme.primary }}>
                <Icon size={22} />
              </div>
              <h3 className="text-lg font-bold">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed opacity-70">{item.text}</p>
              <a
                href={`/${ctx.slug}/daftar`}
                className="mt-4 inline-flex items-center gap-1 text-sm font-semibold"
                style={{ color: theme.primary }}
              >
                Lihat paket →
              </a>
            </div>
          )
        })}
      </div>
    </Section>
  )
}

export function Pricing({ props, theme, style, ctx }: { props: any; theme: SiteTheme; style?: BlockNode['style']; ctx: SiteContextValue }) {
  const packages = ctx.packages.slice(0, 3)
  return (
    <Section theme={theme} style={style} id="paket">
      <Heading title={props.title} subtitle={props.subtitle} center />
      <div className="mt-10 grid gap-5 md:grid-cols-3">
        {packages.map((pkg, i) => (
          <div
            key={pkg.id}
            className="flex flex-col rounded-2xl border p-6"
            style={{
              borderColor: i === 1 ? theme.primary : `${theme.primary}22`,
              boxShadow: i === 1 ? `0 20px 50px -24px ${theme.primary}` : undefined,
            }}
          >
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: theme.primary }}>
              {pkg.examType.replace(/_/g, ' ').toUpperCase()}
            </p>
            <h3 className="mt-2 text-lg font-bold">{pkg.name}</h3>
            <p className="mt-4 text-3xl font-extrabold">{idr(pkg.priceIdr)}</p>
            <p className="text-xs opacity-60">
              {pkg.durationDays} hari · {pkg.attemptLimit} percobaan
            </p>
            <ul className="mt-5 flex-1 space-y-2 text-sm">
              {(pkg.features ?? []).map((feature, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <Check size={16} className="mt-0.5 shrink-0" style={{ color: theme.primary }} />
                  <span className="opacity-80">{feature}</span>
                </li>
              ))}
            </ul>
            <a
              href={`/${ctx.slug}/checkout?package=${pkg.id}`}
              className="mt-6 inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-bold"
              style={{
                background: i === 1 ? theme.primary : `${theme.primary}12`,
                color: i === 1 ? '#fff' : theme.primary,
              }}
            >
              Pilih paket
            </a>
          </div>
        ))}
        {packages.length === 0 ? (
          <p className="col-span-3 rounded-xl border border-dashed p-8 text-center text-sm opacity-60" style={{ borderColor: `${theme.primary}33` }}>
            Paket akan tampil di sini setelah reseller menambahkannya.
          </p>
        ) : null}
      </div>
    </Section>
  )
}

export function Stats({ props, theme, style }: { props: any; theme: SiteTheme; style?: BlockNode['style'] }) {
  return (
    <Section theme={theme} style={{ ...style, background: style?.background ?? theme.primary, textColor: '#fff' }}>
      <div className="grid gap-6 sm:grid-cols-3">
        {(props.items ?? []).map((item: any, i: number) => (
          <div key={i} className="text-center">
            <p className="text-4xl font-extrabold">{item.value}</p>
            <p className="mt-1 text-sm text-white/75">{item.label}</p>
          </div>
        ))}
      </div>
    </Section>
  )
}

export function Testimonials({ props, theme, style }: { props: any; theme: SiteTheme; style?: BlockNode['style'] }) {
  return (
    <Section theme={theme} style={style}>
      <Heading title={props.title} center />
      <div className="mt-10 grid gap-5 md:grid-cols-2">
        {(props.items ?? []).map((item: any, i: number) => (
          <figure key={i} className="rounded-2xl border p-6" style={{ borderColor: `${theme.primary}22` }}>
            <div className="mb-3 flex gap-0.5" style={{ color: theme.accent }}>
              {Array.from({ length: 5 }).map((_, s) => <Star key={s} size={14} fill="currentColor" />)}
            </div>
            <blockquote className="text-sm leading-relaxed opacity-80">“{item.text}”</blockquote>
            <figcaption className="mt-4 text-sm font-semibold">
              {item.name} <span className="font-normal opacity-60">· {item.role}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </Section>
  )
}

export function FAQ({ props, theme, style }: { props: any; theme: SiteTheme; style?: BlockNode['style'] }) {
  return (
    <Section theme={theme} style={style}>
      <Heading title={props.title} center />
      <div className="mx-auto mt-8 max-w-3xl space-y-3">
        {(props.items ?? []).map((item: any, i: number) => (
          <details key={i} className="group rounded-xl border p-4" style={{ borderColor: `${theme.primary}22` }}>
            <summary className="cursor-pointer list-none text-sm font-semibold">{item.q}</summary>
            <p className="mt-2 text-sm leading-relaxed opacity-70">{item.a}</p>
          </details>
        ))}
      </div>
    </Section>
  )
}

export function CTA({ props, theme, style, ctx }: { props: any; theme: SiteTheme; style?: BlockNode['style']; ctx: SiteContextValue }) {
  return (
    <Section theme={theme} style={style}>
      <div
        className="flex flex-col items-center gap-5 rounded-3xl px-8 py-12 text-center text-white"
        style={{ background: `linear-gradient(120deg, ${theme.primary}, ${theme.secondary})` }}
      >
        <h2 className="text-3xl font-extrabold">{props.title}</h2>
        <p className="max-w-xl text-sm text-white/80">{props.subtitle}</p>
        <a
          href={props.buttonHref || `/${ctx.slug}/daftar`}
          className="rounded-xl px-6 py-3 text-sm font-bold"
          style={{ background: theme.accent, color: '#0f172a' }}
        >
          {props.buttonLabel}
        </a>
      </div>
    </Section>
  )
}

export function Gallery({ props, theme, style }: { props: any; theme: SiteTheme; style?: BlockNode['style'] }) {
  return (
    <Section theme={theme} style={style}>
      <Heading title={props.title} center />
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        {(props.images ?? []).map((src: string, i: number) => (
          <img key={i} src={src} alt="" className="h-48 w-full rounded-2xl object-cover" />
        ))}
        {(props.images ?? []).length === 0 ? (
          <p className="col-span-3 text-center text-sm opacity-50">Belum ada gambar.</p>
        ) : null}
      </div>
    </Section>
  )
}

export function RichText({ props, theme, style }: { props: any; theme: SiteTheme; style?: BlockNode['style'] }) {
  return (
    <Section theme={theme} style={style}>
      <div className="mx-auto max-w-3xl">
        <h2 className="text-2xl font-bold">{props.title}</h2>
        <p className="mt-4 whitespace-pre-line text-sm leading-relaxed opacity-75">{props.body}</p>
      </div>
    </Section>
  )
}

export function Contact({ props, theme, style }: { props: any; theme: SiteTheme; style?: BlockNode['style'] }) {
  return (
    <Section theme={theme} style={style}>
      <div className="grid gap-8 md:grid-cols-2">
        <Heading title={props.title} subtitle={props.subtitle} />
        <div className="space-y-3 text-sm">
          {props.whatsapp ? (
            <a href={`https://wa.me/${props.whatsapp}`} className="flex items-center gap-3 rounded-xl border p-3" style={{ borderColor: `${theme.primary}22` }}>
              <MessageCircle size={18} style={{ color: theme.primary }} /> {props.whatsapp}
            </a>
          ) : null}
          {props.email ? (
            <a href={`mailto:${props.email}`} className="flex items-center gap-3 rounded-xl border p-3" style={{ borderColor: `${theme.primary}22` }}>
              <Mail size={18} style={{ color: theme.primary }} /> {props.email}
            </a>
          ) : null}
          {props.address ? (
            <div className="flex items-center gap-3 rounded-xl border p-3" style={{ borderColor: `${theme.primary}22` }}>
              <MapPin size={18} style={{ color: theme.primary }} /> {props.address}
            </div>
          ) : null}
        </div>
      </div>
    </Section>
  )
}

export function Footer({ props, theme, style, ctx }: { props: any; theme: SiteTheme; style?: BlockNode['style']; ctx: SiteContextValue }) {
  return (
    <footer style={{ background: theme.secondary, color: '#fff' }}>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-5 py-8 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="font-semibold">{ctx.tenantName}</p>
        <p className="text-white/60">
          © {new Date().getFullYear()} {props.text}
        </p>
      </div>
    </footer>
  )
}

export function Columns({ block, theme, ctx }: { block: BlockNode; theme: SiteTheme; ctx: SiteContextValue }) {
  const cols = block.columns ?? []
  return (
    <Section theme={theme} style={block.style}>
      <div className="grid gap-6" style={{ gridTemplateColumns: `repeat(${Math.max(cols.length, 1)}, minmax(0, 1fr))` }}>
        {cols.map((column, i) => (
          <div key={i} className="space-y-4">
            {column.map((child) => (
              <BlockView key={child.id} block={child} theme={theme} ctx={ctx} nested />
            ))}
          </div>
        ))}
      </div>
    </Section>
  )
}

const map: Record<string, any> = {
  hero: Hero,
  features: Features,
  testTypes: TestTypes,
  pricing: Pricing,
  stats: Stats,
  testimonials: Testimonials,
  faq: FAQ,
  cta: CTA,
  gallery: Gallery,
  richText: RichText,
  contact: Contact,
  footer: Footer,
}

export function BlockView({
  block,
  theme,
  ctx,
  nested = false,
}: {
  block: BlockNode
  theme: SiteTheme
  ctx: SiteContextValue
  nested?: boolean
}) {
  if (block.type === 'columns') return <Columns block={block} theme={theme} ctx={ctx} />
  const Component = map[block.type]
  if (!Component) return null
  return (
    <div style={nested ? undefined : undefined}>
      <Component props={block.props} theme={theme} style={block.style} ctx={ctx} />
    </div>
  )
}

export function SiteRenderer({ doc, ctx }: { doc: SiteDocument; ctx: SiteContextValue }) {
  const theme = doc.theme
  return (
    <div
      style={
        {
          '--primary': theme.primary,
          '--accent': theme.accent,
          fontFamily:
            theme.font === 'inter'
              ? "'Inter', sans-serif"
              : theme.font === 'manrope'
                ? "'Manrope', sans-serif"
                : "'Plus Jakarta Sans', sans-serif",
        } as React.CSSProperties
      }
    >
      {doc.blocks.map((block) => (
        <BlockView key={block.id} block={block} theme={theme} ctx={ctx} />
      ))}
    </div>
  )
}
