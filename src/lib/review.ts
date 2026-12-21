// Staff Management Stage C3: performance reviews and the Owner dashboard. Pure helpers, no policy.
import type { MonthSummary } from './attendance'
import type { SkillAssessment } from './competency'

export type ReviewType = 'monthly' | 'quarterly'
export const REVIEW_TYPES: Record<ReviewType, string> = { monthly: 'Monthly', quarterly: 'Quarterly' }

export interface PerformanceReview {
  id: string
  user_id: string
  period_type: ReviewType
  period: string // 'YYYY-MM' or 'YYYY-Q1'..'YYYY-Q4'
  strengths: string
  improvements: string
  goals: string
  comment: string
  kpi_total: number | null
  employee_can_view: boolean
  reviewed_by: string | null
  reviewed_by_name?: string
  created_at: string
}

export const REVIEW_MAX = 2000

export const quarterOf = (day: string) => `${day.slice(0, 4)}-Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`

/** First and last day of a review period. */
export function reviewRange(type: ReviewType, period: string): { from: string; to: string } {
  if (type === 'monthly') {
    const [y, m] = period.split('-').map(Number)
    return { from: `${period}-01`, to: `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` }
  }
  const y = Number(period.slice(0, 4))
  const q = Number(period.slice(6))
  const m1 = (q - 1) * 3 + 1
  const last = new Date(Date.UTC(y, m1 + 2, 0)).getUTCDate()
  return { from: `${y}-${String(m1).padStart(2, '0')}-01`, to: `${y}-${String(m1 + 2).padStart(2, '0')}-${String(last).padStart(2, '0')}` }
}

export const periodValid = (type: ReviewType, period: string) => (type === 'monthly' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}-Q[1-4]$/).test(period)

export function reviewProblem(r: { period_type: ReviewType; period: string; strengths: string; improvements: string; goals: string; comment: string }): string | null {
  if (!periodValid(r.period_type, r.period)) return r.period_type === 'monthly' ? 'Period must be a month, like 2026-12' : 'Period must be a quarter, like 2026-Q4'
  const texts = [r.strengths, r.improvements, r.goals, r.comment]
  if (texts.every((t) => !t.trim())) return 'Please write something in the review'
  if (texts.some((t) => t.length > REVIEW_MAX)) return `Each box can hold up to ${REVIEW_MAX} characters`
  return null
}

/** The newest review of each period (history is kept; the newest counts). */
export function latestReviews(list: PerformanceReview[]): PerformanceReview[] {
  const best = new Map<string, PerformanceReview>()
  for (const r of list) {
    const k = `${r.period_type}|${r.period}`
    const cur = best.get(k)
    if (!cur || r.created_at > cur.created_at) best.set(k, r)
  }
  return [...best.values()].sort((a, b) => b.period.localeCompare(a.period) || b.created_at.localeCompare(a.created_at))
}

/** Skills where the newest assessment is below its target. */
export function skillGaps(assessments: SkillAssessment[]): number {
  const newest = new Map<string, SkillAssessment>()
  for (const a of assessments) {
    const cur = newest.get(a.skill_id)
    if (!cur || a.assessed_on > cur.assessed_on || (a.assessed_on === cur.assessed_on && a.created_at > cur.created_at)) newest.set(a.skill_id, a)
  }
  return [...newest.values()].filter((a) => a.target_level != null && a.level < a.target_level).length
}

export interface DashboardRow {
  user_id: string
  present: number
  late: number
  absent: number
  working_days: number
  kpi_total: number | null
  gaps: number
  last_review: string | null // period of the newest review
}

export function dashboardRow(userId: string, sum: MonthSummary | undefined, kpiTotal: number | null, assessments: SkillAssessment[], reviews: PerformanceReview[]): DashboardRow {
  return {
    user_id: userId,
    present: sum?.present ?? 0,
    late: sum?.late ?? 0,
    absent: sum?.absent ?? 0,
    working_days: sum?.working_days ?? 0,
    kpi_total: kpiTotal,
    gaps: skillGaps(assessments),
    last_review: latestReviews(reviews)[0]?.period ?? null,
  }
}
