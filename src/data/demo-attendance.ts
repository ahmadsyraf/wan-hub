// DEMO backend for Phase 3 (Staff, Smart Attendance, Leave, Site check-in). Same rules as SQL migration 0007.
// MOCK data only. Not secure: see demo.ts.

import {
  addDays,
  checkLocation,
  DEFAULT_ATTENDANCE_SETTINGS,
  klDay,
  klIso,
  scheduleFor,
  type AttendanceRequest,
  type AttendanceSettings,
  type DateRange,
  type GeoReading,
  type LeaveRequest,
  type LeaveType,
  type Punch,
  type PunchKind,
  type PunchMethod,
  type SiteCheckin,
} from '../lib/attendance'
import { ApiError, type AttendanceApi } from './contract'
import type { DemoApi, DemoDb } from './demo'

type StoredRequest = Omit<AttendanceRequest, 'user_name'> & { decided_by: string | null; punch_id: string | null }
type StoredLeave = Omit<LeaveRequest, 'user_name'> & { decided_by: string | null }
type StoredSite = Omit<SiteCheckin, 'user_name' | 'order_no'> & { lat: number | null; lng: number | null; accuracy_m: number | null }

export interface AttendanceTables {
  attendance_settings: AttendanceSettings & { qr_token: string | null }
  punches: (Punch & { voided_by: string | null; created_by: string })[]
  attendance_requests: StoredRequest[]
  leave_requests: StoredLeave[]
  site_checkins: StoredSite[]
}

const now = () => new Date().toISOString()
const uid = () => crypto.randomUUID()
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const randomHex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('')
const nameOf = (db: DemoDb, id: string) => db.users.find((u) => u.id === id)?.full_name ?? 'Unknown'

function owner(this: DemoApi, what = 'do this') {
  const c = this.ctx()
  if (c.me.role !== 'owner') throw new ApiError(`Only the Owner can ${what}`)
  return c
}

