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
      <span className="mb-1 block text-xs font-semibold text-muted-foreground">{label}</span>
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
        <h1 className="text-xl font-semibold md:text-2xl">{title}</h1>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

const statusColors: Record<OrderStatus, string> = {
  new: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  design: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300',
  awaiting_approval: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300',
  approved: 'bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300',
  production: 'bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300',
  installation: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300',
  ready_for_collection: 'bg-lime-100 text-lime-800 dark:bg-lime-500/15 dark:text-lime-300',
  completed: 'bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300',
  on_hold: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-500/15 dark:text-zinc-300',
  cancelled: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
}

export const StatusBadge = ({ status }: { status: OrderStatus }) => <Badge className={statusColors[status]}>{STATUS_LABELS[status]}</Badge>

export const LogoMark = () => <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand text-lg font-bold text-ink">W</span>

export function Logo({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <LogoMark />
      <div className="leading-tight">
        <div className={cn('text-sm font-bold tracking-wide', light ? 'text-white' : 'text-foreground')}>WAN ADVERTISING</div>
        <div className={cn('text-[11px] font-medium', light ? 'text-brand' : 'text-foreground/60')}>Print &amp; Signs · HUB</div>
      </div>
    </div>
  )
}
