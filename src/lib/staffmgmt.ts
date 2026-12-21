// Staff Management Stage B (migration 0012): working schedules and overtime requests.

export const WEEKDAYS: Record<number, string> = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 7: 'Sun' }

export interface StaffSchedule {
  id: string
  user_id: string
  effective_from: string
  /** ISO weekdays: 1 = Monday ... 7 = Sunday */
  work_days: number[]
  start_time: string
  end_time: string
  note: string
  created_at: string
}

export type OvertimeStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export const OVERTIME_STATUS_LABELS: Record<OvertimeStatus, string> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' }

export interface OvertimeRequest {
  id: string
  user_id: string
  user_name?: string
  work_date: string
  requested_min: number
  reason: string
  status: OvertimeStatus
  approved_min: number | null
  decided_at: string | null
  decision_note: string
  created_at: string
}

/** "Mon, Tue, Wed" or "Mon to Thu" style text. */
export function daysText(days: number[]): string {
  const d = [...days].sort((a, b) => a - b)
  if (d.length === 7) return 'Every day'
  const contiguous = d.length > 2 && d.every((x, i) => i === 0 || x === d[i - 1] + 1)
  return contiguous ? `${WEEKDAYS[d[0]]} to ${WEEKDAYS[d[d.length - 1]]}` : d.map((x) => WEEKDAYS[x]).join(', ')
}

/** The schedule in force on a date (latest one that started on or before it), or null. */
export function scheduleOn(list: StaffSchedule[], day: string): StaffSchedule | null {
  return [...list].filter((s) => s.effective_from <= day).sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0] ?? null
}

export const minutesText = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
