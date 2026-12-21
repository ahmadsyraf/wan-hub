// Staff Management Stage E in demo mode: salary history, bonuses, bands, increment simulator.
import { beforeEach, describe, expect, it } from 'vitest'
import { klDay } from '../lib/attendance'
import { bandProblem, bandStatus, bonusProblem, changeProblem, salaryOn, simulate, type SalaryBand, type SalaryChange } from '../lib/compensation'
import { freshApi, login } from './helpers'

const band: SalaryBand = { id: 'b', level_id: 'l', min_salary: 2000, max_salary: 3000 }
const chg = (o: Partial<SalaryChange>): SalaryChange => ({ id: 'c', user_id: 'u', effective_date: '2026-01-01', old_amount: null, new_amount: 2500, kind: 'increment', level_id: null, reason: 'r', approved_by: null, created_at: '2026-01-01T00:00:00Z', ...o })

describe('Compensation helpers', () => {
  it('salary in force: newest change whose date has come; future changes are scheduled, not current', () => {
    const list = [chg({ id: '1', effective_date: '2025-01-01', new_amount: 2000 }), chg({ id: '2', effective_date: '2026-06-01', new_amount: 2400 }), chg({ id: '3', effective_date: '2027-01-01', new_amount: 2800 })]
    expect(salaryOn(list, '2026-12-21')?.new_amount).toBe(2400)
    expect(salaryOn(list, '2027-01-01')?.new_amount).toBe(2800)
    expect(salaryOn(list, '2024-01-01')).toBeNull()
  })

  it('band status; no band or no salary is never "within"', () => {
    expect(bandStatus(2500, band)).toBe('within')
    expect(bandStatus(2000, band)).toBe('within')
    expect(bandStatus(1999.99, band)).toBe('below')
    expect(bandStatus(3000.01, band)).toBe('above')
    expect(bandStatus(2500, undefined)).toBe('no_band')
    expect(bandStatus(null, band)).toBe('no_band')
  })

  it('simulator: only the percentages the Owner typed; unchanged rows cost nothing; totals add up', () => {
    const r = simulate([
      { user_id: 'a', current: 2000, pct: 10, band },
      { user_id: 'b', current: 2900, pct: 5, band },
      { user_id: 'c', current: 2500, pct: null, band },
      { user_id: 'd', current: null, pct: 8, band },
    ])
    expect(r.rows.map((x) => x.proposed)).toEqual([2200, 3045, null, null])
    expect(r.rows.map((x) => x.status)).toEqual(['within', 'above', 'within', 'no_band'])
    expect(r.extraMonthly).toBe(345)
    expect(r.extraYearly).toBe(4140)
    expect(simulate([]).extraMonthly).toBe(0)
  })

  it('checks figures before saving', () => {
    const today = '2026-12-21'
    expect(changeProblem({ new_amount: 0, reason: 'x', effective_date: today }, today)).toMatch(/above zero/)
    expect(changeProblem({ new_amount: 2000, reason: ' ', effective_date: today }, today)).toMatch(/reason/)
    expect(changeProblem({ new_amount: 2000, reason: 'x', effective_date: '2999-01-01' }, today)).toMatch(/Invalid/)
    expect(changeProblem({ new_amount: 2000, reason: 'x', effective_date: '2027-01-01' }, today)).toBeNull() // scheduled increment is allowed
    expect(bonusProblem({ amount: 500, reason: 'x', awarded_on: '2027-01-01' }, today)).toMatch(/future/)
    expect(bonusProblem({ amount: -1, reason: 'x', awarded_on: today }, today)).toMatch(/above zero/)
    expect(bonusProblem({ amount: 500, reason: 'Great job', awarded_on: today }, today)).toBeNull()
    expect(bandProblem(3000, 2000)).toMatch(/highest/)
    expect(bandProblem(2000, 3000)).toBeNull()
  })
})