export const demoAttendance: AttendanceApi & ThisType<DemoApi> = {
  async getAttendanceSettings(this: DemoApi) {
    const { db } = this.ctx()
    const { qr_token, ...s } = db.attendance_settings
    return { ...clone(s), qr_active: !!qr_token }
  },

  async saveAttendanceSettings(this: DemoApi, s: AttendanceSettings) {
    const { db, me } = owner.call(this, 'change attendance settings')
    const cur = db.attendance_settings
    if (s.radius_m < 10 || s.radius_m > 1000) throw new ApiError('Radius must be 10 to 1000 m')
    if (s.max_accuracy_m < 10 || s.max_accuracy_m > 1000) throw new ApiError('Accuracy limit must be 10 to 1000 m')
    if (s.late_grace_min < 0 || s.late_grace_min > 120) throw new ApiError('Grace must be 0 to 120 minutes')
    if (s.location_retention_days < 7 || s.location_retention_days > 730) throw new ApiError('Retention must be 7 to 730 days')
    if (s.qr_required && !cur.qr_token) throw new ApiError('Generate an office QR code before making it required')
    const before = clone(cur)
    Object.assign(cur, {
      gps_required: s.gps_required, office_lat: s.office_lat, office_lng: s.office_lng, radius_m: s.radius_m, max_accuracy_m: s.max_accuracy_m,
      qr_required: s.qr_required, site_checkin_enabled: s.site_checkin_enabled, late_grace_min: s.late_grace_min, location_retention_days: s.location_retention_days,
    })
    this.audit(db, me, 'UPDATE', 'attendance_settings', '1', before, cur)
    this.save(db)
  },

  async generateOfficeQr(this: DemoApi) {
    const { db, me } = owner.call(this, 'manage the office QR')
    db.attendance_settings.qr_token = `WANHUB-ATT:${randomHex(18)}`
    db.attendance_settings.qr_created_at = now()
    this.audit(db, me, 'UPDATE', 'attendance_settings', '1', null, { qr: 'replaced' })
    this.save(db)
    return db.attendance_settings.qr_token
  },

  async getOfficeQr(this: DemoApi) {
    const { db } = owner.call(this, 'manage the office QR')
    return db.attendance_settings.qr_token
  },

  async revokeOfficeQr(this: DemoApi) {
    const { db, me } = owner.call(this, 'manage the office QR')
    Object.assign(db.attendance_settings, { qr_token: null, qr_created_at: null, qr_required: false })
    this.audit(db, me, 'UPDATE', 'attendance_settings', '1', null, { qr: 'revoked' })
    this.save(db)
  },

  async clockPunch(this: DemoApi, kind: PunchKind, g: GeoReading | null, qr: string | null) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError('NETWORK: No connection. Nothing was saved; try again when online.')
    const { db, me } = this.ctx()
    const s = db.attendance_settings
    const d = klDay()
    const mine = db.punches.filter((p) => p.user_id === me.id && p.work_date === d && !p.voided_at)
    if (kind === 'in' && mine.some((p) => p.kind === 'in')) throw new ApiError('ALREADY_IN: You have already clocked in today')
    if (kind === 'out' && !mine.some((p) => p.kind === 'in')) throw new ApiError('NOT_IN: Clock in first (or send a manual request if you forgot)')
    if (kind === 'out' && mine.some((p) => p.kind === 'out')) throw new ApiError('ALREADY_OUT: You have already clocked out today')
    let distance: number | null = null
    if (s.gps_required) {
      const r = checkLocation({ lat: s.office_lat, lng: s.office_lng, radius_m: s.radius_m }, s.max_accuracy_m, g)
      if (typeof r === 'string') throw new ApiError(r)
      distance = r.distance
    }
    let qrOk = false
    if (s.qr_required) {
      if (!qr) throw new ApiError('QR_REQUIRED: Scan the office QR code')
      if (!s.qr_token || qr !== s.qr_token) throw new ApiError('QR_INVALID: This is not the current office QR code')
      qrOk = true
    }
    const method: PunchMethod = s.gps_required && qrOk ? 'gps_qr' : s.gps_required ? 'gps' : qrOk ? 'qr' : 'none'
    const p = {
      id: uid(), user_id: me.id, work_date: d, kind, at: now(), method, lat: g?.lat ?? null, lng: g?.lng ?? null, accuracy_m: g?.accuracy ?? null,
      distance_m: distance, note: '', replaces: null, voided_at: null, void_reason: null, voided_by: null, created_by: me.id,
    }
    db.punches.push(p)
    this.save(db)
    return { at: p.at, method, distance_m: distance }
  },

  async listPunches(this: DemoApi, r: DateRange) {
    const { db, me } = this.ctx()
    const all = me.role === 'owner'
    return clone(
      db.punches
        .filter((p) => (all ? !r.userId || p.user_id === r.userId : p.user_id === me.id))
        .filter((p) => p.work_date >= r.from && p.work_date <= r.to)
        .sort((a, b) => a.at.localeCompare(b.at)),
    ).map(({ voided_by: _v, created_by: _c, ...p }) => {
      void _v
      void _c
      return p
    })
  },

  async requestAttendance(this: DemoApi, kind: PunchKind, day: string, time: string, reason: string) {
    const { db, me } = this.ctx()
    if (!reason.trim()) throw new ApiError('Please give a reason')
    const today = klDay()
    if (day > today || day < addDays(today, -31)) throw new ApiError('Requests are for today or the last 31 days')
    if (!/^\d{2}:\d{2}$/.test(time)) throw new ApiError('Enter a time')
    if (db.attendance_requests.some((x) => x.user_id === me.id && x.work_date === day && x.kind === kind && x.status === 'pending')) throw new ApiError('You already have a pending request for this')
    const r: StoredRequest = { id: uid(), user_id: me.id, work_date: day, kind, requested_at: klIso(day, time), reason: reason.trim(), status: 'pending', decision_note: '', decided_at: null, decided_by: null, punch_id: null, created_at: now() }
    db.attendance_requests.push(r)
    this.audit(db, me, 'INSERT', 'attendance_requests', r.id, null, r)
    this.save(db)
  },

  async cancelAttendanceRequest(this: DemoApi, id: string) {
    const { db, me } = this.ctx()
    const r = db.attendance_requests.find((x) => x.id === id && x.user_id === me.id && x.status === 'pending')
    if (!r) throw new ApiError('Request not found or already decided')
    r.status = 'cancelled'
    this.save(db)
  },

  async listAttendanceRequests(this: DemoApi, onlyPending = false) {
    const { db, me } = this.ctx()
    return db.attendance_requests
      .filter((r) => (me.role === 'owner' || r.user_id === me.id) && (!onlyPending || r.status === 'pending'))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(({ decided_by: _d, punch_id: _p, ...r }) => {
        void _d
        void _p
        return { ...r, user_name: nameOf(db, r.user_id) }
      })
  },

  async decideAttendanceRequest(this: DemoApi, id: string, approve: boolean, note: string) {
    const { db, me } = owner.call(this, 'approve attendance requests')
    const r = db.attendance_requests.find((x) => x.id === id && x.status === 'pending')
    if (!r) throw new ApiError('Request not found or already decided')
    const before = clone(r)
    if (approve) {
      for (const p of db.punches) if (p.user_id === r.user_id && p.work_date === r.work_date && p.kind === r.kind && !p.voided_at) Object.assign(p, { voided_at: now(), voided_by: me.id, void_reason: 'Replaced by approved request' })
      const p = { id: uid(), user_id: r.user_id, work_date: r.work_date, kind: r.kind, at: r.requested_at, method: 'manual' as const, lat: null, lng: null, accuracy_m: null, distance_m: null, note: r.reason, replaces: null, voided_at: null, void_reason: null, voided_by: null, created_by: me.id }
      db.punches.push(p)
      r.punch_id = p.id
    }
    Object.assign(r, { status: approve ? 'approved' : 'rejected', decided_by: me.id, decided_at: now(), decision_note: note.trim() })
    this.audit(db, me, 'UPDATE', 'attendance_requests', r.id, before, r)
    this.save(db)
  },

  async correctAttendance(this: DemoApi, userId: string, day: string, kind: PunchKind, time: string | null, reason: string) {
    const { db, me } = owner.call(this, 'correct attendance')
    if (!reason.trim()) throw new ApiError('A reason is required for a correction')
    const old = db.punches.find((p) => p.user_id === userId && p.work_date === day && p.kind === kind && !p.voided_at)
    if (old) Object.assign(old, { voided_at: now(), voided_by: me.id, void_reason: reason.trim() })
    if (time) {
      db.punches.push({ id: uid(), user_id: userId, work_date: day, kind, at: klIso(day, time), method: 'correction', lat: null, lng: null, accuracy_m: null, distance_m: null, note: reason.trim(), replaces: old?.id ?? null, voided_at: null, void_reason: null, voided_by: null, created_by: me.id })
    } else if (!old) throw new ApiError('Nothing to remove')
    this.audit(db, me, 'UPDATE', 'attendance_punches', `${userId}/${day}/${kind}`, old ? { at: old.at, method: old.method } : null, { at: time ? klIso(day, time) : null, reason })
    this.save(db)
  },

  async requestLeave(this: DemoApi, type: LeaveType, from: string, to: string, reason: string) {
    const { db, me } = this.ctx()
    if (!from || !to) throw new ApiError('Choose the dates')
    if (to < from) throw new ApiError('End date is before start date')
    if (db.leave_requests.some((l) => l.user_id === me.id && ['pending', 'approved'].includes(l.status) && l.start_date <= to && l.end_date >= from)) throw new ApiError('You already have leave on some of these days')
    const l: StoredLeave = { id: uid(), user_id: me.id, leave_type: type, start_date: from, end_date: to, reason: reason.trim(), status: 'pending', decided_by: null, decided_at: null, decision_note: '', created_at: now() }
    db.leave_requests.push(l)
    this.audit(db, me, 'INSERT', 'leave_requests', l.id, null, l)
    this.save(db)
  },

  async cancelLeave(this: DemoApi, id: string) {
    const { db, me } = this.ctx()
    const l = db.leave_requests.find((x) => x.id === id && x.user_id === me.id && (x.status === 'pending' || (x.status === 'approved' && x.start_date > klDay())))
    if (!l) throw new ApiError('This leave cannot be cancelled')
    l.status = 'cancelled'
    this.save(db)
  },

  async listLeave(this: DemoApi, r: Partial<DateRange> & { onlyPending?: boolean } = {}) {
    const { db, me } = this.ctx()
    const all = me.role === 'owner'
    return db.leave_requests
      .filter((l) => (all ? !r.userId || l.user_id === r.userId : l.user_id === me.id))
      .filter((l) => (!r.from || l.end_date >= r.from) && (!r.to || l.start_date <= r.to) && (!r.onlyPending || l.status === 'pending'))
      .sort((a, b) => b.start_date.localeCompare(a.start_date))
      .map(({ decided_by: _d, ...l }) => {
        void _d
        return { ...l, user_name: nameOf(db, l.user_id) }
      })
  },

  async decideLeave(this: DemoApi, id: string, approve: boolean, note: string) {
    const { db, me } = owner.call(this, 'approve leave')
    const l = db.leave_requests.find((x) => x.id === id && x.status === 'pending')
    if (!l) throw new ApiError('Leave request not found or already decided')
    const before = clone(l)
    Object.assign(l, { status: approve ? 'approved' : 'rejected', decided_by: me.id, decided_at: now(), decision_note: note.trim() })
    this.audit(db, me, 'UPDATE', 'leave_requests', l.id, before, l)
    this.save(db)
  },

  async siteCheck(this: DemoApi, orderId: string, kind: PunchKind, g: GeoReading | null) {
    const { db, me, perms } = this.ctx()
    const s = db.attendance_settings
    if (!s.site_checkin_enabled) throw new ApiError('Site check-in is turned off')
    const o = this.getVisible(db, me, perms, orderId)
    if (!db.assignments.some((a) => a.order_id === orderId && a.user_id === me.id && a.job_type === 'installation')) throw new ApiError('You are not assigned to this installation')
    const inst = db.installation.find((i) => i.order_id === orderId)
    const r = checkLocation({ lat: inst?.site_lat ?? null, lng: inst?.site_lng ?? null, radius_m: inst?.site_radius_m ?? 50 }, s.max_accuracy_m, g, 'site')
    if (typeof r === 'string') throw new ApiError(r)
    const d = klDay()
    const last = db.site_checkins.filter((c) => c.user_id === me.id && c.order_id === orderId && c.work_date === d).sort((a, b) => a.at.localeCompare(b.at)).at(-1)
    if (kind === 'in' && last?.kind === 'in') throw new ApiError('ALREADY_IN: Already checked in at this site')
    if (kind === 'out' && (last?.kind ?? 'out') === 'out') throw new ApiError('NOT_IN: Check in at the site first')
    db.site_checkins.push({ id: uid(), user_id: me.id, order_id: orderId, work_date: d, kind, at: now(), lat: g!.lat, lng: g!.lng, accuracy_m: g!.accuracy, distance_m: r.distance })
    this.event(db, me, orderId, { kind: 'update', note: kind === 'in' ? 'Checked in at site' : 'Checked out from site' })
    this.touch(o)
    this.save(db)
    return { distance_m: r.distance }
  },

  async listSiteCheckins(this: DemoApi, r: Partial<DateRange> & { orderId?: string } = {}) {
    const { db, me, perms } = this.ctx()
    const mgr = me.role === 'owner' || perms.installation === 'manage' || perms.installation === 'full'
    return db.site_checkins
      .filter((c) => c.user_id === me.id || me.role === 'owner' || (mgr && this.canSee(db, me, perms, db.orders.find((o) => o.id === c.order_id)!)))
      .filter((c) => (!r.orderId || c.order_id === r.orderId) && (!r.userId || c.user_id === r.userId) && (!r.from || c.work_date >= r.from) && (!r.to || c.work_date <= r.to))
      .sort((a, b) => b.at.localeCompare(a.at))
      .map(({ lat: _a, lng: _b, accuracy_m: _c, ...c }) => {
        void _a
        void _b
        void _c
        return { ...c, user_name: nameOf(db, c.user_id), order_no: db.orders.find((o) => o.id === c.order_id)?.order_no ?? '' }
      })
  },

  async purgeOldLocations(this: DemoApi) {
    const { db } = owner.call(this)
    const cut = new Date(Date.now() - db.attendance_settings.location_retention_days * 86_400_000).toISOString()
    let n = 0
    for (const p of [...db.punches, ...db.site_checkins])
      if (p.at < cut && p.lat != null) {
        p.lat = null
        p.lng = null
        n++
      }
    this.save(db)
    return n
  },
}

