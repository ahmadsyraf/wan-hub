// DEMO copy of Staff Management Stage C3 (migration 0016). MOCK data in the browser only; SQL is the real thing.
import { reviewProblem, type PerformanceReview } from '../lib/review'
import { ApiError, type ReviewApi } from './contract'
import type { DemoApi, DemoDb } from './demo'

export interface ReviewTables {
  performance_reviews: PerformanceReview[]
}

export const upgradeReview = (db: DemoDb) => {
  db.performance_reviews ??= []
}

export const demoReview: ReviewApi & ThisType<DemoApi> = {
  async listReviews(this: DemoApi, userId) {
    const { db, me } = this.ctx()
    const owner = me.role === 'owner'
    if (!owner && userId !== me.id) return []
    const all = db.performance_reviews.filter((r) => r.user_id === userId)
    const newest = (r: PerformanceReview) => !all.some((n) => n.period_type === r.period_type && n.period === r.period && n.created_at > r.created_at)
    return JSON.parse(
      JSON.stringify(
        all
          .filter((r) => owner || (r.employee_can_view && newest(r)))
          .map((r) => ({ ...r, reviewed_by_name: db.users.find((u) => u.id === r.reviewed_by)?.full_name }))
          .sort((a, b) => b.created_at.localeCompare(a.created_at)),
      ),
    )
  },

  async saveReview(this: DemoApi, r) {
    const { db, me } = this.ctx()
    if (me.role !== 'owner') throw new ApiError('Only the Owner can write reviews')
    if (!db.users.some((u) => u.id === r.user_id && u.active && u.role !== 'owner')) throw new ApiError('Staff member not found')
    const problem = reviewProblem(r)
    if (problem) throw new ApiError(problem)
    if (r.kpi_total != null && (r.kpi_total < 0 || r.kpi_total > 100)) throw new ApiError('KPI result must be from 0 to 100')
    const row: PerformanceReview = {
      id: crypto.randomUUID(), user_id: r.user_id, period_type: r.period_type, period: r.period,
      strengths: r.strengths.trim(), improvements: r.improvements.trim(), goals: r.goals.trim(), comment: r.comment.trim(),
      kpi_total: r.kpi_total, employee_can_view: r.share, reviewed_by: me.id, created_at: new Date().toISOString(),
    }
    db.performance_reviews.push(row)
    this.audit(db, me, 'INSERT', 'performance_reviews', row.id, null, row)
    this.save(db)
  },
}
