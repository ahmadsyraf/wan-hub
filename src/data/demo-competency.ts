// DEMO copy of Staff Management Stage C1 (migration 0014). MOCK data in the browser only; SQL is the real thing.

import { daysBetween, dayRow, klDay, summarise, type DayRow, type LeaveRequest } from '../lib/attendance'
import {
  DEFAULT_SKILLS,
  documentProblem,
  LEGACY_LEVEL,
  type SkillAssessment,
  type SkillDefinition,
  type StaffDocument,
} from '../lib/competency'
import { ApiError, type CompetencyApi } from './contract'
import type { DemoApi, DemoDb } from './demo'

type DemoDocument = StaffDocument & { data_url: string }

export interface CompetencyTables {
  skill_defs: SkillDefinition[]
  skill_assessments: SkillAssessment[]
  staff_documents: DemoDocument[]
}

const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const nameOf = (db: DemoDb, id: string | null) => (id ? db.users.find((u) => u.id === id)?.full_name : undefined) ?? 'Unknown'

/** Adds the 0014 tables to older demo data, like the migration does for a live database (old 3-level skills included). */
export function upgradeCompetency(db: DemoDb): void {
  if (db.skill_defs) return
  db.skill_defs = []
  db.skill_assessments = []
  db.staff_documents = []
  for (const dept of ['admin', 'designer', 'production'] as const) {
    DEFAULT_SKILLS[dept].forEach((name, i) => db.skill_defs.push({ id: uid(), department: dept, name, sort: (i + 1) * 10, active: true }))
  }
  for (const s of db.staff_skills ?? []) {
    let def = db.skill_defs.find((d) => d.name.toLowerCase() === s.skill.toLowerCase())
    if (!def) {
      def = { id: uid(), department: 'all', name: s.skill, sort: 900, active: true }
      db.skill_defs.push(def)
    }
    db.skill_assessments.push({ id: uid(), user_id: s.user_id, skill_id: def.id, level: LEGACY_LEVEL[s.level] ?? 1, target_level: null, assessed_on: s.updated_at.slice(0, 10), assessed_by: null, evidence: s.note, training_needed: '', source: 'migrated', created_at: s.updated_at })
  }
}

function ownerOnly(this: DemoApi, what: string) {
  const c = this.ctx()
  if (c.me.role !== 'owner') throw new ApiError(`Only the Owner can ${what}`)
  return c
}

