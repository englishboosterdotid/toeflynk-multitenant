import { Eye, EyeOff, X } from 'lucide-react'
import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { twMerge } from 'tailwind-merge'
import { useTr } from '../lib/i18n'

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'soft' }) {
  const base =
    variant === 'primary'
      ? 'btn-primary'
      : variant === 'danger'
        ? 'btn-danger'
        : variant === 'soft'
          ? 'btn bg-brand-50 text-brand-700 hover:bg-brand-100'
          : 'btn-ghost'
  return <button className={twMerge(base, className)} {...props} />
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={twMerge('input', className)} {...props} />
}

/** Input kata sandi dengan tombol lihat/sembunyikan yang tidak ikut submit. */
export function PasswordInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="relative">
      <input className={twMerge('input pr-10', className)} type={visible ? 'text' : 'password'} {...props} />
      <button
        type="button"
        aria-label={visible ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
        title={visible ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
        tabIndex={-1}
        onClick={() => setVisible((value) => !value)}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-400 transition-colors hover:text-ink-700"
      >
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  )
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={twMerge('input min-h-24', className)} {...props} />
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={twMerge('input appearance-none pr-8', className)} {...props}>
      {children}
    </select>
  )
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string
  hint?: string
  children: ReactNode
  className?: string
}) {
  return (
    <label className={twMerge('block', className)}>
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-ink-400">{hint}</span> : null}
    </label>
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={twMerge('card p-5', className)}>{children}</div>
}

const badgeTone: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700',
  red: 'bg-rose-50 text-rose-700',
  amber: 'bg-amber-50 text-amber-700',
  blue: 'bg-brand-50 text-brand-700',
  slate: 'bg-ink-100 text-ink-600',
  purple: 'bg-violet-50 text-violet-700',
}

export function Badge({ tone = 'slate', children }: { tone?: keyof typeof badgeTone; children: ReactNode }) {
  return <span className={twMerge('badge', badgeTone[tone])}>{children}</span>
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone: Record<string, keyof typeof badgeTone> = {
    in_progress: 'blue',
    submitted: 'amber',
    graded: 'green',
    expired: 'slate',
    invalidated: 'red',
    pending: 'amber',
    paid: 'green',
    fulfilled: 'green',
    failed: 'red',
    refunded: 'slate',
    valid: 'green',
    revoked: 'red',
    approved: 'green',
    rejected: 'red',
    active: 'green',
    suspended: 'red',
    retired: 'slate',
    draft: 'slate',
  }
  return <Badge tone={tone[status] ?? 'slate'}>{label ?? status.replace(/_/g, ' ')}</Badge>
}

export function Stat({
  label,
  value,
  hint,
  icon,
}: {
  label: string
  value: ReactNode
  hint?: string
  icon?: ReactNode
}) {
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
          <p className="mt-2 text-2xl font-bold text-ink-900">{value}</p>
          {hint ? <p className="mt-1 text-xs text-ink-400">{hint}</p> : null}
        </div>
        {icon ? <div className="rounded-xl bg-brand-50 p-2.5 text-brand-600">{icon}</div> : null}
      </div>
    </div>
  )
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-white px-6 py-14 text-center">
      <p className="text-sm font-semibold text-ink-700">{title}</p>
      {description ? <p className="mt-1 max-w-md text-sm text-ink-500">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/50 p-4 backdrop-blur-sm">
      <div className={twMerge('max-h-[90vh] w-full overflow-y-auto rounded-2xl bg-white shadow-xl', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h3 className="text-base font-semibold">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" aria-label="Tutup">
            <X size={18} />
          </button>
        </div>
        <div className="px-5 py-5">{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t border-ink-100 px-5 py-4">{footer}</div> : null}
      </div>
    </div>
  )
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string; count?: number }[]
  value: T
  onChange: (id: T) => void
}) {
  return (
    <div className="flex flex-wrap gap-1 rounded-xl bg-ink-100 p-1">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={twMerge(
            'rounded-lg px-3.5 py-2 text-sm font-semibold transition',
            value === tab.id ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-700',
          )}
        >
          {tab.label}
          {tab.count != null ? <span className="ml-1.5 text-xs text-ink-400">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

/** Kontrol halaman standar untuk daftar yang sudah server-side pagination. */
export function Pager({
  page,
  total,
  limit,
  onPage,
  label = 'data',
  labelEn = 'items',
}: {
  page: number
  total: number
  limit: number
  onPage: (page: number) => void
  label?: string
  labelEn?: string
}) {
  const tr = useTr()
  const totalPages = Math.max(1, Math.ceil(total / limit))
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 px-4 py-3 text-xs text-ink-500">
      <span>
        {tr('Menampilkan', 'Showing')} {(page - 1) * limit + 1}–{Math.min(page * limit, total)} {tr('dari', 'of')} {total} {tr(label, labelEn)}
      </span>
      <div className="flex items-center gap-2">
        <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={page <= 1} onClick={() => onPage(Math.max(1, page - 1))}>
          {tr('Sebelumnya', 'Previous')}
        </Button>
        <span className="font-semibold text-ink-700">{page} / {totalPages}</span>
        <Button
          variant="ghost"
          className="px-3 py-1.5 text-xs"
          disabled={page >= totalPages}
          onClick={() => onPage(Math.min(totalPages, page + 1))}
        >
          {tr('Berikutnya', 'Next')}
        </Button>
      </div>
    </div>
  )
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-sm text-ink-500">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-ink-200 border-t-brand-600" />
      {label}
    </div>
  )
}

export function Alert({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success' | 'warn'; children: ReactNode }) {
  const map = {
    info: 'bg-brand-50 text-brand-700',
    error: 'bg-rose-50 text-rose-700',
    success: 'bg-emerald-50 text-emerald-700',
    warn: 'bg-amber-50 text-amber-800',
  }
  return <div className={twMerge('rounded-xl px-4 py-3 text-sm', map[tone])}>{children}</div>
}
