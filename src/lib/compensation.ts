// Staff Management Stage E: compensation records. No rate, range or bonus is assumed: the Owner types every figure.
// Recording a change is the Owner's approval; nothing here changes a payslip by itself.

export type SalaryKind = 'initial' | 'increment' | 'promotion' | 'adjustment'
export const SALARY_KINDS: Record<SalaryKind, string> = { initial: 'Starting salary', increment: 'Increment', promotion: 'Promotion', adjustment: 'Adjustment' }

export interface SalaryBand {
  id: string
  level_id: string
  min_salary: number
  max_salary: number
}

export interface SalaryChange {
  id: string
  user_id: string
  effective_date: string
  old_amount: number | null
  new_amount: number
  kind: SalaryKind
  level_id: string | null
  reason: string
  approved_by: string | null
  approved_by_name?: string
  created_at: string
}

export interface Bonus {
  id: string
  user_id: string
  awarded_on: string
  amount: number
  reason: string
  approved_by: string | null
  approved_by_name?: string
  created_at: string
}

export const MAX_AMOUNT = 1_000_000
export const money = (n: number) => `RM ${n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const round2 = (n: number) => Math.round(n * 100) / 100

/** The salary in force on a day: the newest change whose effective date has come. Null when none is recorded. */
export function salaryOn(changes: SalaryChange[], day: string): SalaryChange | null {
  return changes.filter((c) => c.effective_date <= day).sort((a, b) => b.effective_date.localeCompare(a.effective_date) || b.created_at.localeCompare(a.created_at))[0] ?? null
}

export type BandStatus = 'no_band' | 'below' | 'within' | 'above'
export function bandStatus(amount: number | null, band: SalaryBand | null | undefined): BandStatus {
  if (amount == null || !band) return 'no_band'
  return amount < band.min_salary ? 'below' : amount > band.max_salary ? 'above' : 'within'
}
export const BAND_LABEL: Record<BandStatus, string> = { no_band: 'No band set', below: 'Below band', within: 'Within band', above: 'Above band' }

export interface SimInput {
  user_id: string
  current: number | null
  pct: number | null // the Owner's own figure; empty = no change
  band: SalaryBand | null | undefined
}
export interface SimRow extends SimInput {
  proposed: number | null
  extra: number
  status: BandStatus
}

/** What-if only: nothing is saved. A row with no current salary or no percentage stays unchanged. */
export function simulate(rows: SimInput[]): { rows: SimRow[]; extraMonthly: number; extraYearly: number } {
  const out = rows.map((r): SimRow => {
    const proposed = r.current != null && r.pct != null && Number.isFinite(r.pct) ? round2(r.current * (1 + r.pct / 100)) : null
    return { ...r, proposed, extra: proposed != null && r.current != null ? round2(proposed - r.current) : 0, status: bandStatus(proposed ?? r.current, r.band) }
  })
  const extraMonthly = round2(out.reduce((s, r) => s + r.extra, 0))
  return { rows: out, extraMonthly, extraYearly: round2(extraMonthly * 12) }
}

export function changeProblem(c: { new_amount: number; reason: string; effective_date: string }, today: string): string | null {
  if (!Number.isFinite(c.new_amount) || c.new_amount <= 0) return 'The new salary must be above zero'
  if (c.new_amount > MAX_AMOUNT) return `The salary cannot be above ${money(MAX_AMOUNT)}`
  if (!c.reason.trim()) return 'Please give a reason'
  if (!c.effective_date) return 'Choose the effective date'
  if (Date.parse(c.effective_date) > Date.parse(today) + 366 * 86_400_000) return 'Invalid effective date'
  return null
}

export function bonusProblem(b: { amount: number; reason: string; awarded_on: string }, today: string): string | null {
  if (!Number.isFinite(b.amount) || b.amount <= 0) return 'The bonus must be above zero'
  if (b.amount > MAX_AMOUNT) return `The bonus cannot be above ${money(MAX_AMOUNT)}`
  if (!b.reason.trim()) return 'Please give a reason'
  if (!b.awarded_on || b.awarded_on > today) return 'The date cannot be in the future'
  return null
}

export function bandProblem(min: number, max: number): string | null {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0) return 'Enter the lowest and highest salary'
  if (max < min) return 'The highest salary must not be below the lowest'
  if (max > MAX_AMOUNT) return `The salary cannot be above ${money(MAX_AMOUNT)}`
  return null
}
