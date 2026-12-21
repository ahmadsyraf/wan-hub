// DEMO copy of Staff Management Stage E (migration 0018). MOCK data in the browser only; SQL is the real thing.
import { klDay } from '../lib/attendance'
import { bandProblem, bonusProblem, changeProblem, salaryOn, type Bonus, type SalaryBand, type SalaryChange } from '../lib/compensation'
import { ApiError, type CompensationApi } from './contract'
import type { DemoApi, DemoDb } from './demo'

export interface CompTables {
  salary_bands: SalaryBand[]
  salary_changes: SalaryChange[]
  bonuses: Bonus[]
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** No band, salary or bonus is assumed: the Owner types every figure. */
export function upgradeComp(db: DemoDb): void {
  db.salary_bands ??= []
  db.salary_changes ??= []
  db.bonuses ??= []
}

function ownerOnly(this: DemoApi, what: string) {
  const c = this.ctx()
  if (c.me.role !== 'owner') throw new ApiError(`Only the Owner can ${what}`)
  return c
}

const nameOf = (db: DemoDb, id: string | null) => db.users.find((u) => u.id === id)?.full_name

export const demoComp: CompensationApi & ThisType<DemoApi> = {
  async listSalaryBands(this: DemoApi) {
    const { db, me } = this.ctx()
    return me.role === 'owner' ? clone(db.salary_bands) : []
  },

  async saveSalaryBand(this: DemoApi, b) {
    const { db, me } = ownerOnly.call(this, 'set salary bands')
    if (!db.career_levels.some((l) => l.id === b.level_id)) throw new ApiError('Level not found')
    const problem = bandProblem(b.min_salary, b.max_salary)
    if (problem) throw new ApiError(problem)
    const ex = db.salary_bands.find((x) => x.level_id === b.level_id)
    if (ex) {
      const before = { ...ex }
      Object.assign(ex, { min_salary: b.min_salary, max_salary: b.max_salary })
      this.audit(db, me, 'UPDATE', 'salary_bands', ex.id, before, ex)
    } else {
      const row: SalaryBand = { id: crypto.randomUUID(), level_id: b.level_id, min_salary: b.min_salary, max_salary: b.max_salary }
      db.salary_bands.push(row)
      this.audit(db, me, 'INSERT', 'salary_bands', row.id, null, row)
    }
    this.save(db)
  },

  async listSalaryChanges(this: DemoApi, userId) {
    const { db, me } = this.ctx()
    if (me.role !== 'owner' && userId !== me.id) return []
    return clone(
      db.salary_changes
        .filter((c) => c.user_id === userId)
        .map((c) => ({ ...c, approved_by_name: nameOf(db, c.approved_by) }))
        .sort((a, b) => b.effective_date.localeCompare(a.effective_date) || b.created_at.localeCompare(a.created_at)),
    )
  },

  async listAllSalaryChanges(this: DemoApi) {
    const { db, me } = this.ctx()
    return me.role === 'owner' ? clone(db.salary_changes) : []
  },

  async recordSalaryChange(this: DemoApi, c) {
    const { db, me } = ownerOnly.call(this, 'record a salary change')
    if (!db.users.some((u) => u.id === c.user_id && u.active && u.role !== 'owner')) throw new ApiError('Staff member not found')
    const problem = changeProblem(c, klDay())
    if (problem) throw new ApiError(problem)
    if (c.level_id && !db.career_levels.some((l) => l.id === c.level_id)) throw new ApiError('Level not found')
    const old = salaryOn(db.salary_changes.filter((x) => x.user_id === c.user_id), c.effective_date)
    const row: SalaryChange = { id: crypto.randomUUID(), user_id: c.user_id, effective_date: c.effective_date, old_amount: old?.new_amount ?? null, new_amount: c.new_amount, kind: c.kind, level_id: c.level_id, reason: c.reason.trim(), approved_by: me.id, created_at: new Date().toISOString() }
    db.salary_changes.push(row)
    this.audit(db, me, 'INSERT', 'salary_changes', row.id, null, row)
    this.save(db)
  },

  async listBonuses(this: DemoApi, userId) {
    const { db, me } = this.ctx()
    if (me.role !== 'owner' && userId !== me.id) return []
    return clone(
      db.bonuses
        .filter((b) => b.user_id === userId)
        .map((b) => ({ ...b, approved_by_name: nameOf(db, b.approved_by) }))
        .sort((a, b) => b.awarded_on.localeCompare(a.awarded_on) || b.created_at.localeCompare(a.created_at)),
    )
  },

  async recordBonus(this: DemoApi, b) {
    const { db, me } = ownerOnly.call(this, 'record a bonus')
    if (!db.users.some((u) => u.id === b.user_id && u.active && u.role !== 'owner')) throw new ApiError('Staff member not found')
    const problem = bonusProblem(b, klDay())
    if (problem) throw new ApiError(problem)
    const row: Bonus = { id: crypto.randomUUID(), user_id: b.user_id, awarded_on: b.awarded_on, amount: b.amount, reason: b.reason.trim(), approved_by: me.id, created_at: new Date().toISOString() }
    db.bonuses.push(row)
    this.audit(db, me, 'INSERT', 'bonuses', row.id, null, row)
    this.save(db)
  },
}
