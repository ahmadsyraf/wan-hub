// Supabase backend for Staff Management Stage D (migration 0017). Rules are enforced in SQL.
// Not yet run against a live Supabase project; test on staging first.
import type { CareerLevel, StaffLevel } from '../lib/career'
import { ApiError, type CareerApi } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

export const supabaseCareer: CareerApi & ThisType<SupabaseApi> = {
  async listCareerLevels(this: SupabaseApi) {
    const rows = check(await this.sb.from('career_levels').select('id, department, name, rank, description, min_months, min_kpi, min_avg_skill, active').order('department').order('rank')) as CareerLevel[]
    return rows.map((l) => ({ ...l, min_kpi: l.min_kpi == null ? null : Number(l.min_kpi), min_avg_skill: l.min_avg_skill == null ? null : Number(l.min_avg_skill) }))
  },
  async saveCareerLevel(this: SupabaseApi, d) {
    check(await this.sb.rpc('save_career_level', { p_id: d.id ?? null, p_department: d.department, p_name: d.name, p_rank: d.rank, p_description: d.description ?? '', p_min_months: d.min_months, p_min_kpi: d.min_kpi, p_min_avg_skill: d.min_avg_skill, p_active: d.active ?? true }))
  },
  async listStaffLevels(this: SupabaseApi, userId) {
    const rows = check(await this.sb.from('staff_levels').select('*, approver:profiles!staff_levels_approved_by_fkey(full_name)').eq('user_id', userId).order('effective_date', { ascending: false }).order('created_at', { ascending: false })) as (StaffLevel & { approver?: { full_name: string } | null })[]
    return rows.map(({ approver, ...s }) => ({ ...s, approved_by_name: approver?.full_name }))
  },
  async setStaffLevel(this: SupabaseApi, s) {
    check(await this.sb.rpc('set_staff_level', { p_user: s.user_id, p_level: s.level_id, p_effective: s.effective_date, p_reason: s.reason }))
  },
}
