// DEMO backend for Phase 4 (Finance, advanced HR). Same rules as SQL migration 0008. MOCK data only.

import { can } from '../lib/permissions'
import {
  financeSummary,
  jobProfitability,
  staffPerformance,
  type Expense,
  type ExpenseInput,
  type LeaveEntitlement,
  type OrderCost,
  type StaffDetails,
  type StaffSkill,
  type StaffTraining,
} from '../lib/finance'
import { ApiError, type FinanceApi, type HrApi } from './contract'
import type { DemoApi, DemoDb } from './demo'

export interface FinanceTables {
  expenses: Expense[]
  order_costs: OrderCost[]
  staff_details: StaffDetails[]
  leave_entitlements: LeaveEntitlement[]
  staff_skills: StaffSkill[]
  staff_training: StaffTraining[]
}

const BANK_BLANK = { ic_no: '', bank_name: '', bank_account_no: '', employee_no: '', employment_status: 'confirmed' as const, end_date: null, supervisor_id: null } // older demo data lacks these fields
const now = () => new Date().toISOString()
const uid = () => crypto.randomUUID()
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

function finance(this: DemoApi) {
  const c = this.ctx()
  if (!can(c.perms, 'finance', 'full')) throw new ApiError('Only the Owner can see finance')
  return c
}
function owner(this: DemoApi) {
  const c = this.ctx()
  if (c.me.role !== 'owner') throw new ApiError('Only the Owner can change staff records')
  return c
}
/** Own rows, or any for the Owner. */
function scope(this: DemoApi, userId?: string) {
  const c = this.ctx()
  const all = c.me.role === 'owner'
  return { ...c, ok: (u: string) => (all ? !userId || u === userId : u === c.me.id) }
}

const src = (db: DemoDb) => ({
  orders: db.orders,
  pricing: db.pricing,
  events: db.events,
  stock_movements: db.stock_movements,
  stock_movement_costs: db.stock_movement_costs,
  order_costs: db.order_costs,
})

