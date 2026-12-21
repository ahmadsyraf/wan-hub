// Staff Management Stage D: career levels (junior to senior). Roles never change; only the level does.
// Level names and criteria are set by the Owner and are only a SUGGESTION: a promotion is always the Owner's decision.
import type { SkillAssessment, SkillDepartment } from './competency'

export interface CareerLevel {
  id: string
  department: SkillDepartment // 'all' = usable for every department
  name: string
  rank: number // order inside a department: 1 is the lowest
  description: string
  min_months: number | null // suggested: months spent in the level before the next one
  min_kpi: number | null // suggested: KPI result (0-100) over the last 3 months
  min_avg_skill: number | null // suggested: average of the latest skill levels (0-5)
  active: boolean
}

export interface StaffLevel {
  id: string
  user_id: string
  level_id: string
  effective_date: string
  reason: string
  approved_by: string | null
  approved_by_name?: string
  created_at: string
}

/** Starting levels the Owner can rename, reorder or retire. No criteria are assumed. */
export const DEFAULT_LEVELS = [
  { name: 'Junior', rank: 1 },
  { name: 'Senior', rank: 2 },
]

export const newestFirst = <T extends { effective_date: string; created_at: string }>(a: T, b: T) => b.effective_date.localeCompare(a.effective_date) || b.created_at.localeCompare(a.created_at)

export const currentLevel = (history: StaffLevel[]): StaffLevel | null => [...history].sort(newestFirst)[0] ?? null

/** Whole months between two YYYY-MM-DD days. */
export function monthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return Math.max(0, (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0))
}

/** Levels a person of this department can hold, lowest first. */
export const levelsFor = (levels: CareerLevel[], dept: SkillDepartment | null) =>
  levels.filter((l) => l.active && (l.department === 'all' || l.department === dept)).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))

/** The next level up: the lowest rank above the current one (or the lowest level if none is set yet). */
export function nextLevel(levels: CareerLevel[], dept: SkillDepartment | null, current: CareerLevel | null): CareerLevel | null {
  const list = levelsFor(levels, dept)
  return (current ? list.find((l) => l.rank > current.rank) : list[0]) ?? null
}

/** Average of the newest level of each assessed skill; null when nothing is assessed. */
export function averageSkill(assessments: SkillAssessment[]): number | null {
  const newest = new Map<string, SkillAssessment>()
  for (const a of assessments) {
    const cur = newest.get(a.skill_id)
    if (!cur || a.assessed_on > cur.assessed_on || (a.assessed_on === cur.assessed_on && a.created_at > cur.created_at)) newest.set(a.skill_id, a)
  }
  const v = [...newest.values()]
  return v.length ? Math.round((v.reduce((s, a) => s + a.level, 0) / v.length) * 10) / 10 : null
}

export type CheckStatus = 'met' | 'not_met' | 'no_data'
export interface ReadinessCheck {
  key: 'months' | 'kpi' | 'skill'
  label: string
  required: number
  actual: number | null
  status: CheckStatus
}

/**
 * Compares a person with the criteria of the level they could move UP to. Only criteria the Owner configured are checked.
 * Missing data is "no data", never a pass or a fail. This never promotes anyone: it only helps the Owner decide.
 */
export function readiness(next: CareerLevel | null, input: { monthsInLevel: number | null; kpi: number | null; avgSkill: number | null }): { checks: ReadinessCheck[]; ready: boolean } {
  if (!next) return { checks: [], ready: false }
  const mk = (key: ReadinessCheck['key'], label: string, required: number | null, actual: number | null): ReadinessCheck[] =>
    required == null ? [] : [{ key, label, required, actual, status: actual == null ? 'no_data' : actual >= required ? 'met' : 'not_met' }]
  const checks = [...mk('months', 'Months in current level', next.min_months, input.monthsInLevel), ...mk('kpi', 'KPI result (last 3 months)', next.min_kpi, input.kpi), ...mk('skill', 'Average skill level', next.min_avg_skill, input.avgSkill)]
  return { checks, ready: checks.length > 0 && checks.every((c) => c.status === 'met') }
}

export function levelProblem(d: { name: string; rank: number; min_months: number | null; min_kpi: number | null; min_avg_skill: number | null }): string | null {
  if (!d.name.trim() || d.name.length > 100) return 'Level name is required (up to 100 characters)'
  if (!Number.isInteger(d.rank) || d.rank < 1 || d.rank > 50) return 'Rank must be a whole number from 1 to 50'
  if (d.min_months != null && (!Number.isInteger(d.min_months) || d.min_months < 0 || d.min_months > 240)) return 'Months must be a whole number from 0 to 240'
  if (d.min_kpi != null && (!(d.min_kpi >= 0) || d.min_kpi > 100)) return 'KPI result must be from 0 to 100'
  if (d.min_avg_skill != null && (!(d.min_avg_skill >= 0) || d.min_avg_skill > 5)) return 'Average skill must be from 0 to 5'
  return null
}