export const demoCompetency: CompetencyApi & ThisType<DemoApi> = {
  async listSkillDefs(this: DemoApi) {
    const { db, me } = this.ctx()
    return clone(db.skill_defs.filter((d) => me.role === 'owner' || d.active).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)))
  },

  async saveSkillDef(this: DemoApi, d) {
    const { db, me } = ownerOnly.call(this, 'change the skill list')
    const name = d.name.trim()
    if (!name || name.length > 100) throw new ApiError('Skill name is required (up to 100 characters)')
    if (db.skill_defs.some((x) => x.id !== d.id && x.department === d.department && x.name.toLowerCase() === name.toLowerCase())) throw new ApiError('This skill already exists in that department')
    if (d.id) {
      const ex = db.skill_defs.find((x) => x.id === d.id)
      if (!ex) throw new ApiError('Skill not found')
      const before = { ...ex }
      Object.assign(ex, { department: d.department, name, sort: d.sort ?? ex.sort, active: d.active ?? ex.active })
      this.audit(db, me, 'UPDATE', 'skill_definitions', ex.id, before, ex)
    } else {
      const row: SkillDefinition = { id: uid(), department: d.department, name, sort: d.sort ?? 100, active: d.active ?? true }
      db.skill_defs.push(row)
      this.audit(db, me, 'INSERT', 'skill_definitions', row.id, null, row)
    }
    this.save(db)
  },

  async listSkillAssessments(this: DemoApi, userId) {
    const { db, me } = this.ctx()
    if (me.role !== 'owner' && userId !== me.id) return []
    return clone(
      db.skill_assessments
        .filter((a) => a.user_id === userId)
        .map((a) => ({ ...a, assessed_by_name: a.assessed_by ? nameOf(db, a.assessed_by) : undefined }))
        .sort((a, b) => b.assessed_on.localeCompare(a.assessed_on) || b.created_at.localeCompare(a.created_at)),
    )
  },

  async assessSkill(this: DemoApi, a) {
    const { db, me } = ownerOnly.call(this, 'assess skills')
    if (!db.users.some((u) => u.id === a.user_id && u.active)) throw new ApiError('Staff member not found')
    if (!db.skill_defs.some((d) => d.id === a.skill_id && d.active)) throw new ApiError('Skill not found or retired')
    const ok = (n: number | null) => n == null || (Number.isInteger(n) && n >= 0 && n <= 5)
    if (a.level == null || !ok(a.level) || !ok(a.target_level)) throw new ApiError('Levels must be whole numbers from 0 to 5')
    const row: SkillAssessment = { id: uid(), user_id: a.user_id, skill_id: a.skill_id, level: a.level, target_level: a.target_level, assessed_on: klDay(), assessed_by: me.id, evidence: a.evidence.trim(), training_needed: a.training_needed.trim(), source: 'assessment', created_at: now() }
    db.skill_assessments.push(row)
    this.audit(db, me, 'INSERT', 'skill_assessments', row.id, null, row)
    this.save(db)
  },

  async listDocuments(this: DemoApi, userId) {
    const { db, me } = this.ctx()
    const owner = me.role === 'owner'
    if (!owner && userId !== me.id) return []
    return clone(
      db.staff_documents
        .filter((d) => d.user_id === userId && (owner || (d.employee_can_view && !d.voided_at)))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(({ data_url: _data, ...d }) => d),
    )
  },

  async addDocument(this: DemoApi, d, file) {
    const { db, me } = ownerOnly.call(this, 'add employee documents')
    if (!db.users.some((u) => u.id === d.user_id)) throw new ApiError('Staff member not found')
    if (!d.title.trim()) throw new ApiError('Please give the document a title')
    const problem = documentProblem(file)
    if (problem) throw new ApiError(problem)
    if (file.size > 1_500_000) throw new ApiError('Demo mode only stores files up to 1.5 MB (the real system allows 10 MB)')
    let bin = ''
    for (const b of new Uint8Array(await file.arrayBuffer())) bin += String.fromCharCode(b)
    const data_url = `data:${file.type};base64,${btoa(bin)}`
    const row: DemoDocument = { id: uid(), user_id: d.user_id, category: d.category, title: d.title.trim(), file_name: file.name, mime_type: file.type, size_bytes: file.size, storage_path: `${d.user_id}/${uid()}-${file.name}`, employee_can_view: d.employee_can_view, created_at: now(), voided_at: null, void_reason: null, data_url }
    db.staff_documents.push(row)
    this.audit(db, me, 'INSERT', 'staff_documents', row.id, null, { ...row, data_url: undefined })
    this.save(db)
  },

  async documentUrl(this: DemoApi, id) {
    const { db, me } = this.ctx()
    const d = db.staff_documents.find((x) => x.id === id)
    if (!d || (me.role !== 'owner' && !(d.user_id === me.id && d.employee_can_view && !d.voided_at))) throw new ApiError('No access to this document')
    return d.data_url
  },

  async setDocumentVisibility(this: DemoApi, id, employeeCanView) {
    const { db, me } = ownerOnly.call(this, 'change who sees a document')
    const d = db.staff_documents.find((x) => x.id === id)
    if (!d) throw new ApiError('Document not found')
    const before = d.employee_can_view
    d.employee_can_view = employeeCanView
    this.audit(db, me, 'UPDATE', 'staff_documents', id, { employee_can_view: before }, { employee_can_view: employeeCanView })
    this.save(db)
  },

  async voidDocument(this: DemoApi, id, reason) {
    const { db, me } = ownerOnly.call(this, 'withdraw a document')
    if (!reason.trim()) throw new ApiError('Please give a reason')
    const d = db.staff_documents.find((x) => x.id === id && !x.voided_at)
    if (!d) throw new ApiError('Document not found or already withdrawn')
    Object.assign(d, { voided_at: now(), void_reason: reason.trim(), employee_can_view: false })
    this.audit(db, me, 'UPDATE', 'staff_documents', id, null, { voided: true, reason: reason.trim() })
    this.save(db)
  },

  async getAttendanceSummary(this: DemoApi, from, to) {
    const { db, me } = this.ctx()
    if (to < from || (Date.parse(to) - Date.parse(from)) / 86_400_000 > 400) throw new ApiError('Invalid date range')
    const today = klDay()
    const end = to < today ? to : today
    const rows: DayRow[] = []
    for (const u of db.users) {
      if (!u.active || u.role === 'owner' || (me.role !== 'owner' && u.id !== me.id)) continue
      const first = u.created_at ? klDay(u.created_at) : from
      const start = from > first ? from : first
      for (const day of daysBetween(start, end)) {
        rows.push(dayRow(u.id, day, db.punches, db.leave_requests as unknown as LeaveRequest[], db.attendance_settings, db.schedule_settings.closed_dates))
      }
    }
    return summarise(rows)
  },
}