export const demoFinance: FinanceApi & HrApi & ThisType<DemoApi> = {
  async getFinanceSummary(this: DemoApi, from: string, to: string) {
    const { db } = finance.call(this)
    return financeSummary(src(db), db.expenses, from, to)
  },
  async getJobProfitability(this: DemoApi, from: string, to: string) {
    const { db } = finance.call(this)
    return jobProfitability(src(db), from, to)
  },
  async getOutstanding(this: DemoApi) {
    const { db } = finance.call(this)
    return db.orders
      .filter((o) => o.status !== 'cancelled')
      .map((o) => ({ o, p: db.pricing.find((p) => p.order_id === o.id) }))
      .filter(({ p }) => p && p.total - p.amount_paid > 0)
      .map(({ o, p }) => ({ order_id: o.id, order_no: o.order_no, title: o.title, customer_name: o.customer_name, status: o.status, total: p!.total, amount_paid: p!.amount_paid, balance: Math.round((p!.total - p!.amount_paid) * 100) / 100 }))
  },
  async listExpenses(this: DemoApi, from: string, to: string) {
    const { db } = finance.call(this)
    return clone(db.expenses.filter((e) => e.expense_date >= from && e.expense_date <= to).sort((a, b) => b.expense_date.localeCompare(a.expense_date)))
  },
  async saveExpense(this: DemoApi, e: ExpenseInput) {
    const { db, me } = finance.call(this)
    if (!e.description.trim()) throw new ApiError('Description is required')
    if (!(e.amount > 0)) throw new ApiError('Amount must be more than zero')
    if (!e.expense_date) throw new ApiError('Choose the date')
    const row = { expense_date: e.expense_date, category: e.category, description: e.description.trim(), amount: e.amount, supplier: e.supplier.trim(), note: e.note.trim() }
    if (e.id) {
      const ex = db.expenses.find((x) => x.id === e.id)
      if (!ex) throw new ApiError('Expense not found')
      const before = clone(ex)
      Object.assign(ex, row)
      this.audit(db, me, 'UPDATE', 'expenses', ex.id, before, ex)
    } else {
      const n = { id: uid(), created_at: now(), ...row }
      db.expenses.push(n)
      this.audit(db, me, 'INSERT', 'expenses', n.id, null, n)
    }
    this.save(db)
  },
  async deleteExpense(this: DemoApi, id: string) {
    const { db, me } = finance.call(this)
    const ex = db.expenses.find((x) => x.id === id)
    db.expenses = db.expenses.filter((x) => x.id !== id)
    this.audit(db, me, 'DELETE', 'expenses', id, ex ?? null, null)
    this.save(db)
  },
  async listOrderCosts(this: DemoApi, orderId: string) {
    const { db } = finance.call(this)
    return clone(db.order_costs.filter((c) => c.order_id === orderId))
  },
  async addOrderCost(this: DemoApi, orderId: string, description: string, amount: number) {
    const { db, me } = finance.call(this)
    if (!description.trim()) throw new ApiError('Description is required')
    if (!(amount > 0)) throw new ApiError('Amount must be more than zero')
    const c = { id: uid(), order_id: orderId, description: description.trim(), amount, created_at: now() }
    db.order_costs.push(c)
    this.audit(db, me, 'INSERT', 'order_costs', c.id, null, c)
    this.save(db)
  },
  async deleteOrderCost(this: DemoApi, id: string) {
    const { db, me } = finance.call(this)
    const c = db.order_costs.find((x) => x.id === id)
    db.order_costs = db.order_costs.filter((x) => x.id !== id)
    this.audit(db, me, 'DELETE', 'order_costs', id, c ?? null, null)
    this.save(db)
  },

  // ---------- HR ----------
  async getStaffDetails(this: DemoApi, userId: string) {
    const { db, ok } = scope.call(this, userId)
    if (!ok(userId)) return null
    const d = db.staff_details.find((x) => x.user_id === userId)
    return d ? clone({ ...BANK_BLANK, ...d }) : null
  },
  async saveStaffDetails(this: DemoApi, d: StaffDetails) {
    const { db, me } = owner.call(this)
    const before = db.staff_details.find((x) => x.user_id === d.user_id) ?? null
    db.staff_details = db.staff_details.filter((x) => x.user_id !== d.user_id)
    db.staff_details.push(clone(d))
    this.audit(db, me, before ? 'UPDATE' : 'INSERT', 'staff_details', d.user_id, before, d)
    this.save(db)
  },
  async listStaffDetails(this: DemoApi) {
    const { db, ok } = scope.call(this)
    return clone(db.staff_details.filter((d) => ok(d.user_id)).map((d) => ({ ...BANK_BLANK, ...d })))
  },
  async listLeaveEntitlements(this: DemoApi, year: number, userId?: string) {
    const { db, ok } = scope.call(this, userId)
    return clone(db.leave_entitlements.filter((e) => e.year === year && ok(e.user_id)))
  },
  async setLeaveEntitlement(this: DemoApi, userId: string, year: number, leaveType: string, days: number | null) {
    const { db, me } = owner.call(this)
    if (days != null && (days < 0 || days > 366)) throw new ApiError('Days must be 0 to 366')
    const before = db.leave_entitlements.find((e) => e.user_id === userId && e.year === year && e.leave_type === leaveType) ?? null
    db.leave_entitlements = db.leave_entitlements.filter((e) => e !== before)
    if (days != null) db.leave_entitlements.push({ user_id: userId, year, leave_type: leaveType, days })
    this.audit(db, me, days == null ? 'DELETE' : before ? 'UPDATE' : 'INSERT', 'leave_entitlements', `${userId}/${year}/${leaveType}`, before, days == null ? null : { days })
    this.save(db)
  },
  // Skills moved to the 0-5 Skill Matrix (demo-competency.ts). The old staff_skills list is kept as read-only history.
  async listTraining(this: DemoApi, userId?: string) {
    const { db, ok } = scope.call(this, userId)
    return clone(db.staff_training.filter((t) => ok(t.user_id)).sort((a, b) => b.training_date.localeCompare(a.training_date)))
  },
  async addTraining(this: DemoApi, t: Omit<StaffTraining, 'id'>) {
    const { db, me } = owner.call(this)
    if (!t.title.trim() || !t.training_date) throw new ApiError('Title and date are required')
    const n = { ...t, id: uid(), title: t.title.trim() }
    db.staff_training.push(n)
    this.audit(db, me, 'INSERT', 'staff_training', n.id, null, n)
    this.save(db)
  },
  async deleteTraining(this: DemoApi, id: string) {
    const { db, me } = owner.call(this)
    db.staff_training = db.staff_training.filter((x) => x.id !== id)
    this.audit(db, me, 'DELETE', 'staff_training', id, null, null)
    this.save(db)
  },
  async getStaffPerformance(this: DemoApi, from: string, to: string) {
    const { db, me } = this.ctx()
    return staffPerformance({ orders: db.orders, events: db.events, assignment_history: db.assignment_history, order_steps: db.order_steps, delays: db.delays, deadline_changes: db.deadline_changes, issues: db.issues, lookups: db.lookups }, from, to, me.role === 'owner' ? undefined : me.id)
  },
}

