// Staff Management Stage C3 in demo mode: performance reviews and the Owner dashboard maths.
import { beforeEach, describe, expect, it } from 'vitest'
import type { SkillAssessment } from '../lib/competency'
import { dashboardRow, latestReviews, periodValid, quarterOf, reviewProblem, reviewRange, skillGaps, type PerformanceReview } from '../lib/review'
import { freshApi, login } from './helpers'

const base = { user_id: 'u-prod1', period_type: 'monthly' as const, period: '2026-12', strengths: 'Reliable', improvements: '', goals: '', comment: '', kpi_total: 82.5, share: false }

describe('Review helpers', () => {
  it('periods and ranges', () => {
    expect(quarterOf('2026-12-21')).toBe('2026-Q4')
    expect(quarterOf('2026-01-01')).toBe('2026-Q1')
    expect(reviewRange('monthly', '2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(reviewRange('quarterly', '2026-Q4')).toEqual({ from: '2026-10-01', to: '2026-12-31' })
    expect(reviewRange('quarterly', '2026-Q2')).toEqual({ from: '2026-04-01', to: '2026-06-30' })
    expect(periodValid('monthly', '2026-13')).toBe(false)
    expect(periodValid('quarterly', '2026-Q5')).toBe(false)
    expect(periodValid('quarterly', '2026-Q3')).toBe(true)
  })

  it('a review needs a valid period and some text', () => {
    expect(reviewProblem({ ...base, strengths: '  ' })).toMatch(/write something/)
    expect(reviewProblem({ ...base, period: '2026-Q4' })).toMatch(/month/)
    expect(reviewProblem({ ...base, comment: 'x'.repeat(2001) })).toMatch(/2000/)
    expect(reviewProblem(base)).toBeNull()
  })

  it('newest version of a period counts; skills below target; dashboard row keeps "no data" apart from zero', () => {
    const r = (id: string, period: string, created_at: string): PerformanceReview => ({ id, user_id: 'u', period_type: 'monthly', period, strengths: 'x', improvements: '', goals: '', comment: '', kpi_total: null, employee_can_view: false, reviewed_by: null, created_at })
    expect(latestReviews([r('1', '2026-11', '2026-11-30T00:00:00Z'), r('2', '2026-12', '2026-12-01T00:00:00Z'), r('3', '2026-12', '2026-12-20T00:00:00Z')]).map((x) => x.id)).toEqual(['3', '1'])
    const a = (skill_id: string, level: number, target_level: number | null, assessed_on: string): SkillAssessment => ({ id: skill_id + assessed_on, user_id: 'u', skill_id, level, target_level, assessed_on, assessed_by: null, evidence: '', training_needed: '', source: 'assessment', created_at: `${assessed_on}T00:00:00Z` })
    expect(skillGaps([a('s1', 2, 4, '2026-01-01'), a('s1', 4, 4, '2026-06-01'), a('s2', 1, 3, '2026-02-01'), a('s3', 5, null, '2026-02-01')])).toBe(1) // s1 reached its target; s3 has none
    const row = dashboardRow('u', undefined, null, [], [])
    expect(row).toMatchObject({ kpi_total: null, last_review: null, gaps: 0 })
  })
})

describe('Reviews (demo)', () => {
  let api: ReturnType<typeof freshApi>
  beforeEach(() => {
    api = freshApi()
  })

  it('only the Owner writes; every save is added; checks are enforced', async () => {
    await login(api, 'owner')
    await api.saveReview(base)
    await api.saveReview({ ...base, strengths: 'Reliable and quick', share: true })
    expect(await api.listReviews('u-prod1')).toHaveLength(2) // both versions kept
    await expect(api.saveReview({ ...base, strengths: '' })).rejects.toThrow(/write something/)
    await expect(api.saveReview({ ...base, period: '2026-Q4' })).rejects.toThrow(/month/)
    await expect(api.saveReview({ ...base, kpi_total: 101 })).rejects.toThrow(/0 to 100/)
    await expect(api.saveReview({ ...base, user_id: 'u-owner' })).rejects.toThrow(/not found/)
    await login(api, 'admin')
    await expect(api.saveReview(base)).rejects.toThrow(/Owner/)
    expect(await api.listReviews('u-prod1')).toEqual([])
    await login(api, 'production1')
    await expect(api.saveReview(base)).rejects.toThrow(/Owner/)
  })

  it('staff see only their own newest review of a period, and only when shared', async () => {
    await login(api, 'owner')
    await api.saveReview({ ...base, strengths: 'First, shared', share: true })
    await api.saveReview({ ...base, period: '2026-11', strengths: 'Private note' })
    await api.saveReview({ ...base, user_id: 'u-prod2', strengths: 'Other person', share: true })
    await login(api, 'production1')
    expect((await api.listReviews('u-prod1')).map((r) => r.strengths)).toEqual(['First, shared'])
    expect(await api.listReviews('u-prod2')).toEqual([])
    await login(api, 'owner')
    await api.saveReview({ ...base, strengths: 'Second, not shared', share: false }) // a newer unshared version hides the older shared one
    await login(api, 'production1')
    expect(await api.listReviews('u-prod1')).toEqual([])
  })
})
