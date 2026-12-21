// Supabase backend for Staff Management Stage E (migration 0018). Rules are enforced in SQL.
// Not yet run against a live Supabase project; test on staging first.
import type { Bonus, SalaryBand, SalaryChange } from '../lib/compensation'
import { ApiError, type CompensationApi } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

type Named<T> = T & { approver?: { full_name: string } | null }
const num = (v: unknown) => (v == null ? null : Number(v))

export const supabaseComp: CompensationApi & ThisType<SupabaseApi> = {
  async listSalaryBands(this: SupabaseApi) {
    const rows = check(await this.sb.from('salary_bands').select('id, level_id, min_salary, max_salary')) as SalaryBand[]
    return rows.map((b) => ({ ...b, min_salary: Number(b.min_salary), max_salary: Number(b.max_salary) }))
  },
  async saveSalaryBand(this: SupabaseApi, b) {
    check(await this.sb.rpc('save_salary_band', { p_level: b.level_id, p_min: b.min_salary, p_max: b.max_salary }))
  },
  async listSalaryChanges(this: SupabaseApi, userId) {
    const rows = check(await this.sb.from('salary_changes').select('*, approver:profiles!salary_changes_approved_by_fkey(full_name)').eq('user_id', userId).order('effective_date', { ascending: false }).order('created_at', { ascending: false })) as Named<SalaryChange>[]
    return rows.map(({ approver, ...c }) => ({ ...c, old_amount: num(c.old_amount), new_amount: Number(c.new_amount), approved_by_name: approver?.full_name }))
  },
  async listAllSalaryChanges(this: SupabaseApi) {
    const rows = check(await this.sb.from('salary_changes').select('*')) as SalaryChange[]
    return rows.map((c) => ({ ...c, old_amount: num(c.old_amount), new_amount: Number(c.new_amount) }))
  },
  async recordSalaryChange(this: SupabaseApi, c) {
    check(await this.sb.rpc('record_salary_change', { p_user: c.user_id, p_effective: c.effective_date, p_new: c.new_amount, p_kind: c.kind, p_level: c.level_id, p_reason: c.reason }))
  },
  async listBonuses(this: SupabaseApi, userId) {
    const rows = check(await this.sb.from('bonuses').select('*, approver:profiles!bonuses_approved_by_fkey(full_name)').eq('user_id', userId).order('awarded_on', { ascending: false }).order('created_at', { ascending: false })) as Named<Bonus>[]
    return rows.map(({ approver, ...b }) => ({ ...b, amount: Number(b.amount), approved_by_name: approver?.full_name }))
  },
  async recordBonus(this: SupabaseApi, b) {
    check(await this.sb.rpc('record_bonus', { p_user: b.user_id, p_awarded_on: b.awarded_on, p_amount: b.amount, p_reason: b.reason }))
  },
}
