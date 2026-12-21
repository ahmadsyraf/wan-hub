// Staff Management Stage C1 in demo mode: skill matrix 0-5, employee documents, server-side attendance summary.
import { beforeEach, describe, expect, it } from 'vitest'
import { documentProblem, skillMatrix, type SkillAssessment, type SkillDefinition } from '../lib/competency'
import { freshApi, login } from './helpers'

const pdf = (name = 'contract.pdf', bytes = 20) => new File([new Uint8Array(bytes).fill(65)], name, { type: 'application/pdf' })

describe('Skill matrix 0-5', () => {
  let api: ReturnType<typeof freshApi>
  beforeEach(() => {
    api = freshApi()
  })

  it('starts with editable skill lists and keeps the old 3-level skills (Learning 1, Can do 3, Can teach 5)', async () => {
    await login(api, 'owner')
    const defs = await api.listSkillDefs()
    expect(defs.filter((d) => d.department === 'production').length).toBeGreaterThan(10)
    const old = await api.listSkillAssessments('u-prod1') // seeded as "Large-format printing" can_teach and "Welding" learning
    const welding = defs.find((d) => d.name === 'Welding')!
    expect(old.find((a) => a.skill_id === welding.id)).toMatchObject({ level: 1, source: 'migrated' })
    const printing = defs.find((d) => d.name === 'Large-format printing')!
    expect(printing.department).toBe('all') // not in the starting list, so it became its own skill
    expect(old.find((a) => a.skill_id === printing.id)?.level).toBe(5)
    expect((await api.listSkillAssessments('u-prod2')).find((a) => a.skill_id === welding.id)?.level).toBe(3)
  })

  it('only the Owner assesses; every assessment is added, none is changed; levels stay 0 to 5', async () => {
    await login(api, 'owner')
    const skill = (await api.listSkillDefs()).find((d) => d.name === 'UV printing')!
    const base = { user_id: 'u-prod1', skill_id: skill.id, level: 2, target_level: 4, evidence: 'Ran two jobs with supervision', training_needed: 'UV safety' }
    await api.assessSkill(base)
    await api.assessSkill({ ...base, level: 3, evidence: 'Independent on three jobs' })
    const mine = (await api.listSkillAssessments('u-prod1')).filter((a) => a.skill_id === skill.id)
    expect(mine).toHaveLength(2)
    expect(mine.map((a) => a.level).sort()).toEqual([2, 3])
    await expect(api.assessSkill({ ...base, level: 6 })).rejects.toThrow(/0 to 5/)
    await expect(api.assessSkill({ ...base, target_level: -1 })).rejects.toThrow(/0 to 5/)
    await login(api, 'admin')
    await expect(api.assessSkill(base)).rejects.toThrow(/Owner/)
    await expect(api.saveSkillDef({ department: 'admin', name: 'x' })).rejects.toThrow(/Owner/)
    await login(api, 'production1')
    await expect(api.assessSkill(base)).rejects.toThrow(/Owner/)
  })

  it('staff see only their own matrix; the skill list can be edited and retired without losing history', async () => {
    await login(api, 'owner')
    await api.saveSkillDef({ department: 'production', name: 'CNC router' })
    await expect(api.saveSkillDef({ department: 'production', name: 'cnc ROUTER' })).rejects.toThrow(/already exists/)
    const cnc = (await api.listSkillDefs()).find((d) => d.name === 'CNC router')!
    await api.assessSkill({ user_id: 'u-prod1', skill_id: cnc.id, level: 1, target_level: null, evidence: '', training_needed: '' })
    await api.saveSkillDef({ id: cnc.id, department: 'production', name: 'CNC router', active: false })
    await expect(api.assessSkill({ user_id: 'u-prod1', skill_id: cnc.id, level: 2, target_level: null, evidence: '', training_needed: '' })).rejects.toThrow(/retired/)
    await login(api, 'production1')
    expect((await api.listSkillAssessments('u-prod1')).some((a) => a.skill_id === cnc.id)).toBe(true) // history kept
    expect(await api.listSkillAssessments('u-prod2')).toEqual([])
    expect((await api.listSkillDefs()).some((d) => d.id === cnc.id)).toBe(false) // retired skills are hidden from staff lists
  })

  it('matrix rows: "not assessed" is not level 0, and the newest assessment wins', () => {
    const defs: SkillDefinition[] = [
      { id: 's1', department: 'production', name: 'Welding', sort: 10, active: true },
      { id: 's2', department: 'production', name: 'Lamination', sort: 20, active: true },
      { id: 's3', department: 'designer', name: 'Typography', sort: 10, active: true },
      { id: 's4', department: 'production', name: 'Old skill', sort: 30, active: false },
    ]
    const a = (id: string, skill_id: string, level: number, assessed_on: string, target_level: number | null = null): SkillAssessment => ({ id, user_id: 'u', skill_id, level, target_level, assessed_on, assessed_by: null, evidence: '', training_needed: '', source: 'assessment', created_at: `${assessed_on}T00:00:00Z` })
    const rows = skillMatrix(defs, [a('1', 's1', 2, '2026-01-01', 4), a('2', 's1', 3, '2026-06-01', 4), a('3', 's4', 5, '2026-01-01')], 'production')
    expect(rows.map((r) => r.skill.name)).toEqual(['Welding', 'Lamination', 'Old skill']) // designer skill hidden; retired skill shown because it was assessed
    expect(rows[0].current?.level).toBe(3)
    expect(rows[0].gap).toBe(1)
    expect(rows[1].current).toBeNull()
  })
})

