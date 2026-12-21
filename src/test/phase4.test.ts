import { describe, expect, it } from 'vitest'
import { freshApi, login } from './helpers'
import { DEFAULT_LOOKUPS } from '../lib/lookups'
import { financeSummary, jobProfitability, monthsBetween, staffPerformance } from '../lib/finance'

const src = {
  orders: [
    { id: 'a', order_no: 'A', title: 'A', customer_name: 'x', status: 'completed', deadline: '2026-12-10T10:00:00Z' },
    { id: 'b', order_no: 'B', title: 'B', customer_name: 'y', status: 'completed', deadline: '2026-11-28T10:00:00Z' },
    { id: 'c', order_no: 'C', title: 'C', customer_name: 'z', status: 'production', deadline: null },
  ],
  pricing: [{ order_id: 'a', total: 1000, amount_paid: 1000 }, { order_id: 'b', total: 500, amount_paid: 200 }, { order_id: 'c', total: 900, amount_paid: 0 }],
  events: [
    { order_id: 'a', kind: 'status', to_status: 'completed', delay_reason: null, created_at: '2026-12-05T03:00:00Z' },
    { order_id: 'b', kind: 'status', to_status: 'completed', delay_reason: null, created_at: '2026-11-30T17:00:00Z' }, // 1 Dec in Malaysia
    { order_id: 'b', kind: 'delay', to_status: null, delay_reason: 'customer_approval', created_at: '2026-11-20T00:00:00Z' },
  ],
  stock_movements: [{ id: 'm1', order_id: 'a' }, { id: 'm2', order_id: 'a' }],
  stock_movement_costs: [{ movement_id: 'm1', amount: 200 }, { movement_id: 'm2', amount: null }],
  order_costs: [{ order_id: 'a', amount: 150 }],
}

describe('finance rules (confirmed by the Owner)', () => {
  it('revenue counts in the Malaysian month the job was completed; job cost = materials at cost + other costs', () => {
    const jobs = jobProfitability(src, '2026-12-01', '2026-12-31')
    expect(jobs.map((j) => j.order_id)).toEqual(['b', 'a'])
    expect(jobs.find((j) => j.order_id === 'a')).toMatchObject({ revenue: 1000, material_cost: 200, other_cost: 150, profit: 650, margin_pct: 65, uncosted_usage: 1 })
    const [dec] = financeSummary(src, [{ expense_date: '2026-12-02', amount: 400 }, { expense_date: '2026-11-02', amount: 99 }], '2026-12-01', '2026-12-31')
    expect(dec).toMatchObject({ month: '2026-12', revenue: 1500, gross_profit: 1150, expenses: 400, net_profit: 750, jobs: 2 })
    expect(monthsBetween('2026-11-15', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })
  it('performance never counts a confirmed customer-caused delay against staff, and ignores unconfirmed ones', () => {
    const base = {
      ...src,
      assignment_history: [{ order_id: 'a', user_id: 'p', job_type: 'production', removed_at: null }, { order_id: 'b', user_id: 'p', job_type: 'production', removed_at: null }],
      order_steps: [{ done_by: 'p', done_at: '2026-12-03T02:00:00Z' }],
      delays: [{ order_id: 'b', cause: 'customer_approval', status: 'confirmed' }],
      deadline_changes: [],
      issues: [],
      lookups: DEFAULT_LOOKUPS,
    }
    expect(staffPerformance(base, '2026-12-01', '2026-12-31')).toEqual([
      { user_id: 'p', job_type: 'production', completed: 2, on_time: 1, late_customer: 1, late_external: 0, late_other: 0, no_deadline: 0, moved_off: 0, steps_done: 1, revisions_own_error: 0, issues_confirmed: 0 },
    ])
    const unconfirmed = staffPerformance({ ...base, delays: [{ order_id: 'b', cause: 'customer_approval', status: 'pending' }] }, '2026-12-01', '2026-12-31')
    expect(unconfirmed[0]).toMatchObject({ late_customer: 0, late_other: 1 })
  })
})

describe('demo finance and HR backend', () => {
  it('finance is Owner only, even if the Owner grants it to Admin', async () => {
    const api = freshApi()
    await login(api, 'owner')
    await api.setUserPermission('u-admin', 'finance', 'full')
    await login(api, 'admin')
    await expect(api.getFinanceSummary('2026-01-01', '2026-12-31')).rejects.toThrow(/Owner/)
    await expect(api.listExpenses('2026-01-01', '2026-12-31')).rejects.toThrow(/Owner/)
    await expect(api.addOrderCost('o-7', 'x', 1)).rejects.toThrow(/Owner/)
    await login(api, 'owner')
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
    await api.saveExpense({ expense_date: today, category: 'rent', description: 'Test', amount: 100, supplier: '', note: '' })
    const months = await api.getFinanceSummary(today, today)
    expect(months[0].expenses).toBeGreaterThanOrEqual(100)
    expect((await api.getJobProfitability('2000-01-01', today)).length).toBeGreaterThan(0)
  })
  it('HR: staff read only their own records; only the Owner writes', async () => {
    const api = freshApi()
    await login(api, 'production1')
    expect((await api.listSkillAssessments('u-prod1')).length).toBeGreaterThan(0)
    expect(await api.listSkillAssessments('u-prod2')).toEqual([])
    expect(await api.getStaffDetails('u-prod2')).toBeNull()
    await expect(api.setLeaveEntitlement('u-prod1', 2026, 'annual', 99)).rejects.toThrow(/Owner/)
    expect((await api.getStaffPerformance('2000-01-01', '2100-01-01')).every((r) => r.user_id === 'u-prod1')).toBe(true)
    await login(api, 'owner')
    await api.setLeaveEntitlement('u-prod2', 2026, 'annual', 10)
    expect((await api.listLeaveEntitlements(2026, 'u-prod2'))[0].days).toBe(10)
  })
})
