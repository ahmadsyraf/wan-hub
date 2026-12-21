// Supabase backend for Staff Management Stage C3 (migration 0016). Rules are enforced in SQL.
// Not yet run against a live Supabase project; test on staging first.
import type { PerformanceReview } from '../lib/review'
import { ApiError, type ReviewApi } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

export const supabaseReview: ReviewApi & ThisType<SupabaseApi> = {
  async listReviews(this: SupabaseApi, userId) {
    const rows = check(await this.sb.from('performance_reviews').select('*, reviewer:profiles!performance_reviews_reviewed_by_fkey(full_name)').eq('user_id', userId).order('created_at', { ascending: false })) as (PerformanceReview & { reviewer?: { full_name: string } | null })[]
    return rows.map(({ reviewer, ...r }) => ({ ...r, kpi_total: r.kpi_total == null ? null : Number(r.kpi_total), reviewed_by_name: reviewer?.full_name }))
  },
  async saveReview(this: SupabaseApi, r) {
    check(await this.sb.rpc('save_review', { p_user: r.user_id, p_type: r.period_type, p_period: r.period, p_strengths: r.strengths, p_improvements: r.improvements, p_goals: r.goals, p_comment: r.comment, p_kpi_total: r.kpi_total, p_share: r.share }))
  },
}
