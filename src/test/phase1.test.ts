import { beforeEach, describe, expect, it } from 'vitest'

// Minimal browser stand-ins for the demo backend.
const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
}

const { DemoApi } = await import('../data/demo')
const { DEMO_PASSWORD } = await import('../data/seed')
const { effectivePermissions, DEFAULT_ROLE_PERMISSIONS } = await import('../lib/permissions')
const { allowedTransitions, isOverdue } = await import('../lib/workflow')
const { officeBoard, workshopBoard, officeSection } = await import('../lib/displayMapping')

const login = async (api: InstanceType<typeof DemoApi>, who: string) => api.signIn(`${who}@demo.test`, DEMO_PASSWORD)

describe('permissions', () => {
  it('production can never get pricing, material cost or finance', () => {
    const p = effectivePermissions('production', true, DEFAULT_ROLE_PERMISSIONS.production, { pricing: 'full', material_cost: 'full', finance: 'full' })
    expect(p.pricing).toBe('none')
    expect(p.material_cost).toBe('none')
    expect(p.finance).toBe('none')
  })
  it('admin discount only when owner sets it; designer never', () => {
    expect(effectivePermissions('admin', true, {}, {}).discount).toBe('none')
    expect(effectivePermissions('admin', true, {}, { discount: 'use' }).discount).toBe('use')
    expect(effectivePermissions('designer', true, {}, { discount: 'use' }).discount).toBe('none')
  })
  it('inactive users have no access; owner always full', () => {
    expect(effectivePermissions('admin', false, {}, {}).orders).toBe('none')
    expect(effectivePermissions('owner', true, {}, { orders: 'none' }).orders).toBe('full')
  })
})

describe('workflow', () => {
  const owner = effectivePermissions('owner', true, {}, {})
  it('job without design skips design; job without installation skips installation', () => {
    expect(allowedTransitions({ status: 'new', needs_design: false, needs_installation: false, held_from_status: null }, owner, 'x', []).map((t) => t.to)).toContain('production')
    expect(allowedTransitions({ status: 'new', needs_design: false, needs_installation: false, held_from_status: null }, owner, 'x', []).map((t) => t.to)).not.toContain('design')
    const after = allowedTransitions({ status: 'production', needs_design: false, needs_installation: false, held_from_status: null }, owner, 'x', []).map((t) => t.to)
    expect(after).toContain('ready_for_collection')
    expect(after).not.toContain('installation')
  })
  it('production staff must be assigned to start a job', () => {
    const prod = effectivePermissions('production', true, {}, {})
    const o = { status: 'approved' as const, needs_design: true, needs_installation: false, held_from_status: null }
    expect(allowedTransitions(o, prod, 'p1', [])).toHaveLength(0)
    expect(allowedTransitions(o, prod, 'p1', [{ order_id: 'o', user_id: 'p1', job_type: 'production' }]).map((t) => t.to)).toEqual(['production'])
  })
  it('overdue only for open orders past deadline', () => {
    expect(isOverdue({ deadline: '2000-01-01T00:00:00Z', status: 'production' })).toBe(true)
    expect(isOverdue({ deadline: '2000-01-01T00:00:00Z', status: 'completed' })).toBe(false)
  })
})

describe('demo backend', () => {
  let api: InstanceType<typeof DemoApi>
  beforeEach(() => {
    store.clear()
    api = new DemoApi()
  })

  it('production sees only assigned orders and never prices or customer phones', async () => {
    await login(api, 'production1')
    const orders = await api.listOrders()
    expect(orders.length).toBeGreaterThan(0)
    expect(orders.every((o) => o.assignees.some((a) => a.user_id === 'u-prod1'))).toBe(true)
    for (const o of orders) {
      const d = await api.getOrder(o.id)
      expect(d.pricing).toBeNull()
      expect(d.customer).toBeNull()
    }
    await expect(api.listCustomers()).rejects.toThrow()
    await expect(api.savePricing(orders[0].id, [], 0)).rejects.toThrow()
  })

  it('wrong password and deactivated account cannot sign in', async () => {
    await expect(api.signIn('admin@demo.test', 'nope')).rejects.toThrow('Wrong ID / email or password')
    await login(api, 'owner')
    await api.updateProfile('u-admin', { active: false })
    await api.signOut()
    await expect(login(api, 'admin')).rejects.toThrow('deactivated')
  })

  it('full order flow with audit trail', async () => {
    await login(api, 'admin')
    const id = await api.createOrder({
      customer_id: null, new_customer: { name: 'Test', phone: '0123456789', company: '' }, title: 'Test job',
      needs_design: false, needs_installation: false, deadline: null, priority: 'normal', notes: '',
      items: [{ product_category: 'Banner', product: 'Banner', specs: '', quantity: 3, unit: 'pc' }],
    })
    const d = await api.getOrder(id)
    expect(d.order_no).toMatch(/^WAN-\d{4}-\d{4}$/)
    await api.savePricing(id, [{ item_id: d.items[0].id, unit_price: 10, amount: 0 }], 0)
    expect((await api.getOrder(id)).pricing?.total).toBe(30)
    await expect(api.savePricing(id, [{ item_id: d.items[0].id, unit_price: 10, amount: 0 }], 5)).rejects.toThrow(/discount/i)
    expect((await api.listOrders({ q: '3456' })).map((o) => o.id)).toContain(id)
    await api.changeStatus(id, 'production', '')
    await api.setAssignees(id, 'production', ['u-prod1'])
    await api.signOut()
    await login(api, 'production1')
    await api.recordDelay(id, { reason: 'material', note: 'No roll' })
    await api.changeStatus(id, 'ready_for_collection', '')
    await expect(api.changeStatus(id, 'completed', '')).rejects.toThrow()
    await api.signOut()
    await login(api, 'owner')
    await api.changeStatus(id, 'completed', '')
    const audit = await api.listAudit()
    expect(audit.some((a) => a.table_name === 'orders' && a.actor_name === 'Demo Production 1')).toBe(true)
    expect(audit.some((a) => a.table_name === 'order_pricing')).toBe(true)
  })

  it('non-owner cannot open settings data', async () => {
    await login(api, 'admin')
    await expect(api.listAudit()).rejects.toThrow('Only the Owner')
    await expect(api.setRolePermission('designer', 'orders', 'manage')).rejects.toThrow('Only the Owner')
  })
})

