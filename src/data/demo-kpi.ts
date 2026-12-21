// DEMO copy of Staff Management Stage C2 (migration 0015). MOCK data in the browser only; SQL is the real thing.
import { DEFAULT_KPIS, kpiProblem, type KpiDefinition, type KpiScore } from '../lib/kpi'
import { ApiError, type KpiApi } from './contract'
import type { DemoApi, DemoDb } from './demo'

export interface KpiTables {
  kpi_defs: KpiDefinition[]
  kpi_scores: KpiScore[]
}

const uid = () => crypto.randomUUID()
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** Adds the 0015 tables to older demo data. The starting KPIs have weight 0: nothing is counted until the Owner sets weights. */
export function upgradeKpi(db: DemoDb): void {
  if (db.kpi_defs) return
  db.kpi_scores = []
  db.kpi_defs = DEFAULT_KPIS.map((k, i) => ({ id: uid(), ...k, weight: 0, target: 100, sort: (i + 1) * 10, active: true }))
}

function ownerOnly(this: DemoApi, what: string) {
  const c = this.ctx()
  if (c.me.role !== 'owner') throw new ApiError(`Only the Owner can ${what}`)
  return c
}

export const demoKpi: KpiApi & ThisType<DemoApi> = {
  async listKpiDefs(this: DemoApi) {
    const { db, me } = this.ctx()
    return clone(db.kpi_defs.filter((d) => me.role === 'owner' || d.active).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)))
  },

  async saveKpiDef(this: DemoApi, d) {
    const { db, me } = ownerOnly.call(this, 'change KPIs')
    const problem = kpiProblem(d)
    if (problem) throw new ApiError(problem)
    const name = d.name.trim()
    if (db.kpi_defs.some((x) => x.id !== d.id && x.department === d.department && x.name.toLowerCase() === name.toLowerCase())) throw new ApiError('This KPI already exists in that department')
    if (d.id) {
      const ex = db.kpi_defs.find((x) => x.id === d.id)
      if (!ex) throw new ApiError('KPI not found')
      const before = { ...ex }
      Object.assign(ex, { name, department: d.department, kind: d.kind, metric: d.metric, weight: d.weight, target: d.target, sort: d.sort ?? ex.sort, active: d.active ?? ex.active })
      this.audit(db, me, 'UPDATE', 'kpi_definitions', ex.id, before, ex)
    } else {
      const row: KpiDefinition = { id: uid(), name, department: d.department, kind: d.kind, metric: d.metric, weight: d.weight, target: d.target, sort: d.sort ?? 100, active: d.active ?? true }
      db.kpi_defs.push(row)
      this.audit(db, me, 'INSERT', 'kpi_definitions', row.id, null, row)
    }
    this.save(db)
  },

  async listKpiScores(this: DemoApi, userId) {
    const { db, me } = this.ctx()
    if (me.role !== 'owner' && userId !== me.id) return []
    return clone(
      db.kpi_scores
        .filter((s) => s.user_id === userId)
        .map((s) => ({ ...s, scored_by_name: db.users.find((u) => u.id === s.scored_by)?.full_name }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    )
  },

  async scoreKpi(this: DemoApi, s) {
    const { db, me } = ownerOnly.call(this, 'score KPIs')
    if (!db.users.some((u) => u.id === s.user_id && u.active && u.role !== 'owner')) throw new ApiError('Staff member not found')
    if (!db.kpi_defs.some((d) => d.id === s.kpi_id && d.active && d.kind === 'manual')) throw new ApiError('Only an active manual KPI can be scored by hand')
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s.period)) throw new ApiError('Period must be a month, like 2026-12')
    if (!Number.isFinite(s.score) || s.score < 0 || s.score > 100) throw new ApiError('Score must be from 0 to 100')
    const row: KpiScore = { id: uid(), user_id: s.user_id, kpi_id: s.kpi_id, period: s.period, score: s.score, note: s.note.trim(), scored_by: me.id, created_at: new Date().toISOString() }
    db.kpi_scores.push(row)
    this.audit(db, me, 'INSERT', 'kpi_scores', row.id, null, row)
    this.save(db)
  },
}
