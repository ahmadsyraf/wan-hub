// Staff Management Stage B in demo mode: employee profile, schedule history, overtime approval.
import { beforeEach, describe, expect, it } from 'vitest'
import { daysText, scheduleOn } from '../lib/staffmgmt'
import { freshApi, login } from './helpers'

describe('Stage B', () => {
  let api: ReturnType<typeof freshApi>
  beforeEach(async () => {
    api = freshApi()
  })

  it('keeps schedule history and refuses a second schedule on the same day', async () => {
    await login(api, 'owner')
    const base = { user_id: 'u-prod1', work_days: [1, 2, 3, 4, 6], start_time: '09:00', end_time: '18:00', note: '' }
    await api.setSchedule({ ...base, effective_from: '2026-01-01' })
    await api.setSchedule({ ...base, effective_from: '2026-07-01', work_days: [1, 2, 3, 4], start_time: '08:00' })
    await expect(api.setSchedule({ ...base, effective_from: '2026-07-01' })).rejects.toThrow(/already starts/)
    await expect(api.setSchedule({ ...base, effective_from: '2026-08-01', start_time: '18:00', end_time: '09:00' })).rejects.toThrow()
    const list = await api.listSchedules('u-prod1')
    expect(list).toHaveLength(2)
    expect(scheduleOn(list, '2026-03-01')?.start_time).toBe('09:00')
    expect(scheduleOn(list, '2026-07-02')?.start_time).toBe('08:00')
    expect(scheduleOn(list, '2025-12-31')).toBeNull()
    expect(daysText([1, 2, 3, 4])).toBe('Mon to Thu')
    await login(api, 'production1')
    expect(await api.listSchedules('u-prod1')).toHaveLength(2)
    await expect(api.setSchedule({ ...base, effective_from: '2027-01-01' })).rejects.toThrow()
    await login(api, 'production2')
    expect(await api.listSchedules('u-prod1')).toHaveLength(0)
  })

  it('overtime: staff ask, only the Owner decides, one open request per day', async () => {
    await login(api, 'production1')
    const today = new Date().toISOString().slice(0, 10)
    await api.requestOvertime(today, 90, 'Finish signboard')
    await expect(api.requestOvertime(today, 30, 'again')).rejects.toThrow(/already an overtime/)
    await expect(api.requestOvertime('2999-01-01', 30, 'future')).rejects.toThrow()
    await expect(api.requestOvertime(today, 5, 'x')).rejects.toThrow()
    const [r] = await api.listOvertime()
    await expect(api.decideOvertime(r.id, true, 90, '')).rejects.toThrow(/Owner/)
    await login(api, 'production2')
    expect(await api.listOvertime()).toHaveLength(0)
    await login(api, 'owner')
    expect((await api.listOvertime({ status: 'pending' }))).toHaveLength(1)
    await api.decideOvertime(r.id, true, 60, 'One hour')
    const [d] = await api.listOvertime({ userId: 'u-prod1' })
    expect(d.status).toBe('approved')
    expect(d.approved_min).toBe(60)
    await expect(api.decideOvertime(r.id, false, null, '')).rejects.toThrow(/already decided/)
  })

  it('overtime is for Production & Installation and Designer only; only the Owner can record it for someone else', async () => {
    const today = new Date().toISOString().slice(0, 10)
    const old = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10)
    await login(api, 'designer')
    await api.requestOvertime(today, 60, 'late proof') // Designers may ask
    await login(api, 'admin')
    await expect(api.requestOvertime(today, 60, 'x')).rejects.toThrow(/Production & Installation and Designer/) // Admin may not
    await expect(api.requestOvertime(today, 60, 'x', 'u-prod1')).rejects.toThrow(/Only the Owner/)
    await login(api, 'production1')
    await expect(api.requestOvertime(today, 60, 'x', 'u-prod2')).rejects.toThrow(/Only the Owner/)
    await expect(api.requestOvertime(old, 60, 'night install')).rejects.toThrow(/Too long ago/)
    await login(api, 'owner')
    await expect(api.requestOvertime(today, 60, 'x')).rejects.toThrow(/Production & Installation and Designer/) // Owner has no overtime
    await expect(api.requestOvertime(today, 60, 'x', 'u-admin')).rejects.toThrow(/Production & Installation and Designer/)
    await api.requestOvertime(old, 120, 'Staff forgot: night installation', 'u-prod2') // Owner may go back further than 31 days
    const [r] = await api.listOvertime({ userId: 'u-prod2' })
    expect(r.status).toBe('pending') // still needs the Owner's approval
    await expect(api.requestOvertime(old, 30, 'dup', 'u-prod2')).rejects.toThrow(/already an overtime/)
  })

  it('employee profile fields save and older demo data still loads', async () => {
    await login(api, 'owner')
    const d = await api.getStaffDetails('u-prod1')
    expect(d?.employee_no).toBe('WAN-002')
    await api.saveStaffDetails({ ...d!, employment_status: 'resigned', end_date: '2026-12-31' })
    expect((await api.getStaffDetails('u-prod1'))?.employment_status).toBe('resigned')
    await login(api, 'production1')
    expect((await api.getStaffDetails('u-prod1'))?.supervisor_id).toBe('u-owner')
    await expect(api.getStaffDetails('u-prod2')).resolves.toBeNull()
  })
})
