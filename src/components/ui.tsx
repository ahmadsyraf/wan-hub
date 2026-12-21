import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { STATUS_LABELS, type OrderStatus } from '../lib/workflow'

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type Variant = 'primary' | 'dark' | 'ghost' | 'danger' | 'outline'
const variants: Record<Variant, string> = {
  primary: 'bg-brand text-ink hover:bg-brand-dark',
  dark: 'bg-ink text-white hover:bg-charcoal',
  ghost: 'bg-transparent text-ink hover:bg-black/5',
  outline: 'border border-black/15 bg-white text-ink hover:bg-black/5',
  danger: 'bg-red-600 text-white hover:bg-red-700',
}

export function Button({ variant = 'primary', className, busy, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      {...p}
      disabled={p.disabled || busy}
      className={cx('inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50', variants[variant], className)}
    >
      {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  )
}

export function Card({ className, children, title, action }: { className?: string; children: ReactNode; title?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cx('rounded-2xl border border-black/5 bg-white p-4 shadow-sm', className)}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-black/60">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-black/50">{hint}</span>}
    </label>
  )
}

const inputCls = 'w-full rounded-xl border border-black/15 bg-white px-3 py-2 outline-none focus:border-ink focus:ring-2 focus:ring-brand disabled:bg-black/5'
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(inputCls, p.className)} />
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={cx(inputCls, p.className)} />

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={cx('flex min-h-11 cursor-pointer items-center gap-3', disabled && 'opacity-50')}>
      <input type="checkbox" className="h-5 w-5 accent-ink" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="text-sm">{label}</span>
    </label>
  )
}

const statusColors: Record<OrderStatus, string> = {
  new: 'bg-sky-100 text-sky-800',
  design: 'bg-violet-100 text-violet-800',
  awaiting_approval: 'bg-amber-100 text-amber-900',
  approved: 'bg-teal-100 text-teal-800',
  production: 'bg-orange-100 text-orange-800',
  installation: 'bg-indigo-100 text-indigo-800',
  ready_for_collection: 'bg-lime-100 text-lime-800',
  completed: 'bg-green-100 text-green-800',
  on_hold: 'bg-zinc-200 text-zinc-700',
  cancelled: 'bg-red-100 text-red-700',
}

export const StatusBadge = ({ status }: { status: OrderStatus }) => (
  <span className={cx('inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', statusColors[status])}>{STATUS_LABELS[status]}</span>
)

export const Pill = ({ children, tone = 'zinc' }: { children: ReactNode; tone?: 'zinc' | 'red' | 'yellow' | 'green' }) => {
  const t = { zinc: 'bg-zinc-100 text-zinc-700', red: 'bg-red-100 text-red-700', yellow: 'bg-brand/30 text-ink', green: 'bg-green-100 text-green-800' }[tone]
  return <span className={cx('inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', t)}>{children}</span>
}

export const ErrorBox = ({ error }: { error: unknown }) =>
  error ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error instanceof Error ? error.message : String(error)}</div> : null

export const Spinner = () => (
  <div className="flex justify-center p-8">
    <span className="h-8 w-8 animate-spin rounded-full border-4 border-ink border-t-transparent" />
  </div>
)

export const Empty = ({ children }: { children: ReactNode }) => <div className="rounded-xl border border-dashed border-black/15 p-6 text-center text-sm text-black/50">{children}</div>

export function PageHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold md:text-2xl">{title}</h1>
        {subtitle && <p className="text-sm text-black/60">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 sm:max-w-lg sm:rounded-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-2 text-black/50 hover:bg-black/5" aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Logo({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-lg font-bold text-ink">W</div>
      <div className="leading-tight">
        <div className={cx('text-sm font-bold tracking-wide', light ? 'text-white' : 'text-ink')}>WAN ADVERTISING</div>
        <div className={cx('text-[11px] font-medium', light ? 'text-brand' : 'text-black/60')}>Print &amp; Signs · HUB</div>
      </div>
    </div>
  )
}
