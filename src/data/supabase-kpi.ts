// Supabase backend for Staff Management Stage C2 (migration 0015). Rules are enforced in SQL.
// Not yet run against a live Supabase project; test on staging first.
import type { KpiDefinition, KpiScore } from '../lib/kpi'
import { ApiError, type KpiApi } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

export const supabaseKpi: KpiApi & ThisType<SupabaseApi> = {
  async listKpiDefs(this: SupabaseApi) {
    return check(await this.sb.from('kpi_definitions').select('id, name, department, kind, metric, weight, target, sort, active').order('sort').order('name')) as KpiDefinition[]
  },
  async saveKpiDef(this: SupabaseApi, d) {
    check(await this.sb.rpc('save_kpi_definition', { p_id: d.id ?? null, p_name: d.name, p_department: d.department, p_kind: d.kind, p_metric: d.metric, p_weight: d.weight, p_target: d.target, p_sort: d.sort ?? 100, p_active: d.active ?? true }))
  },
  async listKpiScores(this: SupabaseApi, userId) {
    const rows = check(await this.sb.from('kpi_scores').select('*, scorer:profiles!kpi_scores_scored_by_fkey(full_name)').eq('user_id', userId).order('created_at', { ascending: false })) as (KpiScore & { scorer?: { full_name: string } | null })[]
    return rows.map(({ scorer, ...s }) => ({ ...s, score: Number(s.score), scored_by_name: scorer?.full_name }))
  },
  async scoreKpi(this: SupabaseApi, s) {
    check(await this.sb.rpc('score_kpi', { p_user: s.user_id, p_kpi: s.kpi_id, p_period: s.period, p_score: s.score, p_note: s.note }))
  },
}
