// Staff Management Stage C2: configurable KPIs. Nothing here is company policy: names, weights and targets are
// set by the Owner in the app. The starting list has weight 0 on purpose, so no score exists until the Owner chooses weights.
import type { MonthSummary } from './attendance'
import type { PerformanceRow } from './finance'
import type { SkillDepartment } from './competency'

/** Measures worked out from records the system already keeps. */
export const AUTO_METRICS = {
  attendance: { label: 'Attendance', help: 'Days present out of working days (approved leave is not counted against the person)' },
  punctuality: { label: 'Punctuality', help: 'Days on time out of days present' },
  on_time_delivery: { label: 'On-time delivery', help: 'Jobs on time out of jobs with a deadline. Delays caused by the customer or an outside cause do not count against the person' },
  quality: { label: 'Work quality', help: 'Completed jobs without a confirmed own-error or confirmed work issue' },
} as const
export type AutoMetric = keyof typeof AUTO_METRICS

export type KpiKind = 'auto' | 'manual'

export interface KpiDefinition {
  id: string
  name: string
  department: SkillDepartment // which kind of staff it applies to; 'all' = everyone
  kind: KpiKind
  metric: AutoMetric | null // set for auto KPIs only
  weight: number // 0 or more. Relative: weights are shared out, they need not add up to 100
  target: number // percent of the measure that earns a full score (100 = perfect). Manual KPIs ignore it
  sort: number
  active: boolean
}

export interface KpiScore {
  id: string
  user_id: string
  kpi_id: string
  period: string // 'YYYY-MM'
  score: number // 0-100
  note: string
  scored_by: string | null
  scored_by_name?: string
  created_at: string
}

/** Starting list the Owner can edit. Weight 0 = not counted until the Owner sets it. */
export const DEFAULT_KPIS: { name: string; department: SkillDepartment; kind: KpiKind; metric: AutoMetric | null }[] = [
  { name: 'Attendance', department: 'all', kind: 'auto', metric: 'attendance' },
  { name: 'Punctuality', department: 'all', kind: 'auto', metric: 'punctuality' },
  { name: 'On-time delivery', department: 'production', kind: 'auto', metric: 'on_time_delivery' },
  { name: 'Work quality', department: 'production', kind: 'auto', metric: 'quality' },
  { name: 'On-time delivery', department: 'designer', kind: 'auto', metric: 'on_time_delivery' },
  { name: 'Work quality', department: 'designer', kind: 'auto', metric: 'quality' },
  { name: 'Teamwork and attitude', department: 'all', kind: 'manual', metric: null },
]

export const periodOf = (day: string) => day.slice(0, 7)
export const periodRange = (period: string) => {
  const [y, m] = period.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, '0')}` }
}

/** A measure as a 0-1 share, or null when there is nothing to measure (never "0"). */
export function autoValue(metric: AutoMetric, sum: MonthSummary | undefined, perf: PerformanceRow[]): number | null {
  const jobs = perf.reduce(
    (a, r) => ({
      completed: a.completed + r.completed,
      on_time: a.on_time + r.on_time,
      late_other: a.late_other + r.late_other,
      bad: a.bad + r.revisions_own_error + r.issues_confirmed,
    }),
    { completed: 0, on_time: 0, late_other: 0, bad: 0 },
  )
  switch (metric) {
    case 'attendance': {
      const due = sum ? sum.working_days - sum.on_leave : 0
      return sum && due > 0 ? Math.min(1, sum.present / due) : null
    }
    case 'punctuality':
      return sum && sum.present > 0 ? (sum.present - sum.late) / sum.present : null
    case 'on_time_delivery': {
      const n = jobs.on_time + jobs.late_other
      return n > 0 ? jobs.on_time / n : null
    }
    case 'quality':
      return jobs.completed > 0 ? Math.max(0, 1 - jobs.bad / jobs.completed) : null
  }
}

export interface KpiResult {
  kpi: KpiDefinition
  /** 0-100, or null when there is no data / no manual score this period. */
  score: number | null
  /** The raw measure, for display: percent for auto KPIs. */
  measure: number | null
}

export interface KpiSummary {
  results: KpiResult[]
  /** Weighted average of the KPIs that have a score; null when nothing is weighted and scored. */
  total: number | null
  /** Weight share (0-1) that actually had a score; below 1 means the total leaves some KPIs out. */
  coverage: number
}

const clamp = (n: number) => Math.max(0, Math.min(100, n))
const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * KPIs that apply to a person: their department's plus those for everyone. Manual scores: the latest one for the period.
 * A KPI without data is left out of the total (and lowers `coverage`); it is never treated as zero.
 */
export function computeKpis(defs: KpiDefinition[], dept: SkillDepartment | null, sum: MonthSummary | undefined, perf: PerformanceRow[], scores: KpiScore[]): KpiSummary {
  const mine = defs.filter((d) => d.active && (d.department === 'all' || d.department === dept)).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
  const results: KpiResult[] = mine.map((kpi) => {
    if (kpi.kind === 'manual') {
      const latest = scores.filter((s) => s.kpi_id === kpi.id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
      return { kpi, score: latest ? latest.score : null, measure: latest ? latest.score : null }
    }
    const v = kpi.metric ? autoValue(kpi.metric, sum, perf) : null
    return { kpi, score: v == null ? null : round1(clamp((v * 100 * 100) / (kpi.target || 100))), measure: v == null ? null : round1(v * 100) }
  })
  const weighted = results.filter((r) => r.kpi.weight > 0)
  const totalW = weighted.reduce((a, r) => a + r.kpi.weight, 0)
  const scored = weighted.filter((r) => r.score != null)
  const scoredW = scored.reduce((a, r) => a + r.kpi.weight, 0)
  return {
    results,
    total: scoredW > 0 ? round1(scored.reduce((a, r) => a + (r.score as number) * r.kpi.weight, 0) / scoredW) : null,
    coverage: totalW > 0 ? scoredW / totalW : 0,
  }
}

export function kpiProblem(d: { name: string; kind: KpiKind; metric: AutoMetric | null; weight: number; target: number }): string | null {
  if (!d.name.trim() || d.name.length > 100) return 'KPI name is required (up to 100 characters)'
  if (d.kind === 'auto' && (!d.metric || !(d.metric in AUTO_METRICS))) return 'Choose what the KPI measures'
  if (d.kind === 'manual' && d.metric) return 'A manual KPI has no automatic measure'
  if (!Number.isFinite(d.weight) || d.weight < 0 || d.weight > 1000) return 'Weight must be 0 or more'
  if (!Number.isFinite(d.target) || d.target <= 0 || d.target > 100) return 'Target must be above 0 and at most 100 percent'
  return null
}
