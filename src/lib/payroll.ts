// Payslips and the bank payment file. Same rules as SQL migration 0009.
// Every amount is typed by the Owner (KWSP, PERKESO, EIS and PCB come from the accountant or the official
// calculators). Nothing here calculates statutory contributions, and the HUB never sends money.

import { scheduleFor } from './attendance'

export interface PayLine {
  label: string
  amount: number
  /** Set on the deduction the HUB suggests from attendance. Cleared once the Owner edits the amount. */
  auto?: 'attendance' | 'overtime'
}

export const STATUTORY_FIELDS = [
  { key: 'epf_employee', label: 'KWSP (EPF) employee', employer: 'epf_employer' },
  { key: 'socso_employee', label: 'PERKESO (SOCSO) employee', employer: 'socso_employer' },
  { key: 'eis_employee', label: 'EIS (SIP) employee', employer: 'eis_employer' },
] as const

export interface PayslipInput {
  user_id: string
  /** 'YYYY-MM-01' */
  period: string
  basic: number
  allowances: PayLine[]
  overtime: number
  deductions: PayLine[]
  epf_employee: number
  epf_employer: number
  socso_employee: number
  socso_employer: number
  eis_employee: number
  eis_employer: number
  pcb: number
  note: string
}

export interface Payslip extends PayslipInput {
  id: string
  gross: number
  total_deductions: number
  net: number
  status: 'draft' | 'paid'
  paid_at: string | null
  created_at: string
  updated_at: string
}

export interface PayslipFilter {
  /** 'YYYY-MM-01' */
  period?: string
  userId?: string
}

export interface PayrollApi {
  /** Owner: all. Others: their own paid payslips only. */
  listPayslips(filter?: PayslipFilter): Promise<Payslip[]>
  savePayslip(p: PayslipInput): Promise<string>
  deletePayslip(id: string): Promise<void>
  /** Returns how many were marked. Only drafts change. */
  markPayslipsPaid(ids: string[]): Promise<number>
  reopenPayslip(id: string): Promise<void>
}

const r2 = (n: number) => Math.round(n * 100) / 100
export const linesTotal = (l: PayLine[]) => r2(l.reduce((s, x) => s + (Number(x.amount) || 0), 0))

export function computePay(p: Omit<PayslipInput, 'user_id' | 'period' | 'note'>) {
  const gross = r2(p.basic + linesTotal(p.allowances) + p.overtime)
  const total_deductions = r2(linesTotal(p.deductions) + p.epf_employee + p.socso_employee + p.eis_employee + p.pcb)
  return { gross, total_deductions, net: r2(gross - total_deductions) }
}

/** Same checks as save_payslip() in SQL. Returns an error message or null. */
export function checkPayslip(p: PayslipInput): string | null {
  if (!p.user_id || !p.period) return 'Choose the staff member and month'
  const nums = [p.basic, p.overtime, p.epf_employee, p.epf_employer, p.socso_employee, p.socso_employer, p.eis_employee, p.eis_employer, p.pcb]
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return 'Amounts cannot be negative'
  for (const l of [...p.allowances, ...p.deductions]) {
    if (!l.label.trim()) return 'Each allowance or deduction needs a name'
    if (!Number.isFinite(l.amount) || l.amount < 0) return 'Amounts cannot be negative'
  }
  if (computePay(p).net < 0) return 'Deductions are more than the gross pay'
  return null
}

/** Daily rate for a monthly-paid employee = basic ÷ 26 (Owner approved 21 Dec 2026; confirm with the accountant). */
export const DAILY_RATE_DIVISOR = 26

/**
 * Suggested deduction for absent days and unpaid leave. Annual and medical leave (paid) and lateness are never
 * deducted. Only a suggestion: the Owner can change or remove it before saving.
 */
export function attendanceDeduction(basic: number, absent: number, unpaid: number): PayLine | null {
  const days = absent + unpaid
  if (days <= 0 || basic <= 0) return null
  const parts = [absent && `${absent} absent`, unpaid && `${unpaid} unpaid/emergency leave`].filter(Boolean).join(', ')
  return { label: `Unpaid days (${parts}): basic ÷ ${DAILY_RATE_DIVISOR} × ${days}`, amount: r2((basic / DAILY_RATE_DIVISOR) * days), auto: 'attendance' }
}

/** Put the current suggestion into the deductions (replacing an older suggestion; a line the Owner edited is kept). */
export function withAttendanceDeduction(p: PayslipInput, absent: number, unpaid: number): PayslipInput {
  const rest = p.deductions.filter((l) => l.auto !== 'attendance')
  const s = attendanceDeduction(p.basic, absent, unpaid)
  return { ...p, deductions: s ? [s, ...rest] : rest }
}

