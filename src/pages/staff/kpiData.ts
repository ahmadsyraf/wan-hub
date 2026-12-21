// Loads what the KPI maths needs for a date range (shared by reviews, the report and the Owner dashboard).
import { api } from '../../data/api'
import { departmentOf } from '../../lib/competency'
import { computeKpis, type KpiSummary } from '../../lib/kpi'
import type { Role } from '../../lib/permissions'

/** KPI result of one person over a range. Manual scores whose month falls inside the range are used (newest per KPI). */
export async function kpiFor(userId: string, role: Role, from: string, to: string): Promise<KpiSummary> {
  const [defs, sums, perf, scores] = await Promise.all([api.listKpiDefs(), api.getAttendanceSummary(from, to), api.getStaffPerformance(from, to), api.listKpiScores(userId)])
  return computeKpis(defs, departmentOf(role), sums.find((s) => s.user_id === userId), perf.filter((r) => r.user_id === userId), scores.filter((s) => s.period >= from.slice(0, 7) && s.period <= to.slice(0, 7)))
}
