// App-specific pieces built on shadcn/ui primitives (src/components/ui). Generic controls come from there directly.
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import { STATUS_LABELS, type OrderStatus } from '../lib/workflow'

/** A labelled form control. The label wraps the control, so clicking the text focuses it. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}

export const ErrorBox = ({ error }: { error: unknown }) =>
  error ? (
    <Alert variant="destructive">
      <AlertDescription>{error instanceof Error ? error.message : String(error)}</AlertDescription>
    </Alert>
  ) : null

/** Page or section loading state. */
export const Loading = () => (
  <div className="flex justify-center p-8">
    <Spinner className="size-8" />
  </div>
)

export function PageHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold md:text-2xl">{title}</h1>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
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

export const StatusBadge = ({ status }: { status: OrderStatus }) => <Badge className={statusColors[status]}>{STATUS_LABELS[status]}</Badge>

export function Logo({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-lg font-bold text-ink">W</div>
      <div className="leading-tight">
        <div className={cn('text-sm font-bold tracking-wide', light ? 'text-white' : 'text-foreground')}>WAN ADVERTISING</div>
        <div className={cn('text-[11px] font-medium', light ? 'text-brand' : 'text-foreground/60')}>Print &amp; Signs · HUB</div>
      </div>
    </div>
  )
}