// ---------------------------------------------------------------------------
// Overtime suggestion (Owner approved 21 Dec 2026: hourly rate = basic ÷ 26 ÷ 8; Employment Act 1955 rates;
// confirm with the accountant). Only added when the Owner presses the button; every line can be changed.
// ---------------------------------------------------------------------------
export const NORMAL_HOURS = 8

/** Minutes worked beyond the schedule on working days, and minutes worked on each rest day / public holiday. */
export interface OvertimeWork {
  normal_min: number
  rest_day_min: number[]
  holiday_min: number[]
}

type OtRow = { user_id: string; day: string; schedule: unknown; worked_min: number | null; extra_min: number }

export function overtimeWork(rows: OtRow[], userId: string, closedDates: string[]): OvertimeWork {
  const w: OvertimeWork = { normal_min: 0, rest_day_min: [], holiday_min: [] }
  for (const r of rows) {
    if (r.user_id !== userId || !r.worked_min) continue
    if (r.schedule) w.normal_min += r.extra_min
    else if (closedDates.includes(r.day)) w.holiday_min.push(r.worked_min)
    else w.rest_day_min.push(r.worked_min)
  }
  return w
}

/**
 * Overtime from the Owner's APPROVED requests (Production & Installation night installations happen at the customer's
 * site, so the hours cannot come from the office clock-in). Each request counts on the day it was worked:
 * a working day adds to normal_min; a Friday or other rest day, or a public holiday, is one entry per day.
 * Several requests cannot fall on one day (one open request per day), so one entry per day is right.
 */
export function overtimeFromRequests(
  reqs: { user_id: string; work_date: string; status: string; approved_min: number | null }[],
  userId: string,
  closedDates: string[],
): OvertimeWork {
  const w: OvertimeWork = { normal_min: 0, rest_day_min: [], holiday_min: [] }
  for (const r of reqs) {
    if (r.user_id !== userId || r.status !== 'approved' || !r.approved_min) continue
    if (scheduleFor(r.work_date, closedDates)) w.normal_min += r.approved_min
    else if (closedDates.includes(r.work_date)) w.holiday_min.push(r.approved_min)
    else w.rest_day_min.push(r.approved_min)
  }
  return w
}

const hrs = (min: number) => Math.round((min / 60) * 100) / 100

/**
 * Working day: 1.5 × hourly rate per extra hour.
 * Rest day (Friday): up to 4 h = half a day's pay; 4–8 h = one day's pay; beyond 8 h = 2 × hourly rate.
 * Public holiday: 2 days' pay for up to 8 h; beyond 8 h = 3 × hourly rate.
 */
export function overtimeLines(basic: number, w: OvertimeWork): PayLine[] {
  if (basic <= 0) return []
  const day = basic / DAILY_RATE_DIVISOR
  const hour = day / NORMAL_HOURS
  const out: PayLine[] = []
  if (w.normal_min > 0) out.push({ label: `OT working days (${hrs(w.normal_min)} h × 1.5)`, amount: r2(hrs(w.normal_min) * hour * 1.5), auto: 'overtime' })
  if (w.rest_day_min.length) {
    const amt = w.rest_day_min.reduce((a, m) => a + (m <= 4 * 60 ? day / 2 : day) + Math.max(0, hrs(m) - NORMAL_HOURS) * hour * 2, 0)
    out.push({ label: `OT Friday (${w.rest_day_min.length} day, ${hrs(w.rest_day_min.reduce((a, m) => a + m, 0))} h)`, amount: r2(amt), auto: 'overtime' })
  }
  if (w.holiday_min.length) {
    const amt = w.holiday_min.reduce((a, m) => a + day * 2 + Math.max(0, hrs(m) - NORMAL_HOURS) * hour * 3, 0)
    out.push({ label: `OT public holiday (${w.holiday_min.length} day, ${hrs(w.holiday_min.reduce((a, m) => a + m, 0))} h)`, amount: r2(amt), auto: 'overtime' })
  }
  return out
}

/** Put the current overtime suggestion into the allowances (replacing an older suggestion). */
export function withOvertime(p: PayslipInput, w: OvertimeWork): PayslipInput {
  return { ...p, allowances: [...p.allowances.filter((l) => l.auto !== 'overtime'), ...overtimeLines(p.basic, w)] }
}

export function emptyPayslip(userId: string, period: string): PayslipInput {
  return { user_id: userId, period, basic: 0, allowances: [], overtime: 0, deductions: [], epf_employee: 0, epf_employer: 0, socso_employee: 0, socso_employer: 0, eis_employee: 0, eis_employer: 0, pcb: 0, note: '' }
}

