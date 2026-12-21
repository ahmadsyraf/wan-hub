// Staff Management Stage D in demo mode: career levels.
import { beforeEach, describe, expect, it } from 'vitest'
import type { SkillAssessment } from '../lib/competency'
import { averageSkill, currentLevel, levelProblem, monthsBetween, nextLevel, readiness, type CareerLevel, type StaffLevel } from '../lib/career'
import { klDay } from '../lib/attendance'
import { freshApi, login } from './helpers'

const lvl = (o: Partial<CareerLevel>): CareerLevel => ({ id: 'x', department: 'production', name: 'L', rank: 1, description: '', min_months: null, min_kpi: null, min_avg_skill: null, active: true, ...o })

describe('Career helpers', () => {
  it('whole months between two days', () => {
    expect(monthsBetween('2026-01-15', '2026-02-14')).toBe(0)
    expect(monthsBetween('2026-01-15', '2026-02-15')).toBe(1)
    expect(monthsBetween('2025-03-01', '2026-12-21')).toBe(21)
    expect(monthsBetween('2026-12-21', '2026-01-01')).toBe(0)
  })

  it('next level is the lowest rank above the current one, in the right department, active only', () => {
    const levels = [lvl({ id: 'a', rank: 1, name: 'Junior' }), lvl({ id: 'b', rank: 2, name: 'Senior' }), lvl({ id: 'c', rank: 3, name: 'Lead', active: false }), lvl({ id: 'd', rank: 2, name: 'Designer senior', department: 'designer' })]
    expect(nextLevel(levels, 'production', null)?.id).toBe('a')
    expect(nextLevel(levels, 'production', levels[0])?.id).toBe('b')
    expect(nextLevel(levels, 'production', levels[1])).toBeNull() // the retired level is skipped
    expect(nextLevel(levels, 'designer', null)?.id).toBe('d')
  })

  it('readiness uses only criteria the Owner set; missing data is "no data", never a pass', () => {
    const next = lvl({ min_months: 12, min_kpi: 80, min_avg_skill: 3 })
    expect(readiness(next, { monthsInLevel: 14, kpi: 85, avgSkill: 3.5 }).ready).toBe(true)
    const r = readiness(next, { monthsInLevel: 14, kpi: 70, avgSkill: null })
    expect(r.ready).toBe(false)
    expect(r.checks.map((c) => c.status)).toEqual(['met', 'not_met', 'no_data'])
    expect(readiness(lvl({ min_kpi: 80 }), { monthsInLevel: null, kpi: 90, avgSkill: null }).checks).toHaveLength(1) // other criteria are not checked
    expect(readiness(lvl({}), { monthsInLevel: 99, kpi: 99, avgSkill: 5 })).toEqual({ checks: [], ready: false }) // no criteria: never "ready" on its own
    expect(readiness(null, { monthsInLevel: 1, kpi: 1, avgSkill: 1 }).ready).toBe(false)
  })

  it('current level is the newest by effective date; average skill uses the newest level of each skill', () => {
    const s = (id: string, effective_date: string, created_at: string): StaffLevel => ({ id, user_id: 'u', level_id: id, effective_date, reason: 'r', approved_by: null, created_at })
    expect(currentLevel([s('a', '2025-01-01', '2025-01-01T00:00:00Z'), s('b', '2026-06-01', '2026-06-01T00:00:00Z')])?.level_id).toBe('b')
    expect(currentLevel([])).toBeNull()
    const a = (skill_id: string, level: number, assessed_on: string): SkillAssessment => ({ id: skill_id + assessed_on, user_id: 'u', skill_id, level, target_level: null, assessed_on, assessed_by: null, evidence: '', training_needed: '', source: 'assessment', created_at: `${assessed_on}T00:00:00Z` })
    expect(averageSkill([a('s1', 1, '2026-01-01'), a('s1', 3, '2026-06-01'), a('s2', 4, '2026-02-01')])).toBe(3.5)
    expect(averageSkill([])).toBeNull()
  })

  it('checks a level before saving', () => {
    expect(levelProblem({ name: '', rank: 1, min_months: null, min_kpi: null, min_avg_skill: null })).toMatch(/name/)
    expect(levelProblem({ name: 'x', rank: 0, min_months: null, min_kpi: null, min_avg_skill: null })).toMatch(/Rank/)
    expect(levelProblem({ name: 'x', rank: 1, min_months: -1, min_kpi: null, min_avg_skill: null })).toMatch(/Months/)
    expect(levelProblem({ name: 'x', rank: 1, min_months: null, min_kpi: 101, min_avg_skill: null })).toMatch(/KPI/)
    expect(levelProblem({ name: 'x', rank: 1, min_months: null, min_kpi: null, min_avg_skill: 6 })).toMatch(/skill/)
    expect(levelProblem({ name: 'x', rank: 2, min_months: 12, min_kpi: 80, min_avg_skill: 3 })).toBeNull()
  })
})

