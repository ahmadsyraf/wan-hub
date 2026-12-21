import type { LookupList, LookupOption } from './types'
// Phase 4: Finance (Owner only) and advanced HR types, plus the demo copy of the SQL maths in migration 0008.
// Confirmed by the Owner (21 Dec 2026): revenue counts in the month an order is Completed; job cost = materials
// used at their cost on the day of use + other direct costs entered by the Owner. Payroll is in
// payroll.ts (amounts typed by the Owner). Leave entitlement is entered per person by the Owner (no default).

export const EXPENSE_CATEGORIES = [
  { key: 'rent', label: 'Rent' },
  { key: 'utilities', label: 'Utilities (electric, water, internet)' },
  { key: 'salaries', label: 'Salaries paid (entered manually)' },
  { key: 'transport', label: 'Transport & fuel' },
  { key: 'equipment', label: 'Equipment & maintenance' },
  { key: 'marketing', label: 'Marketing' },
  { key: 'fees', label: 'Bank, licence & professional fees' },
  { key: 'other', label: 'Other' },
] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]['key']
export const expenseLabel = (k: string) => EXPENSE_CATEGORIES.find((c) => c.key === k)?.label ?? k

export interface Expense {
  id: string
  expense_date: string
  category: ExpenseCategory
  description: string
  amount: number
  supplier: string
  note: string
  created_at: string
}
export type ExpenseInput = Omit<Expense, 'id' | 'created_at'> & { id?: string }

export interface OrderCost {
  id: string
  order_id: string
  description: string
  amount: number
  created_at: string
}

export interface JobProfit {
  order_id: string
  order_no: string
  title: string
  customer_name: string
  completed_at: string
  deadline: string | null
  revenue: number
  amount_paid: number
  material_cost: number
  uncosted_usage: number // usage recorded while the material had no cost yet
  other_cost: number
  profit: number
  margin_pct: number | null
}

export interface FinanceMonth {
  month: string // YYYY-MM
  revenue: number
  material_cost: number
  other_job_cost: number
  gross_profit: number
  expenses: number
  net_profit: number
  jobs: number
}

export interface Outstanding {
  order_id: string
  order_no: string
  title: string
  customer_name: string
  status: string
  total: number
  amount_paid: number
  balance: number
}

// ---------- HR ----------
export const EMPLOYMENT_TYPES = { '': '–', full_time: 'Full time', part_time: 'Part time', contract: 'Contract', intern: 'Intern' } as const
export type EmploymentType = keyof typeof EMPLOYMENT_TYPES

export const EMPLOYMENT_STATUS = { probation: 'Probation', confirmed: 'Confirmed', resigned: 'Resigned', terminated: 'Terminated' } as const
export type EmploymentStatus = keyof typeof EMPLOYMENT_STATUS

export interface StaffDetails {
  user_id: string
  /** Stage B (migration 0012). Older saved data may lack these; they default to '', 'confirmed', null, null. */
  employee_no: string
  employment_status: EmploymentStatus
  end_date: string | null
  supervisor_id: string | null
  start_date: string | null
  employment_type: EmploymentType
  emergency_contact_name: string
  emergency_contact_phone: string
  /** For the bank payment file (migration 0009). Staff see their own; only the Owner changes them. */
  ic_no: string
  bank_name: string
  bank_account_no: string
}

export interface LeaveEntitlement {
  user_id: string
  year: number
  leave_type: string
  days: number
}

export const SKILL_LEVELS = { learning: 'Learning', can_do: 'Can do', can_teach: 'Can teach others' } as const
export type SkillLevel = keyof typeof SKILL_LEVELS

export interface StaffSkill {
  user_id: string
  skill: string
  level: SkillLevel
  note: string
  updated_at: string
}

export interface StaffTraining {
  id: string
  user_id: string
  title: string
  training_date: string
  note: string
}

export interface PerformanceRow {
  user_id: string
  job_type: 'design' | 'production' | 'installation'
  completed: number
  on_time: number
  late_customer: number // late, but a CONFIRMED customer delay: never counted against staff
  late_external: number // late, with a confirmed supplier / company / weather / other outside cause
  late_other: number
  no_deadline: number
  moved_off: number // jobs the person worked on but was taken off before completion (shown apart)
  steps_done: number
  revisions_own_error: number // design sent back because of a designer mistake attributed to this person
  issues_confirmed: number // confirmed work issues attributed to this person
}