describe('Employee documents', () => {
  let api: ReturnType<typeof freshApi>
  beforeEach(() => {
    api = freshApi()
  })

  it('checks file type and size like the database does', () => {
    expect(documentProblem({ type: 'application/pdf', size: 100 })).toBeNull()
    expect(documentProblem({ type: 'application/zip', size: 100 })).toMatch(/PDF/)
    expect(documentProblem({ type: 'application/pdf', size: 11 * 1024 * 1024 })).toMatch(/10 MB/)
    expect(documentProblem({ type: 'image/png', size: 0 })).toMatch(/empty/)
  })

  it('the Owner adds; staff see only their own documents the Owner allowed; withdrawn files are kept', async () => {
    await login(api, 'production1')
    await expect(api.addDocument({ user_id: 'u-prod1', category: 'contract', title: 'x', employee_can_view: true }, pdf())).rejects.toThrow(/Owner/)
    await login(api, 'owner')
    await api.addDocument({ user_id: 'u-prod1', category: 'contract', title: 'Employment contract', employee_can_view: false }, pdf())
    await api.addDocument({ user_id: 'u-prod1', category: 'certificate', title: 'Welding certificate', employee_can_view: true }, pdf('cert.pdf'))
    await api.addDocument({ user_id: 'u-prod2', category: 'contract', title: 'Other person', employee_can_view: true }, pdf())
    await expect(api.addDocument({ user_id: 'u-prod1', category: 'other', title: 'Bad', employee_can_view: false }, new File(['x'], 'a.zip', { type: 'application/zip' }))).rejects.toThrow(/PDF/)
    await expect(api.addDocument({ user_id: 'u-prod1', category: 'other', title: '  ', employee_can_view: false }, pdf())).rejects.toThrow(/title/)
    const all = await api.listDocuments('u-prod1')
    expect(all).toHaveLength(2)

    await login(api, 'production1')
    const mine = await api.listDocuments('u-prod1')
    expect(mine.map((d) => d.title)).toEqual(['Welding certificate']) // the contract is Owner only
    expect(await api.listDocuments('u-prod2')).toEqual([])
    const hidden = all.find((d) => d.title === 'Employment contract')!
    await expect(api.documentUrl(hidden.id)).rejects.toThrow(/No access/)
    expect(await api.documentUrl(mine[0].id)).toMatch(/^data:application\/pdf;base64,/)
    await expect(api.setDocumentVisibility(hidden.id, true)).rejects.toThrow(/Owner/)
    await expect(api.voidDocument(mine[0].id, 'x')).rejects.toThrow(/Owner/)

    await login(api, 'owner')
    await api.setDocumentVisibility(hidden.id, true)
    await expect(api.voidDocument(mine[0].id, '  ')).rejects.toThrow(/reason/)
    await api.voidDocument(mine[0].id, 'Replaced by a newer certificate')
    const after = await api.listDocuments('u-prod1')
    expect(after).toHaveLength(2) // nothing is deleted
    expect(after.find((d) => d.id === mine[0].id)).toMatchObject({ employee_can_view: false, void_reason: 'Replaced by a newer certificate' })
    await login(api, 'production1')
    expect((await api.listDocuments('u-prod1')).map((d) => d.title)).toEqual(['Employment contract']) // withdrawn one is gone from the staff view
  })
})

describe('Server-side attendance summary', () => {
  it('Owner sees every tracked person; staff see only themselves; bad ranges are refused', async () => {
    const api = freshApi()
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
    const from = new Date(Date.now() + 8 * 3600_000 - 30 * 86400000).toISOString().slice(0, 10)
    await login(api, 'owner')
    const all = await api.getAttendanceSummary(from, today)
    expect(all.length).toBeGreaterThan(1)
    expect(all.every((r) => r.user_id !== 'u-owner')).toBe(true)
    expect(all.every((r) => r.working_days >= 0 && r.late <= r.present)).toBe(true)
    await expect(api.getAttendanceSummary(today, from)).rejects.toThrow(/Invalid/)
    await login(api, 'production1')
    const mine = await api.getAttendanceSummary(from, today)
    expect(mine.map((r) => r.user_id)).toEqual(['u-prod1'])
    expect(mine[0]).toEqual(all.find((r) => r.user_id === 'u-prod1'))
    await expect(api.getAttendanceSummary(today, '2999-01-01')).rejects.toThrow(/Invalid/) // more than 400 days
    // days after today are never counted
    const next = new Date(Date.now() + 8 * 3600_000 + 5 * 86400000).toISOString().slice(0, 10)
    expect(await api.getAttendanceSummary(today, next)).toEqual(await api.getAttendanceSummary(today, today))
  })
})