describe('digital job board', () => {
  let api: InstanceType<typeof DemoApi>
  beforeEach(() => {
    store.clear()
    api = new DemoApi()
  })

  const pair = async (display: 'office' | 'workshop') => {
    await login(api, 'owner')
    const code = await api.createDisplayPairing(display, `${display} TV`)
    await api.signOut()
    return (await api.pairDisplay(code)).token
  }

  it('pairing works once; revoked and disabled displays get nothing', async () => {
    const token = await pair('workshop')
    expect((await api.getDisplayFeed(token)).display).toBe('workshop')
    await login(api, 'owner')
    const dev = (await api.listDisplayDevices())[0]
    expect(dev).not.toHaveProperty('token_hash')
    await api.revokeDisplayDevice(dev.id)
    await expect(api.getDisplayFeed(token)).rejects.toThrow('DISPLAY_REVOKED')
    const office = await pair('office')
    await login(api, 'owner')
    const s = (await api.listDisplaySettings()).find((x) => x.display === 'office')!
    await api.saveDisplaySettings({ ...s, enabled: false })
    await expect(api.getDisplayFeed(office)).rejects.toThrow('DISPLAY_DISABLED')
    await expect(api.pairDisplay('123456')).rejects.toThrow('Invalid or expired')
  })

  it('feeds never contain prices, payment or phone numbers; workshop hides customer name', async () => {
    const w = JSON.stringify(await api.getDisplayFeed(await pair('workshop')))
    const o = JSON.stringify(await api.getDisplayFeed(await pair('office')))
    for (const f of [w, o]) {
      expect(f).not.toMatch(/unit_price|amount_paid|payment|total|contact_phone|011-1111|019-999/)
    }
    expect(w).not.toContain('Mock Customer')
    expect(o).toContain('Mock Customer')
  })

  it('workflow moves orders between Office and Workshop sections automatically', async () => {
    const office = await pair('office')
    const workshop = await pair('workshop')
    await login(api, 'admin')
    const id = await api.createOrder({
      customer_id: 'c-1', title: 'Board flow', needs_design: true, needs_installation: false, deadline: null, priority: 'urgent', notes: '',
      items: [{ product_category: 'Board', product: 'Board', specs: '', quantity: 1, unit: 'pc', width: 2, height: 3, size_unit: 'ft', material: 'Foam' }],
    })
    const sectionOf = async () => officeSection((await api.getDisplayFeed(office)).orders.find((x) => x.id === id)!)
    expect(await sectionOf()).toBe('new')
    await api.changeStatus(id, 'design', '')
    expect(await sectionOf()).toBe('pending_design')
    await api.signOut()
    await login(api, 'designer')
    await api.startDesign(id)
    expect(await sectionOf()).toBe('designing')
    await api.changeStatus(id, 'awaiting_approval', '')
    expect(await sectionOf()).toBe('awaiting_approval')
    await api.changeStatus(id, 'approved', 'ok')
    expect(await sectionOf()).toBe('ready_for_production')
    await api.signOut()
    await login(api, 'admin')
    await api.setOrderSteps(id, ['printing', 'cutting'])
    await api.setAssignees(id, 'production', ['u-prod1'])
    const wcol = async () => workshopBoard(await api.getDisplayFeed(workshop)).columns.find((c) => c.orders.some((x) => x.id === id))?.key
    expect(await wcol()).toBe('ready_for_production')
    await api.signOut()
    await login(api, 'production1')
    await api.changeStatus(id, 'production', '')
    expect(await wcol()).toBe('ready_for_production')
    await api.setStepDone(id, 'printing', true)
    expect(await wcol()).toBe('cutting')
    expect((await api.getOrder(id)).status).toBe('production')
    await api.setStepDone(id, 'cutting', true)
    await api.changeStatus(id, 'ready_for_collection', '')
    expect(await wcol()).toBe('production_completed')
    expect(officeBoard(await api.getDisplayFeed(office)).sections.find((s) => s.key === 'ready_for_collection')!.orders.some((x) => x.id === id)).toBe(true)
    await expect(api.setStepDone(id, 'printing', false)).rejects.toThrow('Start production first')
  })
})

