// DEMO copy of Staff Management Stage D (migration 0017). MOCK data in the browser only; SQL is the real thing.
import { klDay } from '../lib/attendance'
import { DEFAULT_LEVELS, levelProblem, type CareerLevel, type StaffLevel } from '../lib/career'
import { ApiError, type CareerApi } from './contract'
import type { DemoApi, DemoDb } from './demo'

export interface CareerTables {
  career_levels: CareerLevel[]
  staff_levels: StaffLevel[]
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** Starting levels (Junior, Senior per department) with no criteria; nobody is placed in a level until the Owner does it. */
export function upgradeCareer(db: DemoDb): void {
  if (db.career_levels) return
  db.staff_levels = []
  db.career_levels = (['admin', 'designer', 'production'] as const).flatMap((department) =>
    DEFAULT_LEVELS.map((l) => ({ id: crypto.randomUUID(), department, name: l.name, rank: l.rank, description: '', min_months: null, min_kpi: null, min_avg_skill: null, active: true })),
  )
}

function ownerOnly(this: DemoApi, what: string) {
  const c = this.ctx()
  if (c.me.role !== 'owner') throw new ApiError(`Only the Owner can ${what}`)
  return c
}

export const demoCareer: CareerApi & ThisType<DemoApi> = {
  async listCareerLevels(this: DemoApi) {
    const { db, me } = this.ctx()
    return clone(db.career_levels.filter((l) => me.role === 'owner' || l.active).sort((a, b) => a.department.localeCompare(b.department) || a.rank - b.rank))
  },

  async saveCareerLevel(this: DemoApi, d) {
    const { db, me } = ownerOnly.call(this, 'change career levels')
    const problem = levelProblem(d)
    if (problem) throw new ApiError(problem)
    const name = d.name.trim()
    if (db.career_levels.some((x) => x.id !== d.id && x.department === d.department && x.name.toLowerCase() === name.toLowerCase())) throw new ApiError('This level already exists in that department')
    const fields = { department: d.department, name, rank: d.rank, description: (d.description ?? '').trim(), min_months: d.min_months, min_kpi: d.min_kpi, min_avg_skill: d.min_avg_skill }
    if (d.id) {
      const ex = db.career_levels.find((x) => x.id === d.id)
      if (!ex) throw new ApiError('Level not found')
      const before = { ...ex }
      Object.assign(ex, fields, { active: d.active ?? ex.active })
      this.audit(db, me, 'UPDATE', 'career_levels', ex.id, before, ex)
    } else {
      const row: CareerLevel = { id: crypto.randomUUID(), ...fields, active: d.active ?? true }
      db.career_levels.push(row)
      this.audit(db, me, 'INSERT', 'career_levels', row.id, null, row)
    }
    this.save(db)
  },

  async listStaffLevels(this: DemoApi, userId) {
    const { db, me } = this.ctx()
    if (me.role !== 'owner' && userId !== me.id) return []
    return clone(
      db.staff_levels
        .filter((s) => s.user_id === userId)
        .map((s) => ({ ...s, approved_by_name: db.users.find((u) => u.id === s.approved_by)?.full_name }))
        .sort((a, b) => b.effective_date.localeCompare(a.effective_date) || b.created_at.localeCompare(a.created_at)),
    )
  },

  async setStaffLevel(this: DemoApi, s) {
    const { db, me } = ownerOnly.call(this, 'change a staff level')
    const user = db.users.find((u) => u.id === s.user_id && u.active && u.role !== 'owner')
    if (!user) throw new ApiError('Staff member not found')
    const level = db.career_levels.find((l) => l.id === s.level_id && l.active)
    if (!level) throw new ApiError('Level not found or retired')
    if (level.department !== 'all' && level.department !== user.role) throw new ApiError('This level belongs to a different department')
    if (!s.effective_date || s.effective_date > klDay()) throw new ApiError('The effective date cannot be in the future')
    if (!s.reason.trim()) throw new ApiError('Please give a reason')
    const row: StaffLevel = { id: crypto.randomUUID(), user_id: s.user_id, level_id: s.level_id, effective_date: s.effective_date, reason: s.reason.trim(), approved_by: me.id, created_at: new Date().toISOString() }
    db.staff_levels.push(row)
    this.audit(db, me, 'INSERT', 'staff_levels', row.id, null, row)
    this.save(db)
  },
}