// ---------- MOCK seed ----------
export function seedFinance(db: Pick<DemoDb, 'orders'>): FinanceTables {
  const day = (d: number) => new Date(Date.now() + 8 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10)
  const month = day(0).slice(0, 8)
  const prev = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 5)).toISOString().slice(0, 10)
  const year = Number(day(0).slice(0, 4))
  const e = (date: string, category: Expense['category'], description: string, amount: number): Expense => ({ id: uid(), expense_date: date, category, description, amount, supplier: '', note: 'MOCK', created_at: now() })
  return {
    expenses: [
      e(`${month}01`, 'rent', 'MOCK shop rent', 2500),
      e(`${month}03`, 'utilities', 'MOCK electricity', 680),
      e(`${month}10`, 'transport', 'MOCK diesel for lorry', 320),
      e(prev, 'rent', 'MOCK shop rent', 2500),
      e(prev, 'utilities', 'MOCK electricity', 610),
    ],
    order_costs: db.orders.some((o) => o.id === 'o-7') ? [{ id: 'oc-1', order_id: 'o-7', description: 'MOCK lorry crane rental', amount: 150, created_at: now() }] : [],
    staff_details: [
      { user_id: 'u-prod1', employee_no: 'WAN-002', employment_status: 'confirmed', end_date: null, supervisor_id: 'u-owner', start_date: '2023-03-01', employment_type: 'full_time', emergency_contact_name: 'Mock Contact', emergency_contact_phone: '019-000 0000', ic_no: '900101-14-0001', bank_name: 'Public Bank', bank_account_no: '3100000001' },
      { user_id: 'u-prod2', employee_no: 'WAN-003', employment_status: 'probation', end_date: null, supervisor_id: 'u-prod1', start_date: '2024-07-15', employment_type: 'full_time', emergency_contact_name: '', emergency_contact_phone: '', ic_no: '950505-10-0002', bank_name: 'Maybank', bank_account_no: '164000000002' },
    ],
    leave_entitlements: [
      { user_id: 'u-prod1', year, leave_type: 'annual', days: 12 },
      { user_id: 'u-prod1', year, leave_type: 'medical', days: 14 },
      { user_id: 'u-designer', year, leave_type: 'annual', days: 12 },
    ],
    staff_skills: [
      { user_id: 'u-prod1', skill: 'Large-format printing', level: 'can_teach', note: '', updated_at: now() },
      { user_id: 'u-prod1', skill: 'Welding', level: 'learning', note: 'MOCK', updated_at: now() },
      { user_id: 'u-prod2', skill: 'Welding', level: 'can_do', note: '', updated_at: now() },
      { user_id: 'u-prod2', skill: 'Signboard installation', level: 'can_do', note: '', updated_at: now() },
    ],
    staff_training: [{ id: 'tr-1', user_id: 'u-prod2', title: 'MOCK working at height safety', training_date: day(-40), note: '' }],
  }
}
