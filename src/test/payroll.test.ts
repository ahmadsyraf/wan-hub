import { describe, expect, it } from 'vitest'
import { freshApi, login } from './helpers'
import { attendanceDeduction, bankFileCsv, bankFileRows, checkPayslip, computePay, copyPayslip, emptyPayslip, withAttendanceDeduction, type Payslip } from '../lib/payroll'
import { visibleNav } from '../lib/nav'
import { isUnpaidLeave, LEAVE_TYPES } from '../lib/attendance'

const input = {
  ...emptyPayslip('u-prod2', '2026-06-01'),
  basic: 2000,
  allowances: [{ label: 'Transport', amount: 150 }],
  overtime: 100,
  deductions: [{ label: 'Advance', amount: 200 }],
  epf_employee: 247.5,
  epf_employer: 292.5,
  socso_employee: 11.25,
  socso_employer: 39.35,
  eis_employee: 4.5,
  eis_employer: 4.5,
}

describe('payslip rules (same as SQL 0009)', () => {
  it('net = basic + allowances + overtime - deductions - employee statutory - PCB; employer share not deducted', () => {
    expect(computePay(input)).toEqual({ gross: 2250, total_deductions: 463.25, net: 1786.75 })
    expect(checkPayslip({ ...input, pcb: 5000 })).toMatch(/more than the gross/)
    expect(checkPayslip({ ...input, basic: -1 })).toMatch(/negative/)
    expect(checkPayslip({ ...input, allowances: [{ label: ' ', amount: 1 }] })).toMatch(/needs a name/)
  })

  it('suggested deduction: basic ÷ 26 × (absent + unpaid leave); replaces an old suggestion; not copied to next month', () => {
    expect(attendanceDeduction(2600, 0, 0)).toBeNull()
    expect(attendanceDeduction(2600, 2, 1)).toMatchObject({ amount: 300, auto: 'attendance' })
    expect(attendanceDeduction(2000, 1, 0)?.amount).toBe(76.92)
    const a = withAttendanceDeduction({ ...input, basic: 2600 }, 1, 0)
    expect(a.deductions.map((l) => l.amount)).toEqual([100, 200])
    const b = withAttendanceDeduction(a, 2, 0)
    expect(b.deductions.map((l) => l.amount)).toEqual([200, 200]) // replaced, advance kept
    expect(withAttendanceDeduction(b, 0, 0).deductions.map((l) => l.amount)).toEqual([200])
    expect(copyPayslip({ ...b, id: 'x' } as Payslip, '2026-07-01').deductions).toEqual([{ label: 'Advance', amount: 200 }])
  })

  it("company leave types: annual and medical paid; emergency and unpaid go into the deduction", () => {
    expect(Object.keys(LEAVE_TYPES)).toEqual(['annual', 'medical', 'emergency', 'unpaid'])
    expect(['annual', 'medical', 'emergency', 'unpaid'].map(isUnpaidLeave)).toEqual([false, false, true, true])
  })

  it('bank file: Public Bank is same-bank, others IBG; people without bank details are listed, not paid', () => {
    const slip = (user_id: string, net: number) => ({ user_id, period: '2026-11-01', net }) as Payslip
    const { rows, missing } = bankFileRows([slip('a', 1786.75), slip('b', 1500), slip('c', 900)], [
      { user_id: 'a', full_name: 'Ali, Bin "A"', ic_no: '900101-14-5678', bank_name: 'Public Bank', bank_account_no: '3100-0000-01' },
      { user_id: 'b', full_name: 'Siti', ic_no: '', bank_name: 'Maybank', bank_account_no: '164000000002' },
      { user_id: 'c', full_name: 'Abu', ic_no: '', bank_name: '', bank_account_no: '' },
    ])
    expect(missing).toEqual(['Abu'])
    expect(rows.map((r) => [r.transfer, r.bic, r.account_no, r.ic_no])).toEqual([['same_bank', 'PBBEMYKL', '3100000001', '900101145678'], ['other_bank', 'MBBEMYKL', '164000000002', '']])
    const csv = bankFileCsv(rows)
    expect(csv.split('\r\n')[1]).toBe('1,"Ali, Bin ""A""",900101145678,Public Bank,PBBEMYKL,3100000001,1786.75,Public Bank,GAJI 112026')
  })
})

