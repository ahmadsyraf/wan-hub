import jsQR from 'jsqr'
import QRCode from 'qrcode'
import { describe, expect, it } from 'vitest'
import { freshApi, login } from './helpers'
import { checkLocation, dayRow, distanceM, explainPunchError, klIso, leaveWorkingDays, scheduleFor, summarise, workedBetween, type Punch } from '../lib/attendance'
import { MOCK_OFFICE } from '../data/demo-attendance'

const punch = (user: string, day: string, kind: 'in' | 'out', time: string, method: Punch['method'] = 'gps'): Punch => ({
  id: `${user}${day}${kind}`, user_id: user, work_date: day, kind, at: klIso(day, time), method, lat: null, lng: null, accuracy_m: null, distance_m: null, note: '', replaces: null, voided_at: null, void_reason: null,
})
const grace = { late_grace_min: 10 }
const MON = '2026-12-21', FRI = '2026-12-25', SAT = '2026-12-26'
const after = new Date('2026-12-30T00:00:00Z')

describe('attendance rules (confirmed by the Owner)', () => {
  it('work hours: Sun–Thu 9–6 with 1h break, Saturday 9–1, Friday closed, holidays closed', () => {
    expect(scheduleFor(MON, [])).toMatchObject({ start: '09:00', end: '18:00', minutes: 480 })
    expect(scheduleFor(SAT, [])).toMatchObject({ start: '09:00', end: '13:00', minutes: 240 })
    expect(scheduleFor(FRI, [])).toBeNull()
    expect(scheduleFor(MON, [MON])).toBeNull()
    expect(workedBetween('08:55', '18:10')).toBe(495)
  })
  it('late only after 9:10 (10 min grace); absent when no clock-in on a working day', () => {
    expect(dayRow('u', MON, [punch('u', MON, 'in', '09:10')], [], grace, [], after).status).toBe('present')
    const late = dayRow('u', MON, [punch('u', MON, 'in', '09:11')], [], grace, [], after)
    expect(late).toMatchObject({ status: 'late', late_min: 11 })
    expect(dayRow('u', MON, [], [], grace, [], after).status).toBe('absent')
    expect(dayRow('u', FRI, [], [], grace, [], after).status).toBe('off')
    expect(dayRow('u', MON, [], [], grace, [MON], after).status).toBe('holiday')
    const leave = { id: 'l', user_id: 'u', user_name: '', leave_type: 'annual' as const, start_date: MON, end_date: MON, reason: '', status: 'approved' as const, decision_note: '', decided_at: null, created_at: '' }
    expect(dayRow('u', MON, [], [leave], grace, [], after).status).toBe('on_leave')
    expect(dayRow('u', MON, [], [{ ...leave, status: 'pending' }], grace, [], after).status).toBe('absent')
  })
  it('today before closing is "not clocked in yet", not absent', () => {
    expect(dayRow('u', MON, [], [], grace, [], new Date(klIso(MON, '10:00'))).status).toBe('not_in_yet')
  })
  it('worked time skips the break; extra time is shown only', () => {
    const r = dayRow('u', MON, [punch('u', MON, 'in', '09:00'), punch('u', MON, 'out', '19:00')], [], grace, [], after)
    expect(r).toMatchObject({ worked_min: 540, extra_min: 60, verified: true })
    const s = summarise([r])[0]
    expect(s).toMatchObject({ present: 1, extra_min: 60 })
    expect(dayRow('u', MON, [punch('u', MON, 'in', '09:00', 'manual')], [], grace, [], after).verified).toBe(false)
  })
  it('voided originals are ignored, corrections count', () => {
    const orig = { ...punch('u', MON, 'in', '09:30'), voided_at: '2026-12-22T00:00:00Z' }
    expect(dayRow('u', MON, [orig, punch('u', MON, 'in', '09:00', 'correction')], [], grace, [], after).status).toBe('present')
  })
  it('geofence: 50 m radius and 100 m accuracy', () => {
    const office = { lat: 3.1478, lng: 101.6953, radius_m: 50 }
    expect(checkLocation(office, 100, { lat: 3.1479, lng: 101.6953, accuracy: 20 })).toMatchObject({ distance: expect.any(Number) })
    expect(checkLocation(office, 100, { lat: 3.1490, lng: 101.6953, accuracy: 20 })).toMatch(/^OUTSIDE_GEOFENCE/)
    expect(checkLocation(office, 100, { lat: 3.1478, lng: 101.6953, accuracy: 150 })).toMatch(/^GPS_INACCURATE/)
    expect(checkLocation({ lat: null, lng: null, radius_m: 50 }, 100, { lat: 3, lng: 101, accuracy: 5 })).toMatch(/^OFFICE_NOT_SET/)
    expect(Math.round(distanceM(3.1478, 101.6953, 3.1490, 101.6953))).toBe(133)
    expect(explainPunchError('OUTSIDE_GEOFENCE: x')).toMatchObject({ retry: true, manual: true })
    expect(explainPunchError('ALREADY_IN: x')).toMatchObject({ manual: false })
  })
  it('leave counts working days only', () => {
    expect(leaveWorkingDays({ start_date: '2026-12-24', end_date: '2026-12-27' }, [])).toBe(3) // Thu, (Fri), Sat, Sun
  })
  it('the printed office QR can be read by the camera decoder', async () => {
    const token = 'WANHUB-ATT:0123456789abcdef0123456789abcdef0123'
    const qr = QRCode.create(token, { errorCorrectionLevel: 'M' })
    const n = qr.modules.size, scale = 6, quiet = 4, size = (n + quiet * 2) * scale
    const img = new Uint8ClampedArray(size * size * 4).fill(255)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.get(x, y))
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const i = (((y + quiet) * scale + dy) * size + (x + quiet) * scale + dx) * 4
        img[i] = img[i + 1] = img[i + 2] = 0
      }
    expect(jsQR(img, size, size)?.data).toBe(token)
  })
})

