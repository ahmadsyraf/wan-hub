// Plain drop-down calendar for every date field outside Orders (Orders use ScheduleDateTime with busy colours).
// Fridays and public holidays (Settings › Schedule › closed days) cannot be chosen.
// Value format is the same as <input type="date">: 'YYYY-MM-DD' or ''.

import { useEffect, useRef, useState } from 'react'
import { CalendarIcon } from 'lucide-react'
import { blockedReason } from '../lib/schedule'
import { useAsync } from '../lib/useAsync'
import { scheduleSettings } from './ScheduleDateTime'

const DAY = 86_400_000
const iso = (d: Date) => d.toISOString().slice(0, 10)
const klToday = () => iso(new Date(Date.now() + 8 * 3600_000))
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const fmtPickerDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-MY', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const monthTitle = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-MY', { timeZone: 'UTC', month: 'long', year: 'numeric' })
const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number)
  return iso(new Date(Date.UTC(y, m - 1 + n, 1))).slice(0, 7)
}

export function DatePicker({
  value,
  onChange,
  min,
  max,
  required,
  placeholder = 'Choose a date',
  className = '',
  label,
  allowClosed = false,
}: {
  value: string
  onChange: (day: string) => void
  min?: string
  max?: string
  required?: boolean
  placeholder?: string
  className?: string
  /** Accessible name when there is no visible label. */
  label?: string
  /** Let Fridays and public holidays be chosen (overtime: work on an off day). */
  allowClosed?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState((value || klToday()).slice(0, 7))
  const { data: settings } = useAsync(() => scheduleSettings(), [], false)
  const closed = settings?.closed_dates ?? []
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const click = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', click)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  const first = new Date(`${month}-01T00:00:00Z`)
  const lead = (first.getUTCDay() + 6) % 7 // Monday first
  const daysIn = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => iso(new Date(first.getTime() + i * DAY)))]
  const today = klToday()

  return (
    <div ref={box} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setMonth((value || (min && min > today ? min : today)).slice(0, 7))
          setOpen(!open)
        }}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-foreground/15 bg-card px-3 py-2 text-left text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/40"
      >
        <span className={`truncate whitespace-nowrap ${value ? '' : 'text-foreground/40'}`}>{value ? fmtPickerDay(value) : placeholder}</span>
        <CalendarIcon aria-hidden className="size-4 shrink-0 text-foreground/50" />
      </button>
      {/* Lets a surrounding <form> enforce `required` without a native date input. */}
      {required && <input tabIndex={-1} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-0 opacity-0" value={value} required onChange={() => {}} />}
      {open && (
        <div role="dialog" aria-label="Choose a date" className="absolute left-0 z-40 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-foreground/10 bg-card p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" className="rounded-lg px-2 py-1 hover:bg-foreground/5 disabled:opacity-30" aria-label="Previous month" disabled={!!min && shiftMonth(month, -1) < min.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
            <span className="text-sm font-semibold">{monthTitle(month)}</span>
            <button type="button" className="rounded-lg px-2 py-1 hover:bg-foreground/5 disabled:opacity-30" aria-label="Next month" disabled={!!max && shiftMonth(month, 1) > max.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-foreground/40">
            {WEEKDAYS.map((w) => <div key={w} className={w === 'Fri' && !allowClosed ? 'text-red-400' : ''}>{w}</div>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((d, i) => {
              if (!d) return <div key={`x${i}`} />
              const why = blockedReason(d, allowClosed ? [] : closed, min, max, allowClosed)
              const sel = d === value
              return (
                <button
                  key={d}
                  type="button"
                  disabled={!!why}
                  title={why ?? fmtPickerDay(d)}
                  aria-label={`${fmtPickerDay(d)}${why ? ` (${why})` : ''}`}
                  aria-pressed={sel}
                  onClick={() => {
                    onChange(d)
                    setOpen(false)
                  }}
                  className={`h-9 rounded-lg text-sm ${
                    sel ? 'bg-brand font-semibold text-ink' : why ? 'cursor-not-allowed text-foreground/25 line-through' : 'hover:bg-foreground/5'
                  } ${d === today && !sel ? 'ring-1 ring-foreground/40' : ''} ${why === 'Public holiday' ? 'bg-red-50' : ''}`}
                >
                  {Number(d.slice(8))}
                </button>
              )
            })}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-foreground/50">
            <span>{allowClosed ? 'Fridays and public holidays are allowed here (overtime).' : 'Fridays and public holidays cannot be chosen.'}</span>
            {value && !required && (
              <button type="button" className="underline" onClick={() => { onChange(''); setOpen(false) }}>Clear</button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
