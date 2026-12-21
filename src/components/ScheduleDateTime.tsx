// Date + time picker with busy-day colours (schedule calendar).
// Value format is the same as <input type="datetime-local">: 'YYYY-MM-DDTHH:mm' in Malaysia time, or ''.
// Colours only warn; any open day can still be chosen.

import { useEffect, useRef, useState } from 'react'
import { XIcon } from 'lucide-react'
import { api } from '../data/api'
import {
  closedReason,
  LOAD_LABELS,
  loadLevel,
  timeSlots,
  worstLevel,
  type DayLoad,
  type LoadKind,
  type LoadLevel,
  type ScheduleSettings,
} from '../lib/schedule'

let settingsCache: Promise<ScheduleSettings> | null = null
export const scheduleSettings = (fresh = false) => {
  if (fresh || !settingsCache) settingsCache = api.getScheduleSettings().catch((e) => ((settingsCache = null), Promise.reject(e)))
  return settingsCache
}

const DAY = 86_400_000
const iso = (d: Date) => d.toISOString().slice(0, 10)
const klToday = () => iso(new Date(Date.now() + 8 * 3600_000))
const addDays = (day: string, n: number) => iso(new Date(new Date(`${day}T00:00:00Z`).getTime() + n * DAY))
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const fmtDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-MY', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const fmtTime = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

const CELL: Record<LoadLevel, string> = {
  green: 'bg-green-50 border-green-300 hover:bg-green-100',
  yellow: 'bg-yellow-100 border-yellow-400 hover:bg-yellow-200',
  red: 'bg-red-100 border-red-400 hover:bg-red-200',
}
const DOT: Record<LoadLevel, string> = { green: 'bg-green-500', yellow: 'bg-yellow-400', red: 'bg-red-500' }
const SHORT: Record<LoadKind, string> = { printing: 'P', operating: 'O', installation: 'I' }