// ---------- shared maths (the demo uses these; SQL has its own copy) ----------
const r2 = (n: number) => Math.round(n * 100) / 100
const klDate = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 10)

interface Src {
  orders: { id: string; order_no: string; title: string; customer_name: string; status: string; deadline: string | null }[]
  pricing: { order_id: string; total: number; amount_paid: number }[]
  events: { order_id: string; kind: string; to_status: string | null; delay_reason: string | null; created_at: string }[]
  stock_movements: { id: string; order_id: string | null }[]
  stock_movement_costs: { movement_id: string; amount: number | null }[]
  order_costs: { order_id: string; amount: number }[]
}

export const completedAt = (s: Pick<Src, 'events'>, orderId: string) =>
  s.events.filter((e) => e.order_id === orderId && e.kind === 'status' && e.to_status === 'completed').map((e) => e.created_at).sort().at(-1) ?? null

export function jobProfitability(s: Src, from: string, to: string): JobProfit[] {
  return s.orders
    .filter((o) => o.status === 'completed')
    .map((o) => ({ o, c: completedAt(s, o.id) }))
    .filter(({ c }) => c && klDate(c) >= from && klDate(c) <= to)
    .map(({ o, c }) => {
      const p = s.pricing.find((x) => x.order_id === o.id)
      const mv = s.stock_movements.filter((m) => m.order_id === o.id).map((m) => s.stock_movement_costs.find((c) => c.movement_id === m.id)).filter((x) => !!x)
      const revenue = p?.total ?? 0
      const material_cost = r2(mv.reduce((a, c) => a + (c.amount ?? 0), 0))
      const other_cost = r2(s.order_costs.filter((x) => x.order_id === o.id).reduce((a, x) => a + x.amount, 0))
      const profit = r2(revenue - material_cost - other_cost)
      return {
        order_id: o.id, order_no: o.order_no, title: o.title, customer_name: o.customer_name, completed_at: c!, deadline: o.deadline,
        revenue, amount_paid: p?.amount_paid ?? 0, material_cost, uncosted_usage: mv.filter((c) => c.amount == null).length, other_cost, profit,
        margin_pct: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : null,
      }
    })
    .sort((a, b) => a.completed_at.localeCompare(b.completed_at))
}

export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  let [y, m] = from.slice(0, 7).split('-').map(Number)
  const end = to.slice(0, 7)
  while (out.length < 120) {
    const k = `${y}-${String(m).padStart(2, '0')}`
    if (k > end) break
    out.push(k)
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}

export const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

export function financeSummary(s: Src, expenses: Pick<Expense, 'expense_date' | 'amount'>[], from: string, to: string): FinanceMonth[] {
  const months = monthsBetween(from, to)
  const jobs = jobProfitability(s, `${months[0]}-01`, monthEnd(months.at(-1)!))
  return months.map((month) => {
    const js = jobs.filter((j) => klDate(j.completed_at).startsWith(month))
    const revenue = r2(js.reduce((a, j) => a + j.revenue, 0))
    const material_cost = r2(js.reduce((a, j) => a + j.material_cost, 0))
    const other_job_cost = r2(js.reduce((a, j) => a + j.other_cost, 0))
    const gross_profit = r2(revenue - material_cost - other_job_cost)
    const ex = r2(expenses.filter((e) => e.expense_date.startsWith(month)).reduce((a, e) => a + e.amount, 0))
    return { month, revenue, material_cost, other_job_cost, gross_profit, expenses: ex, net_profit: r2(gross_profit - ex), jobs: js.length }
  })
}

export interface PerfSrc {
  orders: { id: string; status: string; deadline: string | null; original_deadline?: string | null }[]
  events: { order_id: string; kind: string; to_status: string | null; delay_reason: string | null; created_at: string; reason_list?: string | null; reason_code?: string | null; responsible_user_id?: string | null }[]
  assignment_history: { order_id: string; user_id: string; job_type: string; removed_at: string | null }[]
  order_steps: { done_by: string | null; done_at: string | null }[]
  delays: { order_id: string; cause: string; status: string }[]
  deadline_changes: { order_id: string; new_deadline: string | null; reason: string; changed_at: string }[]
  issues: { responsible_user_id: string | null; status: string; recorded_at: string }[]
  lookups: LookupOption[]
}

