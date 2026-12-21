// Supabase backend for Staff Management Stage C1 (migration 0014). Rules are enforced in SQL and storage policies.
// Not yet run against a live Supabase project; test on staging first.

import type { MonthSummary } from '../lib/attendance'
import { documentProblem, type SkillAssessment, type SkillDefinition, type StaffDocument } from '../lib/competency'
import { ApiError, type CompetencyApi } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

const BUCKET = 'staff-documents'

export const supabaseCompetency: CompetencyApi & ThisType<SupabaseApi> = {
  async listSkillDefs(this: SupabaseApi) {
    return check(await this.sb.from('skill_definitions').select('id, department, name, sort, active').order('sort').order('name')) as SkillDefinition[]
  },
  async saveSkillDef(this: SupabaseApi, d) {
    check(await this.sb.rpc('save_skill_definition', { p_id: d.id ?? null, p_department: d.department, p_name: d.name, p_sort: d.sort ?? 100, p_active: d.active ?? true }))
  },
  async listSkillAssessments(this: SupabaseApi, userId) {
    const rows = check(
      await this.sb
        .from('skill_assessments')
        .select('*, assessor:profiles!skill_assessments_assessed_by_fkey(full_name)')
        .eq('user_id', userId)
        .order('assessed_on', { ascending: false })
        .order('created_at', { ascending: false }),
    ) as (SkillAssessment & { assessor?: { full_name: string } | null })[]
    return rows.map(({ assessor, ...a }) => ({ ...a, assessed_by_name: assessor?.full_name }))
  },
  async assessSkill(this: SupabaseApi, a) {
    check(await this.sb.rpc('assess_skill', { p_user: a.user_id, p_skill: a.skill_id, p_level: a.level, p_target: a.target_level, p_evidence: a.evidence, p_training: a.training_needed }))
  },
  async listDocuments(this: SupabaseApi, userId) {
    return check(await this.sb.from('staff_documents').select('id, user_id, category, title, file_name, mime_type, size_bytes, storage_path, employee_can_view, created_at, voided_at, void_reason').eq('user_id', userId).order('created_at', { ascending: false })) as StaffDocument[]
  },
  async addDocument(this: SupabaseApi, d, file) {
    const problem = documentProblem(file)
    if (problem) throw new ApiError(problem)
    const path = `${d.user_id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_')}`
    check(await this.sb.storage.from(BUCKET).upload(path, file, { contentType: file.type }))
    check(await this.sb.rpc('add_staff_document', { p_user: d.user_id, p_category: d.category, p_title: d.title, p_file_name: file.name, p_mime: file.type, p_size: file.size, p_path: path, p_employee_can_view: d.employee_can_view }))
  },
  async documentUrl(this: SupabaseApi, id) {
    const doc = check(await this.sb.from('staff_documents').select('storage_path').eq('id', id).single()) as { storage_path: string }
    const { data, error } = await this.sb.storage.from(BUCKET).createSignedUrl(doc.storage_path, 120)
    if (error || !data) throw new ApiError(error?.message ?? 'No access to this document')
    return data.signedUrl
  },
  async setDocumentVisibility(this: SupabaseApi, id, employeeCanView) {
    check(await this.sb.rpc('set_staff_document_visibility', { p_id: id, p_employee_can_view: employeeCanView }))
  },
  async voidDocument(this: SupabaseApi, id, reason) {
    check(await this.sb.rpc('void_staff_document', { p_id: id, p_reason: reason }))
  },
  async getAttendanceSummary(this: SupabaseApi, from, to) {
    return check(await this.sb.rpc('get_attendance_summary', { p_from: from, p_to: to })) as MonthSummary[]
  },
}
