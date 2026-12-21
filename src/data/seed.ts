// MOCK DATA for the demo preview only. Every name, phone number and price here
// is invented for testing and is NOT WAN ADVERTISING data. Prices are typed by
// hand as examples; no pricing formula is used or implied.

import { DEFAULT_ROLE_PERMISSIONS, MODULES, ROLES } from '../lib/permissions'
import type { Assignment, Customer, Order, OrderEvent, OrderItem, OrderPricing } from '../lib/types'
import type { OrderStatus } from '../lib/workflow'
import { DEFAULT_SCHEDULE_SETTINGS } from '../lib/schedule'
import { seedAttendance } from './demo-attendance'
import { seedFinance } from './demo-finance'
import { seedPayroll } from './demo-payroll'
import { emptyInventory, type InventoryTables } from './demo-inventory'
import type { Material } from '../lib/inventory'
import { DEFAULT_DISPLAY_SETTINGS, DEFAULT_PRODUCTION_STEPS, nextOrderNo, type DemoDb } from './demo'

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

export const DEMO_PASSWORD = 'demo1234'

export const DEMO_ACCOUNTS = [
  { id: 'u-owner', email: 'owner@demo.test', full_name: 'Demo Owner', role: 'owner', department: 'Management', job_title: 'Owner' },
  { id: 'u-admin', email: 'admin@demo.test', full_name: 'Demo Admin', role: 'admin', department: 'Office', job_title: 'Admin Executive' },
  { id: 'u-designer', email: 'designer@demo.test', full_name: 'Demo Designer', role: 'designer', department: 'Design', job_title: 'Graphic Designer' },
  { id: 'u-prod1', email: 'production1@demo.test', full_name: 'Demo Production 1', role: 'production', department: 'Production & Installation', job_title: 'Production Technician' },
  { id: 'u-prod2', email: 'production2@demo.test', full_name: 'Demo Production 2', role: 'production', department: 'Production & Installation', job_title: 'Production Technician' },
] as const

const hours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString()

