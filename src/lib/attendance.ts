// Phase 3: Smart Attendance types and the day rules (present / late / absent / leave / off).
// The database (migration 0007) checks and stores punches; this file works out the daily status from
// them, for both backends, so the rules live in one place.
//
// Confirmed by the Owner (21 Dec 2026): late = after start + grace (default 10 min); absent = working day with
// no clock-in, no approved leave and not a public holiday; overtime is shown as extra time only.
// Working hours: WORK_HOURS / BREAK in schedule.ts (Sun–Thu 9–6, break 1–2, Sat 9–1, Friday closed).

import { BREAK, WORK_HOURS } from './schedule'

export interface AttendanceSettings {
  gps_required: boolean
  office_lat: number | null
  office_lng: number | null
  radius_m: number
  max_accuracy_m: number
  qr_required: boolean
  qr_active: boolean
  qr_created_at: string | null
  site_checkin_enabled: boolean
  late_grace_min: number
  location_retention_days: number
}

export const DEFAULT_ATTENDANCE_SETTINGS: AttendanceSettings = {
  gps_required: true,
  office_lat: null,
  office_lng: null,
  radius_m: 50,
  max_accuracy_m: 100,
  qr_required: false,
  qr_active: false,
  qr_created_at: null,
  site_checkin_enabled: true,
  late_grace_min: 10,
  location_retention_days: 90,
}

export type PunchKind = 'in' | 'out'
export type PunchMethod = 'gps' | 'gps_qr' | 'qr' | 'none' | 'manual' | 'correction'
export const METHOD_LABELS: Record<PunchMethod, string> = {
  gps: 'GPS',
  gps_qr: 'GPS + QR',
  qr: 'QR',
  none: 'No check',
  manual: 'Manual (approved)',
  correction: 'Owner correction',
}
export const isVerified = (m: PunchMethod) => m === 'gps' || m === 'gps_qr' || m === 'qr'

export interface Punch {
  id: string
  user_id: string
  work_date: string
  kind: PunchKind
  at: string
  method: PunchMethod
  lat: number | null
  lng: number | null
  accuracy_m: number | null
  distance_m: number | null
  note: string
  replaces: string | null
  voided_at: string | null
  void_reason: string | null
}

export interface GeoReading {
  lat: number
  lng: number
  accuracy: number
}

export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

export interface AttendanceRequest {
  id: string
  user_id: string
  user_name: string
  work_date: string
  kind: PunchKind
  requested_at: string
  reason: string
  status: RequestStatus
  decision_note: string
  decided_at: string | null
  created_at: string
}

// The company's four leave types (Owner, 21 Dec 2026). Annual and medical are paid; emergency and unpaid are not.
export const LEAVE_TYPES = { annual: 'Annual leave (paid)', medical: 'Medical leave (paid)', emergency: 'Emergency leave (unpaid)', unpaid: 'Unpaid leave' } as const
export type LeaveType = keyof typeof LEAVE_TYPES
export const LEAVE_PAID: Record<LeaveType, boolean> = { annual: true, medical: true, emergency: false, unpaid: false }
/** Unpaid leave days count towards the suggested salary deduction. */
export const isUnpaidLeave = (t: string) => t in LEAVE_PAID && !LEAVE_PAID[t as LeaveType]

export interface LeaveRequest {
  id: string
  user_id: string
  user_name: string
  leave_type: LeaveType
  start_date: string
  end_date: string
  reason: string
  status: RequestStatus
  decision_note: string
  decided_at: string | null
  created_at: string
}

export interface SiteCheckin {
  id: string
  user_id: string
  user_name: string
  order_id: string
  order_no: string
  work_date: string
  kind: PunchKind
  at: string
  distance_m: number | null
}

export interface DateRange {
  from: string
  to: string
  userId?: string
}