/** Copy last month's figures into a new month (the Owner then adjusts them). */
export function copyPayslip(from: Payslip, period: string): PayslipInput {
  const { user_id, basic, allowances, overtime, deductions, epf_employee, epf_employer, socso_employee, socso_employer, eis_employee, eis_employer, pcb } = from
  return { user_id, period, basic, allowances: allowances.filter((l) => !l.auto).map((l) => ({ ...l })), overtime, deductions: deductions.filter((l) => l.auto !== 'attendance').map((l) => ({ ...l })), epf_employee, epf_employer, socso_employee, socso_employer, eis_employee, eis_employer, pcb, note: '' }
}

export const periodLabel = (period: string) =>
  new Date(`${period.slice(0, 7)}-01T00:00:00+08:00`).toLocaleDateString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', month: 'long', year: 'numeric' })

// ---------------------------------------------------------------------------
// Transfer list (the Owner transfers one by one in PBe; the CSV is a checklist, not a bank upload file)
// ---------------------------------------------------------------------------

/** Malaysian banks with their SWIFT/BIC codes. Check against the bank's own list before first use. */
export const BANKS: { name: string; bic: string }[] = [
  { name: 'Public Bank', bic: 'PBBEMYKL' },
  { name: 'Maybank', bic: 'MBBEMYKL' },
  { name: 'CIMB Bank', bic: 'CIBBMYKL' },
  { name: 'RHB Bank', bic: 'RHBBMYKL' },
  { name: 'Hong Leong Bank', bic: 'HLBBMYKL' },
  { name: 'AmBank', bic: 'ARBKMYKL' },
  { name: 'Bank Islam', bic: 'BIMBMYKL' },
  { name: 'Bank Rakyat', bic: 'BKRMMYKL' },
  { name: 'BSN', bic: 'BSNAMYK1' },
  { name: 'Affin Bank', bic: 'PHBMMYKL' },
  { name: 'Alliance Bank', bic: 'MFBBMYKL' },
  { name: 'Bank Muamalat', bic: 'BMMBMYKL' },
  { name: 'Agrobank', bic: 'AGOBMYKL' },
  { name: 'OCBC Bank', bic: 'OCBCMYKL' },
  { name: 'UOB', bic: 'UOVBMYKL' },
  { name: 'HSBC', bic: 'HBMBMYKL' },
  { name: 'Standard Chartered', bic: 'SCBLMYKX' },
]
export const COMPANY_BANK = 'Public Bank'
export const bankBic = (name: string) => BANKS.find((b) => b.name === name)?.bic ?? ''

export interface PayeeBank {
  user_id: string
  full_name: string
  ic_no: string
  bank_name: string
  bank_account_no: string
}

export interface BankFileRow {
  slip_id: string
  name: string
  ic_no: string
  bank_name: string
  bic: string
  account_no: string
  amount: number
  /** Same bank as the company (Public Bank to Public Bank) or another bank (IBG / DuitNow). */
  transfer: 'same_bank' | 'other_bank'
  reference: string
}

/** Rows to pay, plus the people who cannot be paid by file yet (missing bank details). */
export function bankFileRows(slips: Payslip[], payees: PayeeBank[]): { rows: BankFileRow[]; missing: string[] } {
  const rows: BankFileRow[] = []
  const missing: string[] = []
  for (const s of slips) {
    const p = payees.find((x) => x.user_id === s.user_id)
    if (!p || !p.bank_name || !p.bank_account_no.replace(/\D/g, '')) {
      missing.push(p?.full_name ?? s.user_id)
      continue
    }
    if (s.net <= 0) continue
    rows.push({
      slip_id: s.id,
      name: p.full_name,
      ic_no: p.ic_no.replace(/\D/g, ''),
      bank_name: p.bank_name,
      bic: bankBic(p.bank_name),
      account_no: p.bank_account_no.replace(/\D/g, ''),
      amount: s.net,
      transfer: p.bank_name === COMPANY_BANK ? 'same_bank' : 'other_bank',
      reference: `GAJI ${s.period.slice(5, 7)}${s.period.slice(0, 4)}`,
    })
  }
  return { rows, missing }
}

const cell = (v: string | number) => {
  const s = String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * Transfer list as CSV, for the Owner's own records. The Owner chose to transfer one by one (21 Dec 2026), so this
 * is not a bank upload file. If the company later registers for Public Bank's ECP Payroll (bulk), the file must
 * follow the bank's own .TXT specification instead.
 */
export function bankFileCsv(rows: BankFileRow[]): string {
  const head = ['No', 'Beneficiary Name', 'Beneficiary ID (IC)', 'Bank', 'Bank Code (BIC)', 'Account No', 'Amount (RM)', 'Transfer', 'Payment Reference']
  const body = rows.map((r, i) => [i + 1, r.name, r.ic_no, r.bank_name, r.bic, r.account_no, r.amount.toFixed(2), r.transfer === 'same_bank' ? 'Public Bank' : 'IBG/DuitNow', r.reference])
  return [head, ...body].map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n'
}
