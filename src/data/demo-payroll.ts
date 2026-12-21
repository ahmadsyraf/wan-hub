// DEMO backend for payslips. Same rules as SQL migration 0009. MOCK data only.

import { checkPayslip, computePay, type Payslip, type PayslipInput, type PayrollApi } from '../lib/payroll'
import { ApiError } from './contract'
import type { DemoApi } from './demo'

export interface PayrollTables {
  payslips: Payslip[]
}

const now = () => new Date().toISOString()
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

function owner(this: DemoApi) {
  const c = this.ctx()
  if (c.me.role !== 'owner') throw new ApiError('Only the Owner can manage payroll')
  return c
}

export const demoPayroll: PayrollApi & ThisType<DemoApi> = {
  async listPayslips(this: DemoApi, filter = {}) {
    const { db, me } = this.ctx()
    const all = me.role === 'owner'
    return clone(
      (db.payslips ?? [])
        .filter((p) => (all ? true : p.user_id === me.id && p.status === 'paid'))
        .filter((p) => (!filter.period || p.period === filter.period) && (!filter.userId || p.user_id === filter.userId))
        .sort((a, b) => b.period.localeCompare(a.period)),
    )
  },
  async savePayslip(this: DemoApi, input: PayslipInput) {
    const { db, me } = owner.call(this)
    const p: PayslipInput = { ...input, period: `${input.period.slice(0, 7)}-01`, note: input.note.trim(), allowances: input.allowances.map((l) => ({ label: l.label.trim(), amount: l.amount })), deductions: input.deductions.map((l) => ({ label: l.label.trim(), amount: l.amount, ...(l.auto ? { auto: l.auto } : {}) })) }
    const err = checkPayslip(p)
    if (err) throw new ApiError(err)
    if (!db.users.some((u) => u.id === p.user_id)) throw new ApiError('Staff member not found')
    const ex = db.payslips.find((x) => x.user_id === p.user_id && x.period === p.period)
    if (ex?.status === 'paid') throw new ApiError('This payslip is already paid. Reopen it first to change it')
    if (ex) {
      const before = clone(ex)
      Object.assign(ex, p, computePay(p), { updated_at: now() })
      this.audit(db, me, 'UPDATE', 'payslips', ex.id, before, ex)
      this.save(db)
      return ex.id
    }
    const n: Payslip = { ...p, ...computePay(p), id: crypto.randomUUID(), status: 'draft', paid_at: null, created_at: now(), updated_at: now() }
    db.payslips.push(n)
    this.audit(db, me, 'INSERT', 'payslips', n.id, null, n)
    this.save(db)
    return n.id
  },
  async deletePayslip(this: DemoApi, id: string) {
    const { db, me } = owner.call(this)
    const ex = db.payslips.find((x) => x.id === id && x.status === 'draft')
    if (!ex) throw new ApiError('Only a draft payslip can be deleted')
    db.payslips = db.payslips.filter((x) => x !== ex)
    this.audit(db, me, 'DELETE', 'payslips', id, ex, null)
    this.save(db)
  },
  async markPayslipsPaid(this: DemoApi, ids: string[]) {
    const { db, me } = owner.call(this)
    let n = 0
    for (const p of db.payslips) {
      if (!ids.includes(p.id) || p.status !== 'draft') continue
      const before = clone(p)
      Object.assign(p, { status: 'paid', paid_at: now(), updated_at: now() })
      this.audit(db, me, 'UPDATE', 'payslips', p.id, before, p)
      n++
    }
    this.save(db)
    return n
  },
  async reopenPayslip(this: DemoApi, id: string) {
    const { db, me } = owner.call(this)
    const p = db.payslips.find((x) => x.id === id && x.status === 'paid')
    if (!p) throw new ApiError('Payslip not found or not paid')
    const before = clone(p)
    Object.assign(p, { status: 'draft', paid_at: null, updated_at: now() })
    this.audit(db, me, 'UPDATE', 'payslips', p.id, before, p)
    this.save(db)
  },
}

// ---------- MOCK seed: last month paid for the two production staff ----------
export function seedPayroll(): PayrollTables {
  const kl = new Date(Date.now() + 8 * 3600_000)
  const prev = new Date(Date.UTC(kl.getUTCFullYear(), kl.getUTCMonth() - 1, 1)).toISOString().slice(0, 10)
  const paidAt = new Date(Date.UTC(kl.getUTCFullYear(), kl.getUTCMonth(), 1, 2)).toISOString()
  const slip = (id: string, user_id: string, basic: number, allowance: number, epf: [number, number], socso: [number, number], eis: number): Payslip => {
    const p: PayslipInput = { user_id, period: prev, basic, allowances: [{ label: 'MOCK transport allowance', amount: allowance }], overtime: 0, deductions: [], epf_employee: epf[0], epf_employer: epf[1], socso_employee: socso[0], socso_employer: socso[1], eis_employee: eis, eis_employer: eis, pcb: 0, note: 'MOCK figures, not real rates' }
    return { ...p, ...computePay(p), id, status: 'paid', paid_at: paidAt, created_at: paidAt, updated_at: paidAt }
  }
  return {
    payslips: [slip('ps-1', 'u-prod1', 2200, 150, [258.5, 305.5], [11.75, 41.15], 4.7), slip('ps-2', 'u-prod2', 1900, 150, [225.5, 266.5], [10.25, 35.85], 4.1)],
  }
}