// ---------- time helpers (Malaysia is UTC+8 all year) ----------
const KL = 8 * 3600_000
export const klDay = (d: Date | string = new Date()) => new Date(new Date(d).getTime() + KL).toISOString().slice(0, 10)
export const klTime = (iso: string) => new Date(new Date(iso).getTime() + KL).toISOString().slice(11, 16)
export const klIso = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+08:00`).toISOString()
export const addDays = (day: string, n: number) => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10)
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d)
  return out
}
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/** Great-circle distance in metres (same formula as distance_m() in SQL). */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = (x: number) => (x * Math.PI) / 180
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.sqrt(a))
}

/** Same checks and error codes as clock_punch() / site_check() in SQL. */
export function checkLocation(
  target: { lat: number | null; lng: number | null; radius_m: number },
  maxAccuracy: number,
  g: GeoReading | null,
  what: 'office' | 'site' = 'office',
): { distance: number } | string {
  if (!g) return 'LOCATION_REQUIRED: Location is needed to clock in or out'
  if (target.lat == null || target.lng == null)
    return what === 'office' ? 'OFFICE_NOT_SET: The Owner has not set the office location yet' : 'SITE_NOT_SET: The site location has not been set for this job'
  if (g.accuracy > maxAccuracy) return `GPS_INACCURATE: Location accuracy is ${Math.round(g.accuracy)} m (needs ${maxAccuracy} m or better)`
  const distance = Math.round(distanceM(g.lat, g.lng, target.lat, target.lng) * 10) / 10
  if (distance > target.radius_m) return `OUTSIDE_GEOFENCE: You are about ${Math.round(distance)} m from the ${what} (allowed ${target.radius_m} m)`
  return { distance }
}

/** Friendly text for a server error, and whether Retry / Manual request make sense. */
export function explainPunchError(message: string): { code: string; text: string; retry: boolean; manual: boolean } {
  const code = /^([A-Z_]+):/.exec(message)?.[1] ?? ''
  const text = message.replace(/^[A-Z_]+:\s*/, '')
  const tips: Record<string, string> = {
    GPS_INACCURATE: ' Move near a window or outside, wait a few seconds, then try again.',
    OUTSIDE_GEOFENCE: ' If you are at the office, wait for a better GPS reading and try again. If you are working elsewhere, send a manual request.',
    LOCATION_DENIED: '',
  }
  return {
    code,
    text: text + (tips[code] ?? ''),
    retry: ['GPS_INACCURATE', 'OUTSIDE_GEOFENCE', 'LOCATION_REQUIRED', 'LOCATION_TIMEOUT', 'NETWORK', 'QR_INVALID', 'QR_REQUIRED', 'SITE_NOT_SET'].includes(code) || !code,
    manual: !['ALREADY_IN', 'ALREADY_OUT'].includes(code),
  }
}

// ---------- schedule ----------
export interface DaySchedule {
  start: string
  end: string
  minutes: number // scheduled working minutes, break excluded
}

/** null = not a working day (Friday) or a public holiday. */
export function scheduleFor(day: string, closedDates: string[]): DaySchedule | null {
  if (closedDates.includes(day)) return null
  const wh = WORK_HOURS[new Date(`${day}T00:00:00Z`).getUTCDay()]
  if (!wh) return null
  return { start: wh[0], end: wh[1], minutes: workedBetween(wh[0], wh[1]) }
}

/** Minutes between two HH:MM times, without the 1pm–2pm break. */
export function workedBetween(a: string, b: string): number {
  const s = toMin(a)
  const e = toMin(b)
  if (e <= s) return 0
  const overlap = Math.max(0, Math.min(e, toMin(BREAK[1])) - Math.max(s, toMin(BREAK[0])))
  return e - s - overlap
}

export type DayStatus = 'present' | 'late' | 'absent' | 'on_leave' | 'holiday' | 'off' | 'not_in_yet' | 'upcoming' | 'worked_off_day'
export const DAY_STATUS_LABELS: Record<DayStatus, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  on_leave: 'On leave',
  holiday: 'Public holiday',
  off: 'Off day',
  not_in_yet: 'Not clocked in yet',
  upcoming: '–',
  worked_off_day: 'Worked (off day)',
}
export const DAY_STATUS_TONE: Record<DayStatus, 'green' | 'yellow' | 'red' | 'zinc'> = {
  present: 'green',
  late: 'yellow',
  absent: 'red',
  on_leave: 'zinc',
  holiday: 'zinc',
  off: 'zinc',
  not_in_yet: 'zinc',
  upcoming: 'zinc',
  worked_off_day: 'green',
}

export interface DayRow {
  user_id: string
  day: string
  status: DayStatus
  schedule: DaySchedule | null
  in: Punch | null
  out: Punch | null
  late_min: number
  worked_min: number | null // null while still clocked in or no punches
  extra_min: number // time beyond the schedule (shown only, never paid automatically)
  leave: LeaveRequest | null
  verified: boolean // both punches checked by GPS/QR
}

export function dayRow(
  userId: string,
  day: string,
  punches: Punch[],
  leaves: LeaveRequest[],
  s: Pick<AttendanceSettings, 'late_grace_min'>,
  closedDates: string[],
  now = new Date(),
): DayRow {
  const valid = punches.filter((p) => p.user_id === userId && p.work_date === day && !p.voided_at)
  const pin = valid.find((p) => p.kind === 'in') ?? null
  const pout = valid.find((p) => p.kind === 'out') ?? null
  const schedule = scheduleFor(day, closedDates)
  const leave = leaves.find((l) => l.user_id === userId && l.status === 'approved' && l.start_date <= day && l.end_date >= day) ?? null
  const today = klDay(now)
  const nowMin = toMin(klTime(now.toISOString()))

  const worked_min = pin && pout ? workedBetween(klTime(pin.at), klTime(pout.at)) : null
  let late_min = 0
  let status: DayStatus
  if (pin) {
    if (!schedule) status = 'worked_off_day'
    else {
      late_min = Math.max(0, toMin(klTime(pin.at)) - toMin(schedule.start))
      status = late_min > s.late_grace_min ? 'late' : 'present'
      if (status === 'present') late_min = 0
    }
  } else if (leave) status = 'on_leave'
  else if (!schedule) status = closedDates.includes(day) ? 'holiday' : 'off'
  else if (day > today) status = 'upcoming'
  else if (day === today && nowMin < toMin(schedule.end)) status = 'not_in_yet'
  else status = 'absent'

  const extra_min = worked_min == null ? 0 : Math.max(0, worked_min - (schedule?.minutes ?? 0))
  const verified = !!pin && isVerifiedPunch(pin) && (!pout || isVerifiedPunch(pout))
  return { user_id: userId, day, status, schedule, in: pin, out: pout, late_min, worked_min, extra_min, leave, verified }
}
const isVerifiedPunch = (p: Punch) => isVerified(p.method)

export interface MonthSummary {
  user_id: string
  working_days: number
  present: number
  late: number
  absent: number
  on_leave: number
  worked_min: number
  extra_min: number
  unverified: number
}

export function summarise(rows: DayRow[]): MonthSummary[] {
  const by = new Map<string, MonthSummary>()
  for (const r of rows) {
    const m = by.get(r.user_id) ?? { user_id: r.user_id, working_days: 0, present: 0, late: 0, absent: 0, on_leave: 0, worked_min: 0, extra_min: 0, unverified: 0 }
    if (r.schedule) m.working_days++
    if (r.status === 'present' || r.status === 'worked_off_day') m.present++
    if (r.status === 'late') {
      m.present++
      m.late++
    }
    if (r.status === 'absent') m.absent++
    if (r.status === 'on_leave') m.on_leave++
    m.worked_min += r.worked_min ?? 0
    m.extra_min += r.extra_min
    if (r.in && !r.verified) m.unverified++
    by.set(r.user_id, m)
  }
  return [...by.values()]
}

/** First day attendance is counted for a person (the day their account was created). */
export const trackedFrom = (p: { created_at?: string }) => (p.created_at ? klDay(p.created_at) : '0000-00-00')

export const hoursText = (min: number) => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`

/** Days of leave in a range that fall on working days (Fridays and public holidays are not counted). */
export function leaveWorkingDays(l: Pick<LeaveRequest, 'start_date' | 'end_date'>, closedDates: string[]): number {
  return daysBetween(l.start_date, l.end_date).filter((d) => scheduleFor(d, closedDates)).length
}

export function toCsv(rows: (string | number | null)[][]): string {
  return rows.map((r) => r.map((c) => {
    const v = c == null ? '' : String(c)
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
  }).join(',')).join('\n')
}