describe('schedule calendar', async () => {
  const { timeSlots, closedReason, loadLevel, DEFAULT_SCHEDULE_SETTINGS, klDay } = await import('../lib/schedule')
  it('working hours: 9am-6pm with 1-2pm break, Saturday half day, Friday closed', () => {
    const mon = timeSlots('2026-12-21')
    expect(mon[0]).toBe('09:00')
    expect(mon.at(-1)).toBe('18:00')
    expect(mon).not.toContain('13:00')
    expect(mon).not.toContain('13:30')
    expect(mon).toContain('14:00')
    expect(timeSlots('2026-12-26')).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00'])
    expect(timeSlots('2026-12-25')).toEqual([])
    expect(closedReason('2026-12-25', { closed_dates: [] })).toBe('Closed')
    expect(closedReason('2026-12-22', { closed_dates: ['2026-12-22'] })).toBe('Holiday')
  })
  it('colour levels follow the Owner thresholds', () => {
    const s = DEFAULT_SCHEDULE_SETTINGS
    expect([3, 4, 10, 11].map((n) => loadLevel('printing', n, s))).toEqual(['green', 'yellow', 'yellow', 'red'])
    expect([2, 3, 4, 5].map((n) => loadLevel('operating', n, s))).toEqual(['green', 'yellow', 'yellow', 'red'])
    expect([1, 2, 3].map((n) => loadLevel('installation', n, s))).toEqual(['green', 'yellow', 'red'])
  })
  it('counts printing, operating and installation per day; owner-only settings', async () => {
    const api = new DemoApi()
    await login(api, 'admin')
    const day = '2027-01-04'
    const id = await api.createOrder({
      customer_id: 'c-1', title: 'Load test', needs_design: false, needs_installation: true, deadline: `${day}T09:00:00.000Z`, priority: 'normal', notes: '',
      items: [{ product: 'Banner', description: '', quantity: 1, unit: 'pcs', specs: '' }],
    } as never)
    const get = async (ex?: string) => (await api.getScheduleLoad(day, day, ex))[0]
    expect(await get()).toMatchObject({ printing: 0, operating: 0 })
    await api.setOrderSteps(id, ['printing', 'cutting'])
    expect(await get()).toMatchObject({ printing: 1, operating: 1 })
    expect(await get(id)).toMatchObject({ printing: 0, operating: 0 })
    await api.saveInstallation({ order_id: id, site_name: 'X', site_address: '', contact_name: '', contact_phone: '', scheduled_at: `${day}T02:00:00.000Z`, notes: '' } as never)
    expect((await get()).installation).toBe(1)
    expect(klDay(`${day}T17:00:00.000Z`)).toBe('2027-01-05')
    await expect(api.saveScheduleSettings({ ...DEFAULT_SCHEDULE_SETTINGS, closed_dates: ['2027-01-01'] })).rejects.toThrow('Only the Owner')
    await api.signOut()
    await login(api, 'owner')
    await expect(api.saveScheduleSettings({ ...DEFAULT_SCHEDULE_SETTINGS, printing_red: 2 })).rejects.toThrow('red must be higher')
    await api.saveScheduleSettings({ ...DEFAULT_SCHEDULE_SETTINGS, closed_dates: ['2027-01-01'] })
    expect((await api.getScheduleSettings()).closed_dates).toEqual(['2027-01-01'])
  })
})

describe('selling price and payment', () => {
  it('only Owner and Admin, whatever the settings say', () => {
    expect(effectivePermissions('designer', true, DEFAULT_ROLE_PERMISSIONS.designer, { pricing: 'full' }).pricing).toBe('none')
    expect(effectivePermissions('admin', true, DEFAULT_ROLE_PERMISSIONS.admin, {}).pricing).toBe('manage')
    expect(effectivePermissions('owner', true, DEFAULT_ROLE_PERMISSIONS.owner, {}).pricing).toBe('full')
  })
})
