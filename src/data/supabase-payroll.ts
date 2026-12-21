// Supabase backend for payslips. Rules are enforced in SQL migration 0009. Not yet run against a live project.

import type { Payslip, PayslipInput, PayrollApi } from '../lib/payroll'
import { ApiError } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

const NUMS = ['basic', 'overtime', 'epf_employee', 'epf_employer', 'socso_employee', 'socso_employer', 'eis_employee', 'eis_employer', 'pcb', 'gross', 'total_deductions', 'net'] as const

export const supabasePayroll: PayrollApi & ThisType<SupabaseApi> = {
  async listPayslips(this: SupabaseApi, filter = {}) {
    let q = this.sb.from('payslips').select('*').order('period', { ascending: false })
    if (filter.period) q = q.eq('period', filter.period)
    if (filter.userId) q = q.eq('user_id', filter.userId)
    const rows = check(await q) as Record<string, unknown>[]
    return rows.map((r) => {
      const o = { ...r }
      for (const k of NUMS) o[k] = Number(o[k])
      return o as unknown as Payslip
    })
  },
  async savePayslip(this: SupabaseApi, p: PayslipInput) {
    return check(await this.sb.rpc('save_payslip', { p })) as string
  },
  async deletePayslip(this: SupabaseApi, id: string) {
    check(await this.sb.rpc('delete_payslip', { p_id: id }))
  },
  async markPayslipsPaid(this: SupabaseApi, ids: string[]) {
    return check(await this.sb.rpc('mark_payslips_paid', { p_ids: ids })) as number
  },
  async reopenPayslip(this: SupabaseApi, id: string) {
    check(await this.sb.rpc('reopen_payslip', { p_id: id }))
  },
}
