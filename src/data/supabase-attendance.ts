// Supabase backend for Phase 3 (Smart Attendance, Leave, Site check-in). Rules are enforced in SQL
// migration 0007; this file only calls the tables (RLS) and functions. Not yet run against a live project.

import { klIso, type AttendanceRequest, type AttendanceSettings, type DateRange, type GeoReading, type LeaveRequest, type LeaveType, type Punch, type PunchKind, type PunchMethod, type SiteCheckin } from '../lib/attendance'
import { ApiError, type AttendanceApi } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

async function names(api: SupabaseApi) {
  return new Map((await api.listStaffNames()).map((s) => [s.id, s.full_name]))
}

const num = (v: unknown) => (v == null ? null : Number(v))

export const supabaseAttendance: AttendanceApi & ThisType<SupabaseApi> = {
  async getAttendanceSettings(this: SupabaseApi) {
    return check(await this.sb.rpc('get_attendance_settings')) as AttendanceSettings
  },

  async saveAttendanceSettings(this: SupabaseApi, s: AttendanceSettings) {
    check(await this.sb.rpc('save_attendance_settings', { p: s }))
  },

  async generateOfficeQr(this: SupabaseApi) {
    return check(await this.sb.rpc('generate_office_qr')) as string
  },

  async getOfficeQr(this: SupabaseApi) {
    return check(await this.sb.rpc('get_office_qr')) as string | null
  },

  async revokeOfficeQr(this: SupabaseApi) {
    check(await this.sb.rpc('revoke_office_qr'))
  },

  async clockPunch(this: SupabaseApi, kind: PunchKind, g: GeoReading | null, qr: string | null) {
    const res = await this.sb.rpc('clock_punch', { p_kind: kind, p_lat: g?.lat ?? null, p_lng: g?.lng ?? null, p_accuracy: g?.accuracy ?? null, p_qr: qr })
    if (res.error) throw new ApiError(res.error.message.includes('Failed to fetch') ? 'NETWORK: No connection. Nothing was saved; try again when online.' : res.error.message)
    const r = res.data as { at: string; method: PunchMethod; distance_m: number | null }
    return { ...r, distance_m: num(r.distance_m) }
  },

  async listPunches(this: SupabaseApi, r: DateRange) {
    let q = this.sb.from('attendance_punches').select('id, user_id, work_date, kind, at, method, lat, lng, accuracy_m, distance_m, note, replaces, voided_at, void_reason')
      .gte('work_date', r.from).lte('work_date', r.to).order('at')
    if (r.userId) q = q.eq('user_id', r.userId)
    return (check(await q) as Punch[]).map((p) => ({ ...p, accuracy_m: num(p.accuracy_m), distance_m: num(p.distance_m) }))
  },

  async requestAttendance(this: SupabaseApi, kind: PunchKind, day: string, time: string, reason: string) {
    check(await this.sb.rpc('request_attendance', { p_kind: kind, p_date: day, p_at: klIso(day, time), p_reason: reason }))
  },

  async cancelAttendanceRequest(this: SupabaseApi, id: string) {
    check(await this.sb.rpc('cancel_attendance_request', { p_id: id }))
  },

  async listAttendanceRequests(this: SupabaseApi, onlyPending = false) {
    let q = this.sb.from('attendance_requests').select('*').order('created_at', { ascending: false }).limit(300)
    if (onlyPending) q = q.eq('status', 'pending')
    const n = await names(this)
    return (check(await q) as Omit<AttendanceRequest, 'user_name'>[]).map((r) => ({ ...r, user_name: n.get(r.user_id) ?? 'Unknown' }))
  },

  async decideAttendanceRequest(this: SupabaseApi, id: string, approve: boolean, note: string) {
    check(await this.sb.rpc('decide_attendance_request', { p_id: id, p_approve: approve, p_note: note }))
  },

  async correctAttendance(this: SupabaseApi, userId: string, day: string, kind: PunchKind, time: string | null, reason: string) {
    check(await this.sb.rpc('correct_attendance', { p_user: userId, p_date: day, p_kind: kind, p_at: time ? klIso(day, time) : null, p_reason: reason }))
  },

  async requestLeave(this: SupabaseApi, type: LeaveType, from: string, to: string, reason: string) {
    check(await this.sb.rpc('request_leave', { p_type: type, p_start: from, p_end: to, p_reason: reason }))
  },

  async cancelLeave(this: SupabaseApi, id: string) {
    check(await this.sb.rpc('cancel_leave', { p_id: id }))
  },

  async listLeave(this: SupabaseApi, r: Partial<DateRange> & { onlyPending?: boolean } = {}) {
    let q = this.sb.from('leave_requests').select('*').order('start_date', { ascending: false }).limit(500)
    if (r.userId) q = q.eq('user_id', r.userId)
    if (r.from) q = q.gte('end_date', r.from)
    if (r.to) q = q.lte('start_date', r.to)
    if (r.onlyPending) q = q.eq('status', 'pending')
    const n = await names(this)
    return (check(await q) as Omit<LeaveRequest, 'user_name'>[]).map((l) => ({ ...l, user_name: n.get(l.user_id) ?? 'Unknown' }))
  },

  async decideLeave(this: SupabaseApi, id: string, approve: boolean, note: string) {
    check(await this.sb.rpc('decide_leave', { p_id: id, p_approve: approve, p_note: note }))
  },

  async siteCheck(this: SupabaseApi, orderId: string, kind: PunchKind, g: GeoReading | null) {
    const r = check(await this.sb.rpc('site_check', { p_order: orderId, p_kind: kind, p_lat: g?.lat ?? null, p_lng: g?.lng ?? null, p_accuracy: g?.accuracy ?? null })) as { distance_m: number | null }
    return { distance_m: num(r.distance_m) }
  },

  async listSiteCheckins(this: SupabaseApi, r: Partial<DateRange> & { orderId?: string } = {}) {
    let q = this.sb.from('site_checkins').select('id, user_id, order_id, work_date, kind, at, distance_m, orders(order_no)').order('at', { ascending: false }).limit(300)
    if (r.orderId) q = q.eq('order_id', r.orderId)
    if (r.userId) q = q.eq('user_id', r.userId)
    if (r.from) q = q.gte('work_date', r.from)
    if (r.to) q = q.lte('work_date', r.to)
    const n = await names(this)
    return (check(await q) as unknown as (Omit<SiteCheckin, 'user_name' | 'order_no'> & { orders: { order_no: string } | null })[]).map(({ orders, ...c }) => ({
      ...c,
      distance_m: num(c.distance_m),
      user_name: n.get(c.user_id) ?? 'Unknown',
      order_no: orders?.order_no ?? '',
    }))
  },

  async purgeOldLocations(this: SupabaseApi) {
    return Number(check(await this.sb.rpc('purge_attendance_locations')))
  },
}