describe('payroll access (demo backend)', () => {
  it('only the Owner manages payroll; staff see only their own payslips, and only once paid', async () => {
    const api = freshApi()
    await login(api, 'admin')
    await expect(api.savePayslip(input)).rejects.toThrow(/Only the Owner/)
    expect(await api.listPayslips()).toEqual([])

    await login(api, 'owner')
    const id = await api.savePayslip(input)
    expect(await api.savePayslip({ ...input, basic: 2100 })).toBe(id) // one per person per month
    await login(api, 'production2')
    expect((await api.listPayslips()).some((p) => p.id === id)).toBe(false) // draft is hidden

    await login(api, 'owner')
    expect(await api.markPayslipsPaid([id])).toBe(1)
    await expect(api.savePayslip(input)).rejects.toThrow(/already paid/)
    await expect(api.deletePayslip(id)).rejects.toThrow(/Only a draft/)

    await login(api, 'production2')
    const mine = await api.listPayslips()
    expect(mine.every((p) => p.user_id === 'u-prod2' && p.status === 'paid')).toBe(true)
    expect(mine.find((p) => p.id === id)?.net).toBe(1886.75)
    await login(api, 'production1')
    expect((await api.listPayslips()).some((p) => p.id === id)).toBe(false)
    await expect(api.saveStaffDetails({ user_id: 'u-prod1', employee_no: '', employment_status: 'confirmed', end_date: null, supervisor_id: null, start_date: null, employment_type: '', emergency_contact_name: '', emergency_contact_phone: '', ic_no: '', bank_name: 'Maybank', bank_account_no: '1' })).rejects.toThrow()

    await login(api, 'owner')
    await api.reopenPayslip(id)
    await login(api, 'production2')
    expect((await api.listPayslips()).some((p) => p.id === id)).toBe(false)
  })

  it('Payroll menu is Owner only; My Payslips is for staff', () => {
    const owner = visibleNav({} as never, 'owner').map((n) => n.to)
    const prod = visibleNav({} as never, 'production').map((n) => n.to)
    expect(owner).toContain('/payroll')
    expect(owner).not.toContain('/payslips')
    expect(prod).toContain('/payslips')
    expect(prod).not.toContain('/payroll')
  })

  it('Staff menu is My Profile for everyone but the Owner', () => {
    const perms = { staff: 'limited' } as never
    expect(visibleNav(perms, 'owner').find((n) => n.module === 'staff')).toMatchObject({ to: '/staff', label: 'Staff' })
    expect(visibleNav(perms, 'admin').find((n) => n.module === 'staff')).toMatchObject({ to: '/profile', label: 'My Profile' })
  })
})

describe('date picker rule', async () => {
  const { blockedReason } = await import('../lib/schedule')
  it('Fridays and public holidays cannot be chosen; other days can', () => {
    expect(blockedReason('2026-12-25', [])).toBe('Friday (closed)')
    expect(blockedReason('2026-12-24', ['2026-12-24'])).toBe('Public holiday')
    expect(blockedReason('2026-12-27', [])).toBeNull() // Sunday is a working day
    expect(blockedReason('2026-12-26', [])).toBeNull() // Saturday half day
    expect(blockedReason('2026-12-21', [], '2026-12-22')).toBe('Too early')
  })
})

