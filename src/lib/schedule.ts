// Schedule calendar: working hours, closed days and busy-day colours for date pickers.
// Working hours come from the Owner (Dec 2026): 9am–6pm, break 1pm–2pm,
// Friday closed, Saturday half day. Change them here if the business hours change.

export interface ScheduleSettings {
  printing_yellow: number
  printing_red: number
  operating_yellow: number
  operating_red: number
  installation_yellow: number
  installation_red: number
  /** Public holidays and other closed days, 'YYYY-MM-DD' (Malaysia). */
  closed_dates: string[]
}

export const DEFAULT_SCHEDULE_SETTINGS: ScheduleSettings = {
  printing_yellow: 4,
  printing_red: 11,
  operating_yellow: 3, // Owner gave red only (5); yellow is a guess
  operating_red: 5,
  installation_yellow: 2,
  installation_red: 3,
  closed_dates: [],
}

export interface DayLoad {
  day: string // 'YYYY-MM-DD'
  printing: number
  operating: number
  installation: number
}

export type LoadKind = 'printing' | 'operating' | 'installation'
export type LoadLevel = 'green' | 'yellow' | 'red'
export const LOAD_LABELS: Record<LoadKind, string> = { printing: 'Printing', operating: 'Operating', installation: 'Installation' }

/** Working hours per weekday (0 = Sunday). null = closed. */
export const WORK_HOURS: Record<number, [string, string] | null> = {
  0: ['09:00', '18:00'],
  1: ['09:00', '18:00'],
  2: ['09:00', '18:00'],
  3: ['09:00', '18:00'],
  4: ['09:00', '18:00'],
  5: null, // Friday: closed
  6: ['09:00', '13:00'], // Saturday: half day
}
export const BREAK: [string, string] = ['13:00', '14:00']
export const SLOT_MINUTES = 30

export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()

export function closedReason(day: string, s: Pick<ScheduleSettings, 'closed_dates'>): string | null {
  if (s.closed_dates.includes(day)) return 'Holiday'
  if (!WORK_HOURS[weekday(day)]) return 'Closed'
  return null
}

/** Why a day cannot be picked, or null. Same rule everywhere: Friday and public holidays are closed. */
export function blockedReason(day: string, closedDates: string[], min?: string, max?: string, allowClosed = false): string | null {
  if (min && day < min) return 'Too early'
  if (max && day > max) return 'Too late'
  if (allowClosed) return null
  const r = closedReason(day, { closed_dates: closedDates })
  return r === 'Holiday' ? 'Public holiday' : r ? 'Friday (closed)' : null
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/** Times staff can pick on a day: every 30 minutes in working hours, skipping the lunch break. */
export function timeSlots(day: string): string[] {
  const h = WORK_HOURS[weekday(day)]
  if (!h) return []
  const out: string[] = []
  for (let m = toMin(h[0]); m <= toMin(h[1]); m += SLOT_MINUTES) {
    if (m >= toMin(BREAK[0]) && m < toMin(BREAK[1]) && m !== toMin(h[1])) continue
    out.push(toTime(m))
  }
  return out
}

export function loadLevel(kind: LoadKind, n: number, s: ScheduleSettings): LoadLevel {
  if (n >= s[`${kind}_red`]) return 'red'
  if (n >= s[`${kind}_yellow`]) return 'yellow'
  return 'green'
}

const RANK: Record<LoadLevel, number> = { green: 0, yellow: 1, red: 2 }
export function worstLevel(levels: LoadLevel[]): LoadLevel {
  return levels.reduce<LoadLevel>((a, b) => (RANK[b] > RANK[a] ? b : a), 'green')
}

/** Malaysia calendar day of an ISO time. */
export const klDay = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 10)

/** Same counting as get_schedule_load in SQL; used by the demo backend. */
export function countLoad(
  days: string[],
  orders: { id: string; status: string; deadline: string | null; needs_installation: boolean }[],
  steps: { order_id: string; step: string; done_at: string | null }[],
  installs: { order_id: string; scheduled_at: string | null }[],
  exclude?: string | null,
): DayLoad[] {
  const map = new Map(days.map((d) => [d, { day: d, printing: 0, operating: 0, installation: 0 }]))
  for (const o of orders) {
    if (o.id === exclude || !o.deadline || ['completed', 'cancelled'].includes(o.status)) continue
    const row = map.get(klDay(o.deadline))
    if (!row) continue
    const open = steps.filter((s) => s.order_id === o.id && !s.done_at)
    if (open.some((s) => s.step === 'printing')) row.printing++
    if (open.some((s) => s.step !== 'printing')) row.operating++
  }
  for (const i of installs) {
    const o = orders.find((x) => x.id === i.order_id)
    if (!o || o.id === exclude || !i.scheduled_at || !o.needs_installation || o.status === 'cancelled') continue
    const row = map.get(klDay(i.scheduled_at))
    if (row) row.installation++
  }
  return [...map.values()]
}

export function validateScheduleSettings(s: ScheduleSettings): string | null {
  for (const k of ['printing', 'operating', 'installation'] as const) {
    const y = s[`${k}_yellow`]
    const r = s[`${k}_red`]
    if (!Number.isInteger(y) || !Number.isInteger(r) || y < 1 || r <= y) return `${LOAD_LABELS[k]}: yellow must be at least 1 and red must be higher than yellow`
  }
  return null
}