export function buildSeed(): DemoDb {
  const db: DemoDb = {
    version: 1,
    users: DEMO_ACCOUNTS.map((a) => ({ ...a, phone: '012-000 0000', active: true, password: DEMO_PASSWORD, created_at: hours(-24 * 60) })),
    // Demo copy of migration 0011: filled in by upgradeIntegrity() when the demo data is first loaded.
    lookups: [],
    staff_schedules: [],
    skill_defs: undefined as never, // filled by upgradeCompetency() after the finance seed (old 3-level skills are migrated)
    skill_assessments: [],
    staff_documents: [],
    kpi_defs: undefined as never, // filled by upgradeKpi()
    kpi_scores: [],
    performance_reviews: [],
    career_levels: undefined as never, // filled by upgradeCareer()
    staff_levels: [],
    salary_bands: [],
    salary_changes: [],
    bonuses: [],
    overtime_requests: [],
    deadline_changes: [],
    assignment_history: [],
    delays: [],
    issues: [],
    step_events: [],
    role_permissions: ROLES.flatMap((role) => MODULES.map((module) => ({ role, module, level: DEFAULT_ROLE_PERMISSIONS[role][module] }))),
    user_permissions: [],
    audit: [],
    customers: [],
    orders: [],
    items: [],
    pricing: [],
    assignments: [],
    events: [],
    files: [],
    installation: [],
    counters: {},
    production_steps: clone(DEFAULT_PRODUCTION_STEPS),
    order_steps: [],
    display_settings: clone(DEFAULT_DISPLAY_SETTINGS),
    display_devices: [],
    display_version: 1,
    schedule_settings: clone(DEFAULT_SCHEDULE_SETTINGS),
    ...emptyInventory(),
    attendance_settings: undefined as never, punches: [], attendance_requests: [], leave_requests: [], site_checkins: [],
    expenses: [], order_costs: [], staff_details: [], leave_entitlements: [], staff_skills: [], staff_training: [], payslips: [],
  }

  const cust = (name: string, phone: string, company = ''): Customer => {
    const c = { id: `c-${db.customers.length + 1}`, name, phone, company, notes: 'MOCK customer', created_at: hours(-24 * 30) }
    db.customers.push(c)
    return c
  }
  const c1 = cust('Mock Customer Kedai Runcit', '011-1111 1111', 'Mock Trading')
  const c2 = cust('Mock Customer Kafe', '012-2222 2222', 'Mock Cafe Sdn Bhd')
  const c3 = cust('Mock Customer Klinik', '013-3333 3333', 'Mock Clinic')
  const c4 = cust('Mock Customer Individu', '014-4444 4444')

  type Seed = {
    c: Customer
    title: string
    status: OrderStatus
    design: boolean
    install: boolean
    deadlineH: number
    items: Omit<OrderItem, 'id' | 'order_id'>[]
    price?: number[]
    assign?: Partial<Record<Assignment['job_type'], string[]>>
    path: OrderStatus[]
    createdH: number
  }
  const seeds: Seed[] = [
    {
      c: c1, title: 'Shop front signboard', status: 'design', design: true, install: true, deadlineH: 24 * 5, createdH: -30,
      items: [{ product_category: 'Signboard', product: 'Signboard (mock item)', specs: '10 ft x 3 ft, MOCK spec', quantity: 1, unit: 'pc' }],
      price: [1500], assign: { design: ['u-designer'] }, path: ['new', 'design'],
    },
    {
      c: c2, title: 'Opening promo banners', status: 'awaiting_approval', design: true, install: false, deadlineH: 24 * 2, createdH: -72,
      items: [{ product_category: 'Banner', product: 'Banner (mock item)', specs: '6 ft x 3 ft, eyelets, MOCK spec', quantity: 4, unit: 'pc' }],
      price: [45], assign: { design: ['u-designer'], production: ['u-prod1'] }, path: ['new', 'design', 'awaiting_approval'],
    },
    {
      c: c3, title: 'Window stickers', status: 'production', design: false, install: true, deadlineH: -5, createdH: -120,
      items: [{ product_category: 'Sticker', product: 'Sticker (mock item)', specs: '24 in x 36 in, MOCK spec', quantity: 6, unit: 'pc' }],
      price: [38], assign: { production: ['u-prod1', 'u-prod2'], installation: ['u-prod1'] }, path: ['new', 'production'],
    },
    {
      c: c4, title: 'Event board', status: 'approved', design: true, install: false, deadlineH: 24 * 1, createdH: -96,
      items: [{ product_category: 'Board', product: 'Board (mock item)', specs: '2 ft x 3 ft, MOCK spec', quantity: 2, unit: 'pc' }],
      price: [60], assign: { design: ['u-designer'], production: ['u-prod2'] }, path: ['new', 'design', 'awaiting_approval', 'approved'],
    },
    {
      c: c1, title: 'Signboard installation', status: 'installation', design: false, install: true, deadlineH: 6, createdH: -200,
      items: [{ product_category: 'Signboard', product: 'Signboard (mock item)', specs: '8 ft x 2 ft, MOCK spec', quantity: 1, unit: 'pc' }],
      price: [900], assign: { production: ['u-prod2'], installation: ['u-prod1', 'u-prod2'] }, path: ['new', 'production', 'installation'],
    },
    {
      c: c2, title: 'Menu stickers', status: 'ready_for_collection', design: false, install: false, deadlineH: -24, createdH: -150,
      items: [{ product_category: 'Sticker', product: 'Sticker (mock item)', specs: 'A4, MOCK spec', quantity: 10, unit: 'pc' }],
      price: [8], assign: { production: ['u-prod1'] }, path: ['new', 'production', 'ready_for_collection'],
    },
    {
      c: c3, title: 'Clinic banner', status: 'completed', design: true, install: false, deadlineH: -24 * 7, createdH: -24 * 12,
      items: [{ product_category: 'Banner', product: 'Banner (mock item)', specs: '10 ft x 4 ft, MOCK spec', quantity: 1, unit: 'pc' }],
      price: [120], assign: { design: ['u-designer'], production: ['u-prod2'] },
      path: ['new', 'design', 'awaiting_approval', 'approved', 'production', 'ready_for_collection', 'completed'],
    },
    {
      c: c4, title: 'Birthday backdrop (new, not priced)', status: 'new', design: true, install: false, deadlineH: 24 * 4, createdH: -2,
      items: [{ product_category: 'Banner', product: 'Banner (mock item)', specs: '8 ft x 6 ft, MOCK spec', quantity: 1, unit: 'pc' }],
      path: ['new'],
    },
    // Older completed MOCK jobs, so Finance and Performance have something to show.
    {
      c: c1, title: 'Lightbox signboard', status: 'completed', design: false, install: true, deadlineH: -24 * 35, createdH: -24 * 45,
      items: [{ product_category: 'Signboard', product: 'Signboard (mock item)', specs: '12 ft x 3 ft lightbox, MOCK spec', quantity: 1, unit: 'pc' }],
      price: [2800], assign: { production: ['u-prod1', 'u-prod2'], installation: ['u-prod2'] },
      path: ['new', 'production', 'installation', 'completed'],
    },
    {
      c: c2, title: 'Promo bunting', status: 'completed', design: true, install: false, deadlineH: -24 * 18, createdH: -24 * 25,
      items: [{ product_category: 'Banner', product: 'Bunting (mock item)', specs: '2 ft x 5 ft, MOCK spec', quantity: 20, unit: 'pc' }],
      price: [18], assign: { design: ['u-designer'], production: ['u-prod1'] },
      path: ['new', 'design', 'awaiting_approval', 'approved', 'production', 'ready_for_collection', 'completed'],
    },
    {
      c: c4, title: 'Car decal sticker', status: 'completed', design: false, install: false, deadlineH: -24 * 6, createdH: -24 * 8,
      items: [{ product_category: 'Sticker', product: 'Sticker (mock item)', specs: 'Cut sticker, MOCK spec', quantity: 2, unit: 'set' }],
      price: [125], assign: { production: ['u-prod2'] },
      path: ['new', 'production', 'ready_for_collection', 'completed'],
    },
  ]

  for (const s of seeds) {
    const created = new Date(Date.now() + s.createdH * 3600_000)
    const id = `o-${db.orders.length + 1}`
    const o: Order = {
      id,
      order_no: nextOrderNo(db, created),
      customer_id: s.c.id,
      customer_name: s.c.name,
      title: s.title,
      status: s.status,
      held_from_status: null,
      needs_design: s.design,
      needs_installation: s.install,
      deadline: hours(s.deadlineH),
      priority: s.deadlineH < 12 ? 'urgent' : 'normal',
      notes: 'MOCK order for demo',
      created_by: 'u-admin',
      created_at: created.toISOString(),
      updated_at: created.toISOString(),
    }
    db.orders.push(o)
    const items = s.items.map((it, i) => ({ ...it, id: `${id}-i${i + 1}`, order_id: id }))
    db.items.push(...items)
    if (s.price) {
      const lines = items.map((it, i) => ({ item_id: it.id, unit_price: s.price![i], amount: s.price![i] * it.quantity }))
      const total = lines.reduce((a, l) => a + l.amount, 0)
      const p: OrderPricing = {
        order_id: id,
        lines,
        discount: 0,
        total,
        payment_status: s.status === 'completed' ? 'paid' : 'deposit',
        amount_paid: s.status === 'completed' ? total : Math.round(total * 0.5),
        price_snapshot: { source: 'manual', note: 'MOCK price typed by hand' },
        priced_by: 'u-admin',
        priced_at: created.toISOString(),
      }
      db.pricing.push(p)
    }
    for (const [job, users] of Object.entries(s.assign ?? {})) for (const u of users) db.assignments.push({ order_id: id, user_id: u, job_type: job as Assignment['job_type'] })
    if (s.install)
      db.installation.push({ order_id: id, site_address: 'MOCK address, Jalan Contoh, Kuala Lumpur', contact_name: 'Mock Site Contact', contact_phone: '019-999 9999', scheduled_at: hours(s.deadlineH - 2), notes: 'MOCK' })

    const step = Math.max(1, Math.floor(-s.createdH / (s.path.length + 1)))
    s.path.forEach((st, i) => {
      const at = new Date(created.getTime() + i * step * 3600_000).toISOString()
      const e: OrderEvent = {
        id: `${id}-e${i}`,
        order_id: id,
        actor_id: 'u-admin',
        actor_name: 'Demo Admin',
        kind: i === 0 ? 'created' : 'status',
        from_status: i === 0 ? null : s.path[i - 1],
        to_status: st,
        delay_reason: null,
        note: i === 0 ? 'Order created' : st === 'approved' ? 'MOCK: customer approved on WhatsApp' : '',
        created_at: at,
      }
      db.events.push(e)
      o.updated_at = at
    })
  }
  // MOCK sizes, materials, production steps and site names for the Job Board.
  const item = (orderId: string, patch: Partial<OrderItem>) => Object.assign(db.items.find((i) => i.order_id === orderId)!, patch)
  item('o-1', { width: 10, height: 3, size_unit: 'ft', material: 'ACP 3mm + acrylic letters (mock)' })
  item('o-2', { width: 6, height: 3, size_unit: 'ft', material: 'Tarpaulin 440gsm (mock)' })
  item('o-3', { width: 24, height: 36, size_unit: 'in', material: 'White sticker UV (mock)' })
  item('o-4', { width: 2, height: 3, size_unit: 'ft', material: 'Foam board 5mm (mock)' })
  item('o-5', { width: 8, height: 2, size_unit: 'ft', material: 'Lightbox, ACP (mock)' })
  item('o-6', { width: 210, height: 297, size_unit: 'mm', material: 'Sticker matte (mock)' })
  const steps = (orderId: string, keys: string[], done: number) =>
    keys.forEach((k, i) =>
      db.order_steps.push({ order_id: orderId, step: k, sort: (i + 1) * 10, done_at: i < done ? hours(-3 + i) : null, done_by: i < done ? 'u-prod1' : null }),
    )
  steps('o-3', ['printing', 'cutting', 'quality_control'], 1)
  steps('o-4', ['printing', 'cutting'], 0)
  steps('o-5', ['fabrication', 'quality_control'], 2)
  steps('o-1', ['printing', 'fabrication', 'quality_control'], 0)
  for (const i of db.installation) i.site_name = i.order_id === 'o-5' ? 'Mock Kedai Runcit (Branch 2)' : 'Mock Klinik'
  db.events.push({ id: 'o-1-ds', order_id: 'o-1', actor_id: 'u-designer', actor_name: 'Demo Designer', kind: 'design_started', from_status: null, to_status: null, delay_reason: null, note: 'Design started', created_at: hours(-1) })

  // One example delay so the timeline shows how delays look.
  db.events.push({
    id: 'o-3-delay',
    order_id: 'o-3',
    actor_id: 'u-prod1',
    actor_name: 'Demo Production 1',
    kind: 'delay',
    from_status: null,
    to_status: null,
    delay_reason: 'material',
    note: 'MOCK: waiting for sticker roll',
    created_at: hours(-8),
  })
  Object.assign(db, seedInventory(db))
  Object.assign(db, seedAttendance(db))
  Object.assign(db, seedFinance(db))
  Object.assign(db, seedPayroll())
  // MOCK material usage on the completed jobs (cost snapshot at the mock cost price).
  const usage = (order: string, mat: string, qty: number, cost: number | null, daysAgo: number) => {
    const id = `mv-${order}-${mat}`
    db.stock_movements.push({ id, material_id: mat, kind: 'used', qty: -qty, balance_after: db.materials.find((m) => m.id === mat)?.on_hand ?? 0, order_id: order, note: 'MOCK usage', created_by: 'u-prod1', created_at: hours(-24 * daysAgo) })
    db.stock_movement_costs.push({ movement_id: id, unit_cost: cost, amount: cost == null ? null : Math.round(cost * qty * 100) / 100 })
  }
  usage('o-9', 'm-1', 3, 95, 38)
  usage('o-9', 'm-10', 2, null, 38) // hollow bar had no cost yet: shown as "usage without cost"
  usage('o-10', 'm-4', 200, 0.35, 20)
  usage('o-10', 'm-7', 2, 12, 20)
  usage('o-11', 'm-5', 12, 0.6, 7)
  usage('o-7', 'm-4', 40, 0.35, 9)
  // The bunting job was late because the customer approved late: never counted against staff.
  db.events.push({ id: 'o-10-delay', order_id: 'o-10', actor_id: 'u-designer', actor_name: 'Demo Designer', kind: 'delay', from_status: null, to_status: null, delay_reason: 'customer_approval', note: 'MOCK: customer approved 3 days late', created_at: hours(-24 * 21) })
  return db
}

