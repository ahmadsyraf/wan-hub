// Supabase backend for Phase 4 (Finance, advanced HR). Rules are enforced in SQL migration 0008.
// Not yet run against a live Supabase project.

import type { Expense, ExpenseInput, FinanceMonth, JobProfit, LeaveEntitlement, OrderCost, Outstanding, PerformanceRow, StaffDetails, StaffTraining } from '../lib/finance'
import { ApiError, type FinanceApi, type HrApi } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

/** Postgres numerics arrive as strings: turn the listed fields into numbers. */
function nums<T extends object>(rows: T[], keys: (keyof T)[]): T[] {
  return rows.map((r) => {
    const o = { ...r } as Record<string, unknown>
    for (const k of keys) if (o[k as string] != null) o[k as string] = Number(o[k as string])
    return o as T
  })
}

const DETAIL_COLS = 'user_id, employee_no, employment_status, end_date, supervisor_id, start_date, employment_type, emergency_contact_name, emergency_contact_phone, ic_no, bank_name, bank_account_no'

export const supabaseFinance: FinanceApi & HrApi & ThisType<SupabaseApi> = {
  async getFinanceSummary(this: SupabaseApi, from: string, to: string) {
    return nums(check(await this.sb.rpc('get_finance_summary', { p_from: from, p_to: to })) as FinanceMonth[], ['revenue', 'material_cost', 'other_job_cost', 'gross_profit', 'expenses', 'net_profit', 'jobs'])
  },
  async getJobProfitability(this: SupabaseApi, from: string, to: string) {
    return nums(check(await this.sb.rpc('get_job_profitability', { p_from: from, p_to: to })) as JobProfit[], ['revenue', 'amount_paid', 'material_cost', 'other_cost', 'profit', 'margin_pct'])
  },
  async getOutstanding(this: SupabaseApi) {
    return nums(check(await this.sb.rpc('get_outstanding')) as Outstanding[], ['total', 'amount_paid', 'balance'])
  },
  async listExpenses(this: SupabaseApi, from: string, to: string) {
    return nums(check(await this.sb.from('expenses').select('*').gte('expense_date', from).lte('expense_date', to).order('expense_date', { ascending: false })) as Expense[], ['amount'])
  },
  async saveExpense(this: SupabaseApi, e: ExpenseInput) {
    check(await this.sb.rpc('save_expense', { p: e }))
  },
  async deleteExpense(this: SupabaseApi, id: string) {
    check(await this.sb.rpc('delete_expense', { p_id: id }))
  },
  async listOrderCosts(this: SupabaseApi, orderId: string) {
    return nums(check(await this.sb.from('order_costs').select('*').eq('order_id', orderId).order('created_at')) as OrderCost[], ['amount'])
  },
  async addOrderCost(this: SupabaseApi, orderId: string, description: string, amount: number) {
    check(await this.sb.rpc('add_order_cost', { p_order: orderId, p_description: description, p_amount: amount }))
  },
  async deleteOrderCost(this: SupabaseApi, id: string) {
    check(await this.sb.rpc('delete_order_cost', { p_id: id }))
  },

  async getStaffDetails(this: SupabaseApi, userId: string) {
    return check(await this.sb.from('staff_details').select(DETAIL_COLS).eq('user_id', userId).maybeSingle()) as StaffDetails | null
  },
  async saveStaffDetails(this: SupabaseApi, d: StaffDetails) {
    check(await this.sb.from('staff_details').upsert({ ...d, updated_at: new Date().toISOString() }))
  },
  async listStaffDetails(this: SupabaseApi) {
    return check(await this.sb.from('staff_details').select(DETAIL_COLS)) as StaffDetails[]
  },
  async listLeaveEntitlements(this: SupabaseApi, year: number, userId?: string) {
    let q = this.sb.from('leave_entitlements').select('*').eq('year', year)
    if (userId) q = q.eq('user_id', userId)
    return nums(check(await q) as LeaveEntitlement[], ['days'])
  },
  async setLeaveEntitlement(this: SupabaseApi, userId: string, year: number, leaveType: string, days: number | null) {
    if (days == null) check(await this.sb.from('leave_entitlements').delete().eq('user_id', userId).eq('year', year).eq('leave_type', leaveType))
    else check(await this.sb.from('leave_entitlements').upsert({ user_id: userId, year, leave_type: leaveType, days }))
  },
  // Skills moved to the 0-5 Skill Matrix (supabase-competency.ts, migration 0014).
  async listTraining(this: SupabaseApi, userId?: string) {
    let q = this.sb.from('staff_training').select('id, user_id, title, training_date, note').order('training_date', { ascending: false })
    if (userId) q = q.eq('user_id', userId)
    return check(await q) as StaffTraining[]
  },
  async addTraining(this: SupabaseApi, t: Omit<StaffTraining, 'id'>) {
    check(await this.sb.from('staff_training').insert(t))
  },
  async deleteTraining(this: SupabaseApi, id: string) {
    check(await this.sb.from('staff_training').delete().eq('id', id))
  },
  async getStaffPerformance(this: SupabaseApi, from: string, to: string) {
    return check(await this.sb.rpc('get_staff_performance', { p_from: from, p_to: to })) as PerformanceRow[]
  },
}