const attr = (opts: LookupOption[], list: LookupList, key: string, name: string) => opts.find((o) => o.list === list && o.key === key)?.attrs[name]

/** Deadline used for "on time": the original one, moved only by changes whose reason does not blame staff (mirrors order_fair_deadline()). */
export function fairDeadline(s: Pick<PerfSrc, 'orders' | 'deadline_changes' | 'lookups'>, orderId: string): string | null {
  const ch = s.deadline_changes
    .filter((c) => c.order_id === orderId && attr(s.lookups, 'deadline_reason', c.reason, 'excuses_staff') === true)
    .sort((a, b) => b.changed_at.localeCompare(a.changed_at))[0]
  if (ch) return ch.new_deadline
  const o = s.orders.find((x) => x.id === orderId)
  return o ? (o.original_deadline ?? o.deadline) : null
}

/**
 * Factual work record per person (no score). Mirrors get_staff_performance() in migration 0011:
 *  - on time is judged against the fair deadline;
 *  - late jobs are split by CONFIRMED delays only (customer / other outside causes / not excused);
 *  - people on the job at completion are counted; people taken off earlier are shown apart (moved_off).
 */
export function staffPerformance(s: PerfSrc, from: string, to: string, onlyUser?: string): PerformanceRow[] {
  const rows = new Map<string, PerformanceRow>()
  const get = (u: string, jt: PerformanceRow['job_type']) => {
    const k = `${u}/${jt}`
    if (!rows.has(k))
      rows.set(k, { user_id: u, job_type: jt, completed: 0, on_time: 0, late_customer: 0, late_external: 0, late_other: 0, no_deadline: 0, moved_off: 0, steps_done: 0, revisions_own_error: 0, issues_confirmed: 0 })
    return rows.get(k)!
  }
  for (const o of s.orders.filter((x) => x.status === 'completed')) {
    const c = completedAt(s, o.id)
    if (!c || klDate(c) < from || klDate(c) > to) continue
    const dl = fairDeadline(s, o.id)
    const confirmed = s.delays.filter((d) => d.order_id === o.id && d.status === 'confirmed')
    const party = (d: { cause: string }) => attr(s.lookups, 'delay_cause', d.cause, 'party')
    const custDelay = confirmed.some((d) => party(d) === 'customer')
    const extDelay = confirmed.some((d) => ['supplier', 'company', 'external', 'other'].includes(String(party(d))))
    const people = new Map<string, { jt: string; atEnd: boolean }>()
    for (const h of s.assignment_history.filter((x) => x.order_id === o.id && (!onlyUser || x.user_id === onlyUser))) {
      const k = `${h.user_id}/${h.job_type}`
      const atEnd = h.removed_at === null || h.removed_at >= c
      people.set(k, { jt: h.job_type, atEnd: (people.get(k)?.atEnd ?? false) || atEnd })
    }
    for (const [k, v] of people) {
      const r = get(k.split('/')[0], v.jt as PerformanceRow['job_type'])
      if (!v.atEnd) {
        r.moved_off++
        continue
      }
      r.completed++
      if (!dl) r.no_deadline++
      else if (c <= dl) r.on_time++
      else if (custDelay) r.late_customer++
      else if (extDelay) r.late_external++
      else r.late_other++
    }
  }
  for (const st of s.order_steps) {
    if (!st.done_by || !st.done_at || (onlyUser && st.done_by !== onlyUser)) continue
    const d = klDate(st.done_at)
    if (d < from || d > to) continue
    get(st.done_by, 'production').steps_done++
  }
  for (const e of s.events) {
    if (e.reason_list !== 'revision_reason' || !e.responsible_user_id || (onlyUser && e.responsible_user_id !== onlyUser)) continue
    if (attr(s.lookups, 'revision_reason', e.reason_code ?? '', 'counts_against_staff') !== true) continue
    const d = klDate(e.created_at)
    if (d >= from && d <= to) get(e.responsible_user_id, 'design').revisions_own_error++
  }
  for (const w of s.issues) {
    if (w.status !== 'confirmed' || !w.responsible_user_id || (onlyUser && w.responsible_user_id !== onlyUser)) continue
    const d = klDate(w.recorded_at)
    if (d >= from && d <= to) get(w.responsible_user_id, 'production').issues_confirmed++
  }
  return [...rows.values()]
}