export function ScheduleDateTime({
  label,
  value,
  onChange,
  kinds,
  excludeOrderId,
  defaultTime = 'first',
}: {
  label: string
  value: string
  onChange: (v: string) => void
  kinds: LoadKind[]
  excludeOrderId?: string | null
  defaultTime?: 'first' | 'last'
}) {
  const day = value ? value.slice(0, 10) : ''
  const time = value ? value.slice(11, 16) : ''
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(() => (day || klToday()).slice(0, 7))
  const [settings, setSettings] = useState<ScheduleSettings | null>(null)
  const [load, setLoad] = useState<Map<string, DayLoad>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scheduleSettings().then(setSettings, (e) => setError(String(e?.message ?? e)))
  }, [])

  // Grid: Monday-first weeks covering the month.
  const first = `${month}-01`
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7
  const gridStart = addDays(first, -lead)
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  const fetchFrom = day && day < gridStart ? day : gridStart
  const fetchTo = cells[41]

  useEffect(() => {
    if (!open && !day) return
    let live = true
    const from = open ? fetchFrom : day
    const to = open ? fetchTo : day
    api.getScheduleLoad(from, to, excludeOrderId).then(
      (rows) => {
        if (!live) return
        setLoad((m) => {
          const next = new Map(m)
          for (const r of rows) next.set(r.day, r)
          return next
        })
      },
      (e) => live && setError(String(e?.message ?? e)),
    )
    return () => {
      live = false
    }
  }, [open, fetchFrom, fetchTo, day, excludeOrderId])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const levelOf = (d: string): LoadLevel | null => {
    const l = load.get(d)
    if (!l || !settings) return null
    return worstLevel(kinds.map((k) => loadLevel(k, l[k], settings)))
  }

  const pick = (d: string) => {
    const slots = timeSlots(d)
    const t = slots.includes(time) ? time : defaultTime === 'last' ? slots[slots.length - 1] : slots[0]
    onChange(`${d}T${t}`)
    setOpen(false)
  }

  const slots = day ? timeSlots(day) : []
  const timeOptions = time && !slots.includes(time) ? [time, ...slots] : slots
  const today = klToday()
  const sel = day ? load.get(day) : undefined
  const selLevel = day ? levelOf(day) : null
  const selClosed = day && settings ? closedReason(day, settings) : null
  const shiftMonth = (n: number) => {
    const [y, m] = month.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1 + n, 1))
    setMonth(iso(d).slice(0, 7))
  }

  return (
    <div className="block" ref={box}>
      <span className="mb-1 block text-xs font-semibold text-foreground/60">{label}</span>
      <div className="relative flex gap-2">
        <button
          type="button"
          aria-label={`${label}: date`}
          aria-expanded={open}
          onClick={() => {
            if (!open) setMonth((day || today).slice(0, 7))
            setOpen(!open)
          }}
          className="flex min-h-11 flex-1 items-center justify-between gap-2 rounded-xl border border-foreground/15 bg-card px-3 py-2 text-left outline-none focus:border-ink focus:ring-2 focus:ring-brand"
        >
          <span className="flex items-center gap-2 whitespace-nowrap">
            {selLevel && <span className={`inline-block h-2.5 w-2.5 rounded-full ${DOT[selLevel]}`} />}
            {day ? fmtDay(day) : <span className="text-foreground/40">Pick a date</span>}
          </span>
          <span aria-hidden className="text-foreground/50">▾</span>
        </button>
        <select
          aria-label={`${label}: time`}
          disabled={!day || timeOptions.length === 0}
          value={time}
          onChange={(e) => onChange(`${day}T${e.target.value}`)}
          className="w-32 rounded-xl border border-foreground/15 bg-card px-3 py-2 outline-none focus:border-ink focus:ring-2 focus:ring-brand disabled:bg-foreground/5"
        >
          {!day && <option value="">Time</option>}
          {timeOptions.map((t) => (
            <option key={t} value={t}>
              {fmtTime(t)}
            </option>
          ))}
        </select>
        {value && (
          <button type="button" onClick={() => onChange('')} className="px-1 text-sm font-semibold text-foreground/50 hover:text-foreground" aria-label={`Clear ${label}`}>
            <XIcon className="size-4" />
          </button>
        )}

        {open && (
          <div role="dialog" aria-label={`${label} calendar`} className="absolute left-0 top-full z-30 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-foreground/10 bg-card p-3 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <button type="button" onClick={() => shiftMonth(-1)} className="rounded-lg px-3 py-1 text-lg hover:bg-foreground/5" aria-label="Previous month">‹</button>
              <div className="font-semibold">{new Date(`${first}T00:00:00Z`).toLocaleDateString('en-MY', { timeZone: 'UTC', month: 'long', year: 'numeric' })}</div>
              <button type="button" onClick={() => shiftMonth(1)} className="rounded-lg px-3 py-1 text-lg hover:bg-foreground/5" aria-label="Next month">›</button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-foreground/50">
              {WEEKDAYS.map((w) => (
                <div key={w}>{w}</div>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {cells.map((d) => {
                const inMonth = d.startsWith(month)
                const closed = settings ? closedReason(d, settings) : null
                const past = d < today
                const lv = levelOf(d)
                const l = load.get(d)
                const disabled = !!closed || past
                const counts = l ? kinds.map((k) => (l[k] ? `${SHORT[k]}${l[k]}` : '')).filter(Boolean).join(' ') : ''
                return (
                  <button
                    key={d}
                    type="button"
                    disabled={disabled}
                    onClick={() => pick(d)}
                    title={closed ?? (l ? kinds.map((k) => `${LOAD_LABELS[k]}: ${l[k]}`).join(', ') : undefined)}
                    className={[
                      'flex h-12 flex-col items-center justify-center rounded-lg border text-sm leading-tight',
                      disabled ? 'cursor-not-allowed border-transparent bg-foreground/[0.04] text-foreground/30' : lv ? CELL[lv] : 'border-foreground/10 hover:bg-foreground/5',
                      !inMonth && 'opacity-40',
                      d === today && 'outline outline-[3px] -outline-offset-1 outline-blue-600',
                      d === day && 'ring-2 ring-ink ring-offset-2',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <span className={d === today ? 'font-semibold text-blue-700' : 'font-semibold'}>{Number(d.slice(8))}</span>
                    <span className="text-[10px] font-medium">{closed ? closed : counts}</span>
                  </button>
                )
              })}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground/70">
              <span className="flex items-center gap-1"><span className={`h-2.5 w-2.5 rounded-full ${DOT.green}`} />Free</span>
              <span className="flex items-center gap-1"><span className={`h-2.5 w-2.5 rounded-full ${DOT.yellow}`} />Busy</span>
              <span className="flex items-center gap-1"><span className={`h-2.5 w-2.5 rounded-full ${DOT.red}`} />Full</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm outline outline-2 outline-blue-600" />Today</span>
              <span className="text-foreground/50">{kinds.map((k) => `${SHORT[k]} = ${LOAD_LABELS[k]}`).join(' · ')}</span>
            </div>
            {settings && (
              <div className="mt-1 text-[11px] text-foreground/50">
                {kinds.map((k) => `${LOAD_LABELS[k]}: busy from ${settings[`${k}_yellow`]}, full from ${settings[`${k}_red`]} jobs`).join(' · ')}. Friday closed, Saturday half day.
              </div>
            )}
          </div>
        )}
      </div>
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
      {selClosed && <span className="mt-1 block text-xs font-semibold text-red-700">This day is {selClosed === 'Holiday' ? 'a holiday' : 'closed'}.</span>}
      {!selClosed && sel && selLevel && selLevel !== 'green' && (
        <span className={`mt-1 block text-xs font-semibold ${selLevel === 'red' ? 'text-red-700' : 'text-amber-700'}`}>
          {selLevel === 'red' ? 'Full day' : 'Busy day'}: {kinds.map((k) => `${LOAD_LABELS[k]} ${sel[k]} job${sel[k] === 1 ? '' : 's'}`).join(', ')}. You can still choose it.
        </span>
      )}
    </div>
  )
}
