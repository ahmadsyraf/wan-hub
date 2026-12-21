// DEMO copy of Staff Management Stage B (migration 0012). MOCK data in the browser only; SQL is the real thing.

import { klDay } from '../lib/attendance'
import type { OvertimeRequest, StaffSchedule } from '../lib/staffmgmt'
import { ApiError, type StaffMgmtApi } from './contract'
import type { DemoApi, DemoDb } from './demo'

export interface StaffMgmtTables {
  staff_schedules: StaffSchedule[]
  overtime_requests: OvertimeRequest[]
}

const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
const nameOf = (db: DemoDb, id: string) => db.users.find((u) => u.id === id)?.full_name ?? 'Unknown'

/** Adds the 0012 tables to older demo data, like the migration does for a live database. */
export function upgradeStaffMgmt(db: DemoDb): void {
  if (db.staff_schedules) return
  db.staff_schedules = []
  db.overtime_requests = []
}

function daysBack(day: string, n: number) {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() - n * 86400000).toISOString().slice(0, 10)
}

export const demoStaffMgmt: StaffMgmtApi & ThisType<DemoApi> = {
  async listSchedules(this: DemoApi, userId) {
    const { db, me } = this.ctx()
    if (me.role !== 'owner' && userId !== me.id) return []
    return JSON.parse(JSON.stringify(db.staff_schedules.filter((s) => s.user_id === userId).sort((a, b) => b.effective_from.localeCompare(a.effective_from))))
  },
  async setSchedule(this: DemoApi, s) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    if (!s.work_days.length || s.work_days.some((d) => d < 1 || d > 7)) throw new ApiError('Choose at least one working day')
    if (s.end_time <= s.start_time) throw new ApiError('The end time must be after the start time')
    if (db.staff_schedules.some((x) => x.user_id === s.user_id && x.effective_from === s.effective_from))
      throw new ApiError('A schedule already starts on this date. Choose a later date; earlier schedules are kept as history')
    const row: StaffSchedule = { id: uid(), user_id: s.user_id, effective_from: s.effective_from, work_days: [...s.work_days].sort(), start_time: s.start_time, end_time: s.end_time, note: s.note.trim(), created_at: now() }
    db.staff_schedules.push(row)
    this.audit(db, me, 'INSERT', 'staff_schedules', row.id, null, row)
    this.save(db)
  },
  async listOvertime(this: DemoApi, f = {}) {
    const { db, me } = this.ctx()
    const all = me.role === 'owner'
    return JSON.parse(
      JSON.stringify(
        db.overtime_requests
          .filter((r) => (all ? !f.userId || r.user_id === f.userId : r.user_id === me.id) && (!f.status || r.status === f.status))
          .sort((a, b) => b.work_date.localeCompare(a.work_date) || b.created_at.localeCompare(a.created_at))
          .map((r) => ({ ...r, user_name: nameOf(db, r.user_id) })),
      ),
    )
  },
  async requestOvertime(this: DemoApi, workDate, minutes, reason, userId) {
    const { db, me } = this.ctx()
    const today = klDay()
    const target = userId ?? me.id
    if (target !== me.id && me.role !== 'owner') throw new ApiError('Only the Owner can record overtime for someone else')
    const targetRole = db.users.find((u) => u.id === target && u.active)?.role
    if (targetRole !== 'production' && targetRole !== 'designer') throw new ApiError('Overtime is only for Production & Installation and Designer staff')
    if (workDate > today) throw new ApiError('Overtime can only be requested for today or an earlier day')
    if (workDate < daysBack(today, 31) && me.role !== 'owner') throw new ApiError('Too long ago. Ask the Owner to record it')
    if (!reason.trim()) throw new ApiError('Please give a reason')
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > 720) throw new ApiError('Overtime must be between 15 minutes and 12 hours')
    if (db.overtime_requests.some((r) => r.user_id === target && r.work_date === workDate && (r.status === 'pending' || r.status === 'approved')))
      throw new ApiError('There is already an overtime request for this day')
    const row: OvertimeRequest = { id: uid(), user_id: target, work_date: workDate, requested_min: minutes, reason: reason.trim(), status: 'pending', approved_min: null, decided_at: null, decision_note: '', created_at: now() }
    db.overtime_requests.push(row)
    this.audit(db, me, 'INSERT', 'overtime_requests', row.id, null, row)
    this.save(db)
  },
  async cancelOvertime(this: DemoApi, id) {
    const { db, me } = this.ctx()
    const r = db.overtime_requests.find((x) => x.id === id && x.user_id === me.id && x.status === 'pending')
    if (!r) throw new ApiError('Only your own pending request can be cancelled')
    const before = { ...r }
    r.status = 'cancelled'
    this.audit(db, me, 'UPDATE', 'overtime_requests', id, before, r)
    this.save(db)
  },
  async decideOvertime(this: DemoApi, id, approve, minutes, note) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    const r = db.overtime_requests.find((x) => x.id === id && x.status === 'pending')
    if (!r) throw new ApiError('Request not found or already decided')
    const m = minutes ?? r.requested_min
    if (approve && (!Number.isInteger(m) || m < 0 || m > 720)) throw new ApiError('Approved minutes must be between 0 and 720')
    const before = { ...r }
    r.status = approve ? 'approved' : 'rejected'
    r.approved_min = approve ? m : null
    r.decided_at = now()
    r.decision_note = note.trim()
    this.audit(db, me, 'UPDATE', 'overtime_requests', id, before, r)
    this.save(db)
  },
}