describe('Career levels (demo)', () => {
  let api: ReturnType<typeof freshApi>
  beforeEach(() => {
    api = freshApi()
  })

  it('starts with Junior and Senior per department, no criteria, nobody placed', async () => {
    await login(api, 'owner')
    const levels = await api.listCareerLevels()
    expect(levels).toHaveLength(6)
    expect(levels.every((l) => l.min_months == null && l.min_kpi == null && l.min_avg_skill == null)).toBe(true)
    expect(await api.listStaffLevels('u-prod1')).toEqual([])
  })

  it('only the Owner edits levels; names are unique per department; values are validated', async () => {
    await login(api, 'owner')
    const junior = (await api.listCareerLevels()).find((l) => l.department === 'production' && l.name === 'Junior')!
    const { id, department, name, rank } = junior
    await api.saveCareerLevel({ id, department, name, rank, min_months: 6, min_kpi: 75, min_avg_skill: 2.5 })
    expect((await api.listCareerLevels()).find((l) => l.id === id)).toMatchObject({ min_months: 6, min_kpi: 75, min_avg_skill: 2.5 })
    await expect(api.saveCareerLevel({ department: 'production', name: 'junior', rank: 3, min_months: null, min_kpi: null, min_avg_skill: null })).rejects.toThrow(/already exists/)
    await expect(api.saveCareerLevel({ department: 'production', name: 'Lead', rank: 3, min_months: null, min_kpi: 150, min_avg_skill: null })).rejects.toThrow(/KPI/)
    await api.saveCareerLevel({ department: 'production', name: 'Lead', rank: 3, min_months: null, min_kpi: null, min_avg_skill: null })
    await login(api, 'production1')
    await expect(api.saveCareerLevel({ id, department, name, rank, min_months: 0, min_kpi: 0, min_avg_skill: 0 })).rejects.toThrow(/Owner/)
    await login(api, 'admin')
    await expect(api.saveCareerLevel({ department: 'admin', name: 'Boss', rank: 9, min_months: null, min_kpi: null, min_avg_skill: null })).rejects.toThrow(/Owner/)
  })

  it('only the Owner records a level, with a reason, in the right department, never in the future; history is kept', async () => {
    await login(api, 'owner')
    const levels = await api.listCareerLevels()
    const pj = levels.find((l) => l.department === 'production' && l.name === 'Junior')!
    const ps = levels.find((l) => l.department === 'production' && l.name === 'Senior')!
    const dj = levels.find((l) => l.department === 'designer' && l.name === 'Junior')!
    const today = klDay()
    await api.setStaffLevel({ user_id: 'u-prod1', level_id: pj.id, effective_date: '2024-03-01', reason: 'Joined as junior' })
    await api.setStaffLevel({ user_id: 'u-prod1', level_id: ps.id, effective_date: today, reason: 'Passed assessment' })
    const h = await api.listStaffLevels('u-prod1')
    expect(h.map((x) => x.level_id)).toEqual([ps.id, pj.id]) // newest first; the older entry is kept
    await expect(api.setStaffLevel({ user_id: 'u-prod1', level_id: dj.id, effective_date: today, reason: 'x' })).rejects.toThrow(/different department/)
    await expect(api.setStaffLevel({ user_id: 'u-prod1', level_id: ps.id, effective_date: '2999-01-01', reason: 'x' })).rejects.toThrow(/future/)
    await expect(api.setStaffLevel({ user_id: 'u-prod1', level_id: ps.id, effective_date: today, reason: '  ' })).rejects.toThrow(/reason/)
    await expect(api.setStaffLevel({ user_id: 'u-owner', level_id: ps.id, effective_date: today, reason: 'x' })).rejects.toThrow(/not found/)
    await api.saveCareerLevel({ id: ps.id, department: 'production', name: 'Senior', rank: 2, min_months: null, min_kpi: null, min_avg_skill: null, active: false })
    await expect(api.setStaffLevel({ user_id: 'u-prod2', level_id: ps.id, effective_date: today, reason: 'x' })).rejects.toThrow(/retired/)
  })

  it('staff see only their own level history; others cannot record', async () => {
    await login(api, 'owner')
    const pj = (await api.listCareerLevels()).find((l) => l.department === 'production' && l.name === 'Junior')!
    const entry = { level_id: pj.id, effective_date: klDay(), reason: 'Start' }
    await api.setStaffLevel({ user_id: 'u-prod1', ...entry })
    await api.setStaffLevel({ user_id: 'u-prod2', ...entry })
    await login(api, 'production1')
    expect(await api.listStaffLevels('u-prod1')).toHaveLength(1)
    expect(await api.listStaffLevels('u-prod2')).toEqual([])
    await expect(api.setStaffLevel({ user_id: 'u-prod1', ...entry })).rejects.toThrow(/Owner/)
    await login(api, 'admin')
    expect(await api.listStaffLevels('u-prod1')).toEqual([])
    await expect(api.setStaffLevel({ user_id: 'u-prod1', ...entry })).rejects.toThrow(/Owner/)
  })
})