// ---------- MOCK seed ----------
export const MOCK_OFFICE = { lat: 3.1478, lng: 101.6953 } // invented point for the demo, not the real office

export function seedAttendance(db: Pick<DemoDb, 'installation' | 'schedule_settings'>): AttendanceTables {
  const t: AttendanceTables = {
    attendance_settings: { ...clone(DEFAULT_ATTENDANCE_SETTINGS), office_lat: MOCK_OFFICE.lat, office_lng: MOCK_OFFICE.lng, qr_token: null },
    punches: [],
    attendance_requests: [],
    leave_requests: [],
    site_checkins: [],
  }
  const today = klDay()
  const nowIso = now()
  const near = (i: number) => ({ lat: MOCK_OFFICE.lat + ((i % 5) - 2) * 0.00005, lng: MOCK_OFFICE.lng + ((i % 3) - 1) * 0.00005, accuracy_m: 8 + (i % 4) * 5 })
  const staff: [string, string, string, number][] = [
    // user, usual in, usual out, every Nth day late
    ['u-admin', '08:52', '18:03', 0],
    ['u-designer', '08:58', '18:00', 4],
    ['u-prod1', '08:55', '18:10', 0],
    ['u-prod2', '09:01', '18:05', 3],
  ]
  const leaveDays = new Set([addDays(today, -2), addDays(today, -3)]) // u-prod1 on leave
  let i = 0
  for (let back = 59; back >= 0; back--) {
    const day = addDays(today, -back)
    const sch = scheduleFor(day, db.schedule_settings.closed_dates)
    if (!sch) continue
    for (const [user, tin, tout, lateEvery] of staff) {
      i++
      if (user === 'u-prod1' && leaveDays.has(day)) continue
      if (user === 'u-designer' && back === 6) continue // one absence
      const inT = lateEvery && back % lateEvery === 1 ? '09:24' : tin
      const outT = sch.end === '13:00' ? '13:05' : tout
      const inAt = klIso(day, inT)
      if (inAt > nowIso) continue
      t.punches.push({ id: `p-${i}-in`, user_id: user, work_date: day, kind: 'in', at: inAt, method: 'gps', ...near(i), distance_m: 6 + (i % 7) * 4, note: '', replaces: null, voided_at: null, void_reason: null, voided_by: null, created_by: user })
      const outAt = klIso(day, outT)
      if (outAt > nowIso) continue
      if (user === 'u-prod2' && back === 1) continue // forgot to clock out: has a pending request below
      t.punches.push({ id: `p-${i}-out`, user_id: user, work_date: day, kind: 'out', at: outAt, method: 'gps', ...near(i + 1), distance_m: 5 + (i % 6) * 5, note: '', replaces: null, voided_at: null, void_reason: null, voided_by: null, created_by: user })
    }
  }
  // MOCK overtime: u-prod2 worked the latest Friday (rest day), 9:00 am to 3:30 pm.
  for (let back = 1; back <= 7; back++) {
    const day = addDays(today, -back)
    if (new Date(`${day}T00:00:00Z`).getUTCDay() !== 5) continue
    const at = (t: string) => klIso(day, t)
    t.punches.push(
      { id: 'p-fri-in', user_id: 'u-prod2', work_date: day, kind: 'in', at: at('09:00'), method: 'gps', ...near(1), distance_m: 9, note: 'MOCK rush job', replaces: null, voided_at: null, void_reason: null, voided_by: null, created_by: 'u-prod2' },
      { id: 'p-fri-out', user_id: 'u-prod2', work_date: day, kind: 'out', at: at('15:30'), method: 'gps', ...near(2), distance_m: 12, note: '', replaces: null, voided_at: null, void_reason: null, voided_by: null, created_by: 'u-prod2' },
    )
    break
  }
  const yesterday = addDays(today, -1)
  if (scheduleFor(yesterday, db.schedule_settings.closed_dates))
    t.attendance_requests.push({ id: 'ar-1', user_id: 'u-prod2', work_date: yesterday, kind: 'out', requested_at: klIso(yesterday, '18:00'), reason: 'MOCK: forgot to clock out, left with the installation team', status: 'pending', decision_note: '', decided_at: null, decided_by: null, punch_id: null, created_at: nowIso })
  t.leave_requests.push(
    { id: 'lv-1', user_id: 'u-prod1', leave_type: 'medical', start_date: addDays(today, -3), end_date: addDays(today, -2), reason: 'MOCK: MC', status: 'approved', decided_by: 'u-owner', decided_at: nowIso, decision_note: '', created_at: nowIso },
    { id: 'lv-2', user_id: 'u-designer', leave_type: 'annual', start_date: addDays(today, 8), end_date: addDays(today, 9), reason: 'MOCK: family event', status: 'pending', decided_by: null, decided_at: null, decision_note: '', created_at: nowIso },
  )
  // Mock site location for the installation job (o-5).
  const inst = db.installation.find((x) => x.order_id === 'o-5')
  if (inst) Object.assign(inst, { site_lat: 3.139, site_lng: 101.6869, site_radius_m: 50 })
  return t
}