describe('demo attendance backend', () => {
  it('clock in/out with GPS, duplicates refused, staff see only their own', async () => {
    const api = freshApi()
    await login(api, 'designer')
    // the seed may already have clocked this user in today; work with whatever state it is in
    const inside = { lat: MOCK_OFFICE.lat, lng: MOCK_OFFICE.lng, accuracy: 10 }
    await expect(api.clockPunch('in', { lat: MOCK_OFFICE.lat + 0.01, lng: MOCK_OFFICE.lng, accuracy: 10 }, null)).rejects.toThrow(/OUTSIDE_GEOFENCE|ALREADY_IN/)
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
    const mine = await api.listPunches({ from: today, to: today })
    if (!mine.some((p) => p.kind === 'in')) await api.clockPunch('in', inside, null)
    await expect(api.clockPunch('in', inside, null)).rejects.toThrow(/ALREADY_IN/)
    const all = await api.listPunches({ from: '2000-01-01', to: today })
    expect(all.every((p) => p.user_id === 'u-designer')).toBe(true)
    await expect(api.correctAttendance('u-designer', today, 'in', '09:00', 'x')).rejects.toThrow(/Owner/)
  })
  it('QR required: wrong or missing code refused; manual request approved by owner', async () => {
    const api = freshApi()
    await login(api, 'owner')
    const token = await api.generateOfficeQr()
    const s = await api.getAttendanceSettings()
    await api.saveAttendanceSettings({ ...s, qr_required: true })
    await login(api, 'production2')
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
    const st = (await api.listPunches({ from: today, to: today })).some((p) => p.kind === 'in' && !p.voided_at) ? 'out' : 'in'
    const inside = { lat: MOCK_OFFICE.lat, lng: MOCK_OFFICE.lng, accuracy: 10 }
    await expect(api.clockPunch(st, inside, null)).rejects.toThrow(/QR_REQUIRED/)
    await expect(api.clockPunch(st, inside, 'WANHUB-ATT:old')).rejects.toThrow(/QR_INVALID/)
    expect((await api.clockPunch(st, inside, token)).method).toBe('gps_qr')
    await api.requestAttendance('in', today, '09:00', 'started at site')
    await expect(api.decideAttendanceRequest((await api.listAttendanceRequests(true))[0].id, true, '')).rejects.toThrow(/Owner/)
    await login(api, 'owner')
    const req = (await api.listAttendanceRequests(true)).find((r) => r.reason === 'started at site')!
    await api.decideAttendanceRequest(req.id, true, 'ok')
    const ps = await api.listPunches({ from: today, to: today, userId: 'u-prod2' })
    expect(ps.find((p) => p.kind === 'in' && !p.voided_at)?.method).toBe('manual')
  })
})
