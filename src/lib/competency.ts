// Staff Management Stage C1 (migration 0014): Skill Matrix 0-5 and employee documents.
// Nothing here is company policy: the Owner edits the skill list, and assessments are made by the Owner only.

import type { Role } from './permissions'

export const COMPETENCY_LEVELS: Record<number, string> = {
  0: 'Not trained',
  1: 'Basic knowledge',
  2: 'Requires supervision',
  3: 'Independent',
  4: 'Advanced',
  5: 'Expert / can train others',
}
export const LEVELS = [0, 1, 2, 3, 4, 5] as const

export const SKILL_DEPARTMENTS = { admin: 'Admin', designer: 'Designer', production: 'Production & Installation', all: 'All departments' } as const
export type SkillDepartment = keyof typeof SKILL_DEPARTMENTS

export interface SkillDefinition {
  id: string
  department: SkillDepartment
  name: string
  sort: number
  active: boolean
}

export interface SkillAssessment {
  id: string
  user_id: string
  skill_id: string
  level: number
  target_level: number | null
  assessed_on: string
  assessed_by: string | null
  assessed_by_name?: string
  evidence: string
  training_needed: string
  /** 'migrated' = recorded before the 0-5 matrix existed (Learning 1, Can do 3, Can teach 5). */
  source: 'assessment' | 'migrated'
  created_at: string
}

/** Starting skills (editable by the Owner). Same list as migration 0014. */
export const DEFAULT_SKILLS: Record<Exclude<SkillDepartment, 'all'>, string[]> = {
  admin: ['Customer communication', 'Order management', 'Quotation preparation', 'Product knowledge', 'Material knowledge', 'Documentation', 'Scheduling', 'Complaint handling', 'Problem-solving'],
  designer: ['Adobe Illustrator', 'Adobe Photoshop', 'Graphic design', 'Large-format artwork preparation', 'Colour management', 'Typography', 'Print-ready file preparation', 'Signboard design', 'Technical drawing', 'Mockup preparation', 'Material and finishing knowledge'],
  production: ['Large-format printer operation', 'UV printing', 'Sticker cutting', 'Plotting sticker application', 'Lamination', 'Board cutting', 'Material handling', 'Signboard fabrication', 'Steel frame fabrication', 'Welding', 'LED installation', 'Electrical troubleshooting', 'Wall-mounted signboard installation', 'Pole-mounted signboard installation', 'Quality control', 'Machine maintenance', 'Workplace safety'],
}

/** Old 3-level skills: Learning 1, Can do 3, Can teach 5 (approved by the Owner, 21 Dec 2026). */
export const LEGACY_LEVEL: Record<string, number> = { learning: 1, can_do: 3, can_teach: 5 }

/** The department a person's skills come from. The Owner has no skill list. */
export const departmentOf = (role: Role): Exclude<SkillDepartment, 'all'> | null => (role === 'owner' ? null : role)

const latest = (a: SkillAssessment, b: SkillAssessment) => b.assessed_on.localeCompare(a.assessed_on) || b.created_at.localeCompare(a.created_at)

export interface SkillRow {
  skill: SkillDefinition
  /** Newest assessment, or null when the person has never been assessed on this skill. */
  current: SkillAssessment | null
  /** Newest first. */
  history: SkillAssessment[]
  /** Target minus current level when both are set and the target is not reached yet. */
  gap: number | null
}

/**
 * One row per skill that applies to this person: active skills of their department and of "all" departments, plus any
 * (even retired) skill they were already assessed on. A skill nobody assessed shows "not assessed", never level 0.
 */
export function skillMatrix(defs: SkillDefinition[], assessments: SkillAssessment[], dept: SkillDepartment | null): SkillRow[] {
  const by = new Map<string, SkillAssessment[]>()
  for (const a of assessments) by.set(a.skill_id, [...(by.get(a.skill_id) ?? []), a])
  return defs
    .filter((d) => by.has(d.id) || (d.active && (d.department === 'all' || d.department === dept)))
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
    .map((skill) => {
      const history = [...(by.get(skill.id) ?? [])].sort(latest)
      const current = history[0] ?? null
      const gap = current && current.target_level != null && current.target_level > current.level ? current.target_level - current.level : null
      return { skill, current, history, gap }
    })
}

// ---------- employee documents ----------
export const DOCUMENT_CATEGORIES = { contract: 'Contract', identity: 'Identity', certificate: 'Certificate', training: 'Training record', medical: 'Medical', warning: 'Warning / disciplinary', other: 'Other' } as const
export type DocumentCategory = keyof typeof DOCUMENT_CATEGORIES
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024
export const DOCUMENT_TYPES: Record<string, string> = { 'application/pdf': 'PDF', 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP' }

export interface StaffDocument {
  id: string
  user_id: string
  category: DocumentCategory
  title: string
  file_name: string
  mime_type: string
  size_bytes: number
  storage_path: string
  employee_can_view: boolean
  created_at: string
  voided_at: string | null
  void_reason: string | null
}

/** null = fine, otherwise the reason this file cannot be stored (same limits as migration 0014). */
export function documentProblem(f: { type: string; size: number }): string | null {
  if (!(f.type in DOCUMENT_TYPES)) return 'Use a PDF, JPEG, PNG or WebP file'
  if (f.size < 1) return 'The file is empty'
  if (f.size > DOCUMENT_MAX_BYTES) return 'The file is larger than 10 MB'
  return null
}

export const fileSizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
