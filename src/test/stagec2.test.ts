// Staff Management Stage C2 in demo mode: configurable KPIs.
import { beforeEach, describe, expect, it } from 'vitest'
import type { MonthSummary } from '../lib/attendance'
import type { PerformanceRow } from '../lib/finance'
import { autoValue, computeKpis, kpiProblem, periodRange, type KpiDefinition, type KpiScore } from '../lib/kpi'
import { freshApi, login } from './helpers'

const sum = (o: Partial<MonthSummary> = {}): MonthSummary => ({ user_id: 'u', working_days: 20, present: 18, late: 2, absent: 0, on_leave: 2, worked_min: 0, extra_min: 0, unverified: 0, ...o })
const perf = (o: Partial<PerformanceRow> = {}): PerformanceRow => ({ user_id: 'u', job_type: 'production', completed: 10, on_time: 8, late_customer: 1, late_external: 0, late_other: 2, no_deadline: 0, moved_off: 0, steps_done: 0, revisions_own_error: 1, issues_confirmed: 1, ...o })
const def = (o: Partial<KpiDefinition>): KpiDefinition => ({ id: 'k', name: 'K', department: 'all', kind: 'auto', metric: 'attendance', weight: 1, target: 100, sort: 10, active: true, ...o })

describe('KPI maths', () => {
  it('measures from records; "no data" is null, never zero', () => {
    expect(autoValue('attendance', sum(), [])).toBeCloseTo(1) // 18 of (20 - 2 leave)
    expect(autoValue('punctuality', sum(), [])).toBeCloseTo(16 / 18)
    expect(autoValue('on_time_delivery', undefined, [perf()])).toBeCloseTo(0.8) // customer delay is not counted against the person
    expect(autoValue('quality', undefined, [perf()])).toBeCloseTo(0.8)
    expect(autoValue('attendance', undefined, [])).toBeNull()
    expect(autoValue('punctuality', sum({ present: 0 }), [])).toBeNull()
    expect(autoValue('on_time_delivery', undefined, [])).toBeNull()
    expect(autoValue('quality', undefined, [perf({ completed: 0 })])).toBeNull()
  })

  it('weights are relative; missing data leaves a KPI out and lowers coverage; weight 0 is not counted', () => {
    const defs = [
      def({ id: 'a', metric: 'attendance', weight: 1, sort: 10 }),
      def({ id: 'p', metric: 'punctuality', weight: 3, sort: 20 }),
      def({ id: 'd', metric: 'on_time_delivery', weight: 6, sort: 30 }), // no jobs: no data
      def({ id: 'z', metric: 'quality', weight: 0, sort: 40 }),
    ]
    const r = computeKpis(defs, 'production', sum(), [], [])
    expect(r.results.find((x) => x.kpi.id === 'a')?.score).toBe(100)
    expect(r.results.find((x) => x.kpi.id === 'd')?.score).toBeNull()
    expect(r.total).toBeCloseTo((100 * 1 + 88.9 * 3) / 4, 0)
    expect(r.coverage).toBeCloseTo(0.4)
    expect(computeKpis(defs.map((d) => ({ ...d, weight: 0 })), 'production', sum(), [], []).total).toBeNull() // nothing weighted: no score
  })

  it('target below 100 gives a full score earlier; department filter; manual KPI uses the newest score of the month', () => {
    const defs = [
      def({ id: 'a', metric: 'punctuality', target: 80, weight: 1 }),
      def({ id: 'x', name: 'Design only', department: 'designer', weight: 1 }),
      def({ id: 'm', name: 'Teamwork', kind: 'manual', metric: null, weight: 1, sort: 50 }),
      def({ id: 'r', name: 'Retired', active: false }),
    ]
    const s = (id: string, score: number, created_at: string): KpiScore => ({ id, user_id: 'u', kpi_id: 'm', period: '2026-12', score, note: '', scored_by: null, created_at })
    const r = computeKpis(defs, 'production', sum(), [], [s('1', 60, '2026-12-05T00:00:00Z'), s('2', 90, '2026-12-20T00:00:00Z')])
    expect(r.results.map((x) => x.kpi.id)).toEqual(['a', 'm']) // designer-only and retired ones are left out
    expect(r.results[0].score).toBe(100) // 88.9% against a target of 80% is a full score
    expect(r.results[1].score).toBe(90)
    expect(computeKpis(defs, null, sum(), [], []).results.map((x) => x.kpi.id)).toEqual(['a', 'm']) // the Owner's own record: only "everyone" KPIs
  })

  it('checks a KPI before saving and finds month ends', () => {
    expect(kpiProblem({ name: 'x', kind: 'auto', metric: null, weight: 1, target: 100 })).toMatch(/measures/)
    expect(kpiProblem({ name: 'x', kind: 'manual', metric: 'quality', weight: 1, target: 100 })).toMatch(/manual/)
    expect(kpiProblem({ name: 'x', kind: 'manual', metric: null, weight: -1, target: 100 })).toMatch(/Weight/)
    expect(kpiProblem({ name: 'x', kind: 'manual', metric: null, weight: 1, target: 0 })).toMatch(/Target/)
    expect(kpiProblem({ name: 'x', kind: 'manual', metric: null, weight: 1, target: 100 })).toBeNull()
    expect(periodRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })
})

describe('KPI backend (demo)', () => {
  let api: ReturnType<typeof freshApi>
  beforeEach(() => {
    api = freshApi()
  })

  it('starts with an editable list at weight 0 (no policy is assumed)', async () => {
    await login(api, 'owner')
    const defs = await api.listKpiDefs()
    expect(defs.length).toBeGreaterThanOrEqual(5)
    expect(defs.every((d) => d.weight === 0)).toBe(true)
  })

  it('only the Owner edits KPIs; names are unique per department; weights are validated', async () => {
    await login(api, 'owner')
    const att = (await api.listKpiDefs()).find((d) => d.metric === 'attendance')!
    await api.saveKpiDef({ ...att, weight: 20, target: 95 })
    expect((await api.listKpiDefs()).find((d) => d.id === att.id)).toMatchObject({ weight: 20, target: 95 })
    await expect(api.saveKpiDef({ name: 'attendance', department: 'all', kind: 'auto', metric: 'attendance', weight: 1, target: 100 })).rejects.toThrow(/already exists/)
    await expect(api.saveKpiDef({ name: 'Bad', department: 'all', kind: 'manual', metric: null, weight: -5, target: 100 })).rejects.toThrow(/Weight/)
    await api.saveKpiDef({ ...att, weight: 20, target: 95, active: false })
    await login(api, 'production1')
    expect((await api.listKpiDefs()).some((d) => d.id === att.id)).toBe(false) // retired KPIs are hidden from staff
    await expect(api.saveKpiDef({ ...att, weight: 99 })).rejects.toThrow(/Owner/)
    await login(api, 'admin')
    await expect(api.saveKpiDef({ ...att, weight: 99 })).rejects.toThrow(/Owner/)
  })

  it('manual scores: Owner only, 0-100, manual KPIs only; history kept; staff see only their own', async () => {
    await login(api, 'owner')
    const manual = (await api.listKpiDefs()).find((d) => d.kind === 'manual')!
    const auto = (await api.listKpiDefs()).find((d) => d.kind === 'auto')!
    const s = { user_id: 'u-prod1', kpi_id: manual.id, period: '2026-12', score: 70, note: 'Good attitude' }
    await api.scoreKpi(s)
    await api.scoreKpi({ ...s, score: 85 })
    expect((await api.listKpiScores('u-prod1')).map((x) => x.score).sort()).toEqual([70, 85]) // both kept
    await expect(api.scoreKpi({ ...s, score: 101 })).rejects.toThrow(/0 to 100/)
    await expect(api.scoreKpi({ ...s, period: '2026-13' })).rejects.toThrow(/month/)
    await expect(api.scoreKpi({ ...s, kpi_id: auto.id })).rejects.toThrow(/manual/)
    await expect(api.scoreKpi({ ...s, user_id: 'u-owner' })).rejects.toThrow(/not found/)
    await api.scoreKpi({ ...s, user_id: 'u-prod2', score: 50 })
    await login(api, 'production1')
    expect((await api.listKpiScores('u-prod1')).length).toBe(2)
    expect(await api.listKpiScores('u-prod2')).toEqual([])
    await expect(api.scoreKpi(s)).rejects.toThrow(/Owner/)
    await login(api, 'admin')
    await expect(api.scoreKpi(s)).rejects.toThrow(/Owner/)
    expect(await api.listKpiScores('u-prod1')).toEqual([])
  })
})