describe('Compensation (demo)', () => {
  let api: ReturnType<typeof freshApi>
  const today = klDay()
  beforeEach(() => {
    api = freshApi()
  })

  it('starts empty: no salary, band or bonus is assumed', async () => {
    await login(api, 'owner')
    expect(await api.listSalaryBands()).toEqual([])
    expect(await api.listAllSalaryChanges()).toEqual([])
    expect(await api.listBonuses('u-prod1')).toEqual([])
  })

  it('only the Owner records; old amount is worked out; history is kept; checks are enforced', async () => {
    await login(api, 'owner')
    const base = { user_id: 'u-prod1', level_id: null, kind: 'initial' as const, reason: 'Starting pay' }
    await api.recordSalaryChange({ ...base, effective_date: '2024-03-01', new_amount: 2000 })
    await api.recordSalaryChange({ ...base, kind: 'promotion', effective_date: '2026-06-01', new_amount: 2600, reason: 'Promoted to senior' })
    const h = await api.listSalaryChanges('u-prod1')
    expect(h.map((x) => [x.new_amount, x.old_amount])).toEqual([[2600, 2000], [2000, null]])
    await expect(api.recordSalaryChange({ ...base, effective_date: today, new_amount: 0 })).rejects.toThrow(/above zero/)
    await expect(api.recordSalaryChange({ ...base, effective_date: today, new_amount: 2000, reason: ' ' })).rejects.toThrow(/reason/)
    await expect(api.recordSalaryChange({ ...base, effective_date: today, new_amount: 2000, user_id: 'u-owner' })).rejects.toThrow(/not found/)
    await expect(api.recordSalaryChange({ ...base, effective_date: today, new_amount: 2000, level_id: 'nope' })).rejects.toThrow(/Level not found/)
    await login(api, 'admin')
    await expect(api.recordSalaryChange({ ...base, effective_date: today, new_amount: 9999 })).rejects.toThrow(/Owner/)
    expect(await api.listSalaryChanges('u-prod1')).toEqual([])
    expect(await api.listAllSalaryChanges()).toEqual([])
    await login(api, 'production1')
    await expect(api.recordSalaryChange({ ...base, effective_date: today, new_amount: 9999 })).rejects.toThrow(/Owner/)
  })

  it('staff see only their own salary history and bonuses; bands are Owner only', async () => {
    await login(api, 'owner')
    const c = { level_id: null, kind: 'initial' as const, effective_date: '2025-01-01', new_amount: 2100, reason: 'Start' }
    await api.recordSalaryChange({ ...c, user_id: 'u-prod1' })
    await api.recordSalaryChange({ ...c, user_id: 'u-prod2', new_amount: 3000 })
    await api.recordBonus({ user_id: 'u-prod1', awarded_on: today, amount: 300, reason: 'Big install' })
    await api.recordBonus({ user_id: 'u-prod2', awarded_on: today, amount: 500, reason: 'Other' })
    const level = (await api.listCareerLevels())[0]
    await api.saveSalaryBand({ level_id: level.id, min_salary: 2000, max_salary: 3000 })
    await api.saveSalaryBand({ level_id: level.id, min_salary: 2100, max_salary: 3200 }) // updates the same band
    expect(await api.listSalaryBands()).toEqual([expect.objectContaining({ level_id: level.id, min_salary: 2100, max_salary: 3200 })])
    await expect(api.saveSalaryBand({ level_id: level.id, min_salary: 3000, max_salary: 2000 })).rejects.toThrow(/highest/)
    await expect(api.saveSalaryBand({ level_id: 'nope', min_salary: 1, max_salary: 2 })).rejects.toThrow(/Level not found/)
    await login(api, 'production1')
    expect((await api.listSalaryChanges('u-prod1')).map((x) => x.new_amount)).toEqual([2100])
    expect(await api.listSalaryChanges('u-prod2')).toEqual([])
    expect((await api.listBonuses('u-prod1')).map((x) => x.amount)).toEqual([300])
    expect(await api.listBonuses('u-prod2')).toEqual([])
    expect(await api.listSalaryBands()).toEqual([])
    expect(await api.listAllSalaryChanges()).toEqual([])
    await expect(api.saveSalaryBand({ level_id: level.id, min_salary: 1, max_salary: 2 })).rejects.toThrow(/Owner/)
    await expect(api.recordBonus({ user_id: 'u-prod1', awarded_on: today, amount: 1, reason: 'x' })).rejects.toThrow(/Owner/)
  })

  it('bonus checks', async () => {
    await login(api, 'owner')
    await expect(api.recordBonus({ user_id: 'u-prod1', awarded_on: '2999-01-01', amount: 100, reason: 'x' })).rejects.toThrow(/future/)
    await expect(api.recordBonus({ user_id: 'u-prod1', awarded_on: today, amount: 0, reason: 'x' })).rejects.toThrow(/above zero/)
    await expect(api.recordBonus({ user_id: 'u-prod1', awarded_on: today, amount: 100, reason: '' })).rejects.toThrow(/reason/)
  })
})
