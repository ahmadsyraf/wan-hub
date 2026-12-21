// Supabase backend for Staff Management Stage B (migration 0012). Rules are enforced in SQL.
// Not yet run against a live Supabase project; test on staging first.

import type { OvertimeRequest, StaffSchedule } from '../lib/staffmgmt'
import { ApiError, type StaffMgmtApi } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

export const supabaseStaffMgmt: StaffMgmtApi & ThisType<SupabaseApi> = {
  async listSchedules(this: SupabaseApi, userId) {
    return check(await this.sb.from('staff_schedules').select('*').eq('user_id', userId).order('effective_from', { ascending: false })) as StaffSchedule[]
  },
  async setSchedule(this: SupabaseApi, s) {
    check(await this.sb.rpc('set_staff_schedule', { p_user: s.user_id, p_from: s.effective_from, p_days: s.work_days, p_start: s.start_time, p_end: s.end_time, p_note: s.note }))
  },
  async listOvertime(this: SupabaseApi, f = {}) {
    let q = this.sb.from('overtime_requests').select('*, profiles!overtime_requests_user_id_fkey(full_name)').order('work_date', { ascending: false })
    if (f.userId) q = q.eq('user_id', f.userId)
    if (f.status) q = q.eq('status', f.status)
    const rows = check(await q) as (OvertimeRequest & { profiles?: { full_name: string } | null })[]
    return rows.map(({ profiles, ...r }) => ({ ...r, user_name: profiles?.full_name }))
  },
  async requestOvertime(this: SupabaseApi, workDate, minutes, reason, userId) {
    check(await this.sb.rpc('request_overtime', { p_date: workDate, p_minutes: minutes, p_reason: reason, p_user: userId ?? null }))
  },
  async cancelOvertime(this: SupabaseApi, id) {
    check(await this.sb.rpc('cancel_overtime', { p_id: id }))
  },
  async decideOvertime(this: SupabaseApi, id, approve, minutes, note) {
    check(await this.sb.rpc('decide_overtime', { p_id: id, p_approve: approve, p_minutes: minutes, p_note: note }))
  },
}