describe('overtime suggestion (hourly = basic ÷ 26 ÷ 8, Employment Act rates)', async () => {
  const { overtimeLines, overtimeWork, withOvertime, copyPayslip: copy } = await import('../lib/payroll')
  it('working day 1.5×; Friday ½ or 1 day, 2× after 8 h; public holiday 2 days, 3× after 8 h', () => {
    // basic 2600 → day 100, hour 12.50
    const lines = overtimeLines(2600, { normal_min: 120, rest_day_min: [180, 390, 600], holiday_min: [480, 600] })
    expect(lines.map((l) => l.amount)).toEqual([37.5, 50 + 100 + 100 + 50, 200 + 200 + 75])
    expect(overtimeLines(0, { normal_min: 60, rest_day_min: [], holiday_min: [] })).toEqual([])
  })
  it('reads attendance rows: extra on working days, full hours on Fridays and holidays', () => {
    const rows = [
      { user_id: 'u', day: '2026-12-20', schedule: {}, worked_min: 495, extra_min: 15 },
      { user_id: 'u', day: '2026-12-18', schedule: null, worked_min: 390, extra_min: 390 },
      { user_id: 'u', day: '2026-12-24', schedule: null, worked_min: 300, extra_min: 300 },
      { user_id: 'x', day: '2026-12-20', schedule: {}, worked_min: 600, extra_min: 120 },
    ]
    expect(overtimeWork(rows, 'u', ['2026-12-24'])).toEqual({ normal_min: 15, rest_day_min: [390], holiday_min: [300] })
  })
  it('reads approved overtime requests: working day, Friday, public holiday; ignores unapproved and other people', async () => {
    const { overtimeFromRequests } = await import('../lib/payroll')
    const a = (user_id: string, work_date: string, status: string, approved_min: number | null) => ({ user_id, work_date, status, approved_min })
    const reqs = [
      a('u', '2026-12-20', 'approved', 180), // Sunday, working day
      a('u', '2026-12-18', 'approved', 390), // Friday
      a('u', '2026-12-24', 'approved', 300), // public holiday (closed)
      a('u', '2026-12-21', 'pending', null),
      a('u', '2026-12-22', 'rejected', null),
      a('x', '2026-12-20', 'approved', 600),
    ]
    expect(overtimeFromRequests(reqs, 'u', ['2026-12-24'])).toEqual({ normal_min: 180, rest_day_min: [390], holiday_min: [300] })
  })
  it('replaces an old suggestion and is not copied to the next month', () => {
    const base = { ...emptyPayslip('u', '2026-06-01'), basic: 2600, allowances: [{ label: 'Transport', amount: 150 }] }
    const a = withOvertime(base, { normal_min: 60, rest_day_min: [], holiday_min: [] })
    const b = withOvertime(a, { normal_min: 120, rest_day_min: [], holiday_min: [] })
    expect(b.allowances.map((l) => l.amount)).toEqual([150, 37.5])
    expect(copy({ ...b, id: 'x' } as Payslip, '2026-07-01').allowances).toEqual([{ label: 'Transport', amount: 150 }])
  })
})

describe('login with an ID instead of an email', async () => {
  const { toLoginEmail, loginLabel, checkLoginId } = await import('../lib/loginId')
  it('maps a simple ID to an internal login and back', () => {
    expect(toLoginEmail(' Ali ')).toBe('ali@staff.wanadvertising.com')
    expect(toLoginEmail('Owner@Demo.test')).toBe('owner@demo.test')
    expect(loginLabel('ali@staff.wanadvertising.com')).toBe('ali')
    expect(loginLabel('owner@demo.test')).toBe('owner@demo.test')
    expect(checkLoginId('ali')).toBeNull()
    expect(checkLoginId('a b')).toMatch(/no spaces/)
    expect(checkLoginId('x@y')).toMatch(/not valid/)
  })
  it('Owner creates an ID account, staff sign in with the ID, Owner resets the password', async () => {
    const api = freshApi()
    await login(api, 'owner')
    await api.createUser({ email: 'Ali', password: 'temp1234', full_name: 'Ali', phone: '', role: 'production', department: '', job_title: '' })
    await expect(api.createUser({ email: 'ali', password: 'temp1234', full_name: 'Ali 2', phone: '', role: 'production', department: '', job_title: '' })).rejects.toThrow(/already used/)
    const ali = (await api.listProfiles()).find((p) => p.full_name === 'Ali')!
    await api.setUserPassword(ali.id, 'newpass99')
    await api.signOut()
    await expect(api.signIn('ali', 'temp1234')).rejects.toThrow(/Wrong/)
    expect((await api.signIn('ALI', 'newpass99')).profile.id).toBe(ali.id)
    await expect(api.setUserPassword(ali.id, 'hacked123')).rejects.toThrow()
  })
})

describe('profile photos (demo backend, same rule as SQL 0010)', () => {
  it('own photo or Owner; others cannot see or change it', async () => {
    const api = freshApi()
    const jpg = 'data:image/jpeg;base64,AAAA'
    await login(api, 'production2')
    await api.setProfilePhoto('u-prod2', jpg)
    await expect(api.setProfilePhoto('u-prod1', jpg)).rejects.toThrow(/own photo/)
    await expect(api.setProfilePhoto('u-prod2', 'data:text/html;base64,AA')).rejects.toThrow(/not valid/)
    expect(await api.listProfilePhotos()).toEqual({ 'u-prod2': jpg })
    await login(api, 'admin')
    expect(await api.listProfilePhotos()).toEqual({})
    await login(api, 'owner')
    expect(Object.keys(await api.listProfilePhotos())).toEqual(['u-prod2'])
    await api.setProfilePhoto('u-prod2', null)
    expect(await api.listProfilePhotos()).toEqual({})
  })
})