/** MOCK materials, stock and supplier costs (invented, not WAN ADVERTISING data). */
export function seedInventory(db: Pick<DemoDb, 'orders'>): InventoryTables {
  const t = emptyInventory()
  const day = (d: number) => new Date(Date.now() + 8 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10)
  const mats: [string, string, Material['category'], string, number, number, number | null][] = [
    // code, name, category, unit, low level, on hand, mock unit cost
    ['ACP-3', 'ACP 3mm sheet 4x8 (mock)', 'boards', 'sheet', 3, 8, 95],
    ['FOAM-5', 'Foam board 5mm 4x8 (mock)', 'boards', 'sheet', 5, 4, 28],
    ['ACR-3', 'Acrylic 3mm clear 4x8 (mock)', 'boards', 'sheet', 2, 6, 160],
    ['TARP-440', 'Tarpaulin 440gsm roll (mock)', 'printing', 'sqft', 500, 1800, 0.35],
    ['STK-UV', 'White sticker UV roll (mock)', 'printing', 'sqft', 300, 240, 0.6],
    ['INK-C', 'Eco-solvent ink cyan 1L (mock)', 'printing', 'bottle', 2, 5, 120],
    ['EYE-10', 'Eyelets 10mm (mock)', 'finishing', 'pack', 3, 10, 12],
    ['LAM-M', 'Matte lamination roll (mock)', 'finishing', 'sqft', 200, 900, 0.25],
    ['SCR-1', 'Screws 1 inch (mock)', 'hardware', 'box', 2, 7, 9.5],
    ['HB-25', 'Hollow bar 1x1 inch 20ft (mock)', 'hardware', 'length', 4, 2, null],
  ]
  const created = new Date(Date.now() - 20 * 86_400_000).toISOString()
  mats.forEach(([code, name, category, unit, low, onHand, cost], i) => {
    const id = `m-${i + 1}`
    t.materials.push({ id, code, name, category, unit, low_stock_level: low, on_hand: onHand, active: true, notes: 'MOCK material', created_at: created, updated_at: created })
    t.stock_movements.push({ id: `${id}-r`, material_id: id, kind: 'received', qty: onHand, balance_after: onHand, order_id: null, note: 'MOCK opening stock', created_by: 'u-admin', created_at: created })
    if (cost != null) t.material_costs.push({ id: `${id}-c`, material_id: id, supplier: 'Mock Supplier Sdn Bhd', unit_cost: cost, effective_from: day(-20), note: 'MOCK price', created_at: created })
  })
  t.material_price_rules.push({ material_id: 'm-1', mode: 'markup', fixed_price: null, markup_pct: 60, }, { material_id: 'm-5', mode: 'fixed', fixed_price: 1.2, markup_pct: null })
  // One usage on a mock order, so the order page shows "Materials used".
  if (db.orders.some((o) => o.id === 'o-3')) {
    const m = t.materials.find((x) => x.id === 'm-5')!
    m.on_hand -= 40
    t.stock_movements.push({ id: 'mv-used-1', material_id: 'm-5', kind: 'used', qty: -40, balance_after: m.on_hand, order_id: 'o-3', note: 'MOCK usage', created_by: 'u-prod1', created_at: new Date(Date.now() - 4 * 3600_000).toISOString() })
    t.stock_movement_costs.push({ movement_id: 'mv-used-1', unit_cost: 0.6, amount: 24 })
  }
  return t
}




