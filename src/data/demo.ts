// DEMO backend. Runs entirely in the browser with MOCK data in localStorage.
// It applies the same permission and workflow rules as the database so the
// preview behaves like the real system, but it is NOT secure: anyone can edit
// localStorage. Never use demo mode for real company data.

import { checkLoginId, toLoginEmail } from '../lib/loginId'
import {
  can,
  effectivePermissions,
  type Level,
  type Module,
  type PermissionMap,
  type Role,
  DEFAULT_ROLE_PERMISSIONS,
  MODULES,
  ROLES,
} from '../lib/permissions'
import type {
  Assignment,
  AuditEntry,
  Customer,
  DelayInput,
  StatusReason,
  DisplayDevice,
  DisplayFeed,
  DisplayName,
  DisplaySettings,
  ProductionStep,
  FileKind,
  InstallationDetails,
  JobType,
  NewOrderInput,
  NewUserInput,
  Order,
  OrderDetail,
  OrderEvent,
  OrderFile,
  OrderItem,
  OrderPricing,
  OrderSummary,
  PaymentStatus,
  PriceLine,
  Profile,
  RolePermission,
  StaffName,
  UserPermission,
} from '../lib/types'
import { allowedTransitions, isOpen, STATUSES, type OrderStatus } from '../lib/workflow'
import { countLoad, DEFAULT_SCHEDULE_SETTINGS, validateScheduleSettings, type ScheduleSettings } from '../lib/schedule'
import { ApiError, type DataApi, type InventoryApi, type AttendanceApi, type FinanceApi, type HrApi, type IntegrityApi, type StaffMgmtApi, type CompetencyApi, type KpiApi, type ReviewApi, type CareerApi, type CompensationApi, type OrderFilter, type OrderPatch, type SessionUser } from './contract'
import type { PayrollApi } from '../lib/payroll'
import { buildSeed, seedInventory } from './seed'
import { demoInventory, type InventoryTables } from './demo-inventory'
import { demoAttendance, seedAttendance, type AttendanceTables } from './demo-attendance'
import { demoFinance, seedFinance, type FinanceTables } from './demo-finance'
import { demoPayroll, seedPayroll, type PayrollTables } from './demo-payroll'
import { demoStaffMgmt, upgradeStaffMgmt, type StaffMgmtTables } from './demo-staffmgmt'
import { demoCompetency, upgradeCompetency, type CompetencyTables } from './demo-competency'
import { demoKpi, upgradeKpi, type KpiTables } from './demo-kpi'
import { demoReview, upgradeReview, type ReviewTables } from './demo-review'
import { demoCareer, upgradeCareer, type CareerTables } from './demo-career'
import { demoComp, upgradeComp, type CompTables } from './demo-comp'
import { demoIntegrity, lookupActive, upgradeIntegrity, type IntegrityTables } from './demo-integrity'

export type DemoUser = Profile & { password: string }
type DemoFile = OrderFile & { data_url: string }

export interface DemoDb extends InventoryTables, AttendanceTables, FinanceTables, PayrollTables, IntegrityTables, StaffMgmtTables, CompetencyTables, KpiTables, ReviewTables, CareerTables, CompTables {
  /** user id -> JPEG data URL (added later; may be missing in older demo data) */
  profile_photos?: Record<string, string>
  version: 1
  users: DemoUser[]
  role_permissions: RolePermission[]
  user_permissions: UserPermission[]
  audit: AuditEntry[]
  customers: Customer[]
  orders: Order[]
  items: OrderItem[]
  pricing: OrderPricing[]
  assignments: Assignment[]
  events: OrderEvent[]
  files: DemoFile[]
  installation: InstallationDetails[]
  counters: Record<string, number>
  // Digital Job Board (added later; older demo data is upgraded in load())
  production_steps: ProductionStep[]
  order_steps: { order_id: string; step: string; sort: number; done_at: string | null; done_by: string | null; started_at?: string | null; started_by?: string | null }[]
  display_settings: DisplaySettings[]
  display_devices: (DisplayDevice & { token_hash: string | null; pairing_code_hash: string | null })[]
  display_version: number
  schedule_settings: ScheduleSettings // added later; older demo data is upgraded in load()
}

export const DEFAULT_PRODUCTION_STEPS: ProductionStep[] = [
  { key: 'printing', label: 'Printing', sort: 10, active: true },
  { key: 'cutting', label: 'Cutting', sort: 20, active: true },
  { key: 'finishing', label: 'Finishing', sort: 30, active: true },
  { key: 'fabrication', label: 'Fabrication', sort: 40, active: true },
  { key: 'quality_control', label: 'Quality Control', sort: 50, active: true },
]

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings[] = [
  { display: 'office', enabled: true, sections: ['new', 'pending_design', 'designing', 'awaiting_approval', 'ready_for_production', 'ready_for_collection'], rotation_seconds: 15, show_completed: true, install_days: 7, show_customer_name: true },
  { display: 'workshop', enabled: true, sections: ['ready_for_production', 'steps', 'production_completed', 'installation'], rotation_seconds: 15, show_completed: true, install_days: 7, show_customer_name: false },
]

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
const randomHex = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')

const DB_KEY = 'wanhub-demo-db-v1'
const SESSION_KEY = 'wanhub-demo-session'

// localStorage can be missing or blocked (private mode, sandboxed preview): fall back to memory.
const memory = new Map<string, string>()
const store = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return memory.get(k) ?? null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch (e) { if (e instanceof DOMException && e.name === 'QuotaExceededError') throw e; memory.set(k, v) } },
  del: (k: string) => { try { localStorage.removeItem(k) } catch { memory.delete(k) } },
}

const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

export function nextOrderNo(db: Pick<DemoDb, 'counters'>, at = new Date()): string {
  // A9 (open): WAN-YYMM-####, resetting monthly, in Malaysia time.
  const kl = new Date(at.getTime() + 8 * 3600_000)
  const yymm = `${String(kl.getUTCFullYear()).slice(2)}${String(kl.getUTCMonth() + 1).padStart(2, '0')}`
  const n = (db.counters[yymm] ?? 0) + 1
  db.counters[yymm] = n
  return `WAN-${yymm}-${String(n).padStart(4, '0')}`
}

// oxlint-disable-next-line typescript/no-unsafe-declaration-merging -- module methods are merged in at the end of the file
export class DemoApi implements DataApi {
  readonly mode = 'demo' as const
  private listeners = new Set<() => void>()

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key === DB_KEY) this.emit()
      })
    }
  }

  // ---------- storage ----------
  /** @internal (used by module files) */ load(): DemoDb {
    const raw = store.get(DB_KEY)
    if (raw) {
      try {
        const db = JSON.parse(raw) as DemoDb
        if (db.version === 1) {
          if (!db.production_steps) {
            db.production_steps = clone(DEFAULT_PRODUCTION_STEPS)
            db.order_steps = []
            db.display_settings = clone(DEFAULT_DISPLAY_SETTINGS)
            db.display_devices = []
            db.display_version = 1
          }
          if (!db.schedule_settings) db.schedule_settings = clone(DEFAULT_SCHEDULE_SETTINGS)
          if (!db.materials) Object.assign(db, seedInventory(db))
          if (!db.punches) Object.assign(db, seedAttendance(db))
          if (!db.expenses) Object.assign(db, seedFinance(db))
          if (!db.payslips) Object.assign(db, seedPayroll())
          upgradeStaffMgmt(db)
          if (!db.skill_defs) {
            upgradeCompetency(db)
            this.save(db, false)
          }
          upgradeReview(db)
          upgradeComp(db)
          if (!db.career_levels) {
            upgradeCareer(db)
            this.save(db, false)
          }
          if (!db.kpi_defs) {
            upgradeKpi(db)
            this.save(db, false)
          }
          if (!db.lookups?.length) {
            upgradeIntegrity(db)
            this.save(db, false)
          }
          return db
        }
      } catch {
        /* fall through to reseed */
      }
    }
    const db = buildSeed()
    upgradeStaffMgmt(db)
    upgradeCompetency(db)
    upgradeKpi(db)
    upgradeIntegrity(db)
    this.save(db, false)
    return db
  }

  /** @internal (used by module files) */ save(db: DemoDb, notify = true) {
    db.display_version = (db.display_version ?? 0) + 1
    try {
      store.set(DB_KEY, JSON.stringify(db))
    } catch {
      throw new ApiError('Demo storage is full (browser limit). Use smaller files or reset the demo data.')
    }
    if (notify) this.emit()
  }

  private emit() {
    this.listeners.forEach((l) => l())
  }

  /** Demo only: wipe and reseed the mock data. */
  resetDemo() {
    store.del(DB_KEY)
    store.del(SESSION_KEY)
    this.load()
    this.emit()
  }

  subscribe(cb: () => void) {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  // ---------- auth & permissions ----------
  private permsFor(db: DemoDb, u: DemoUser): PermissionMap {
    const roleDefaults: Partial<Record<Module, Level>> = {}
    for (const rp of db.role_permissions) if (rp.role === u.role) roleDefaults[rp.module] = rp.level
    const overrides: Partial<Record<Module, Level>> = {}
    for (const up of db.user_permissions) if (up.user_id === u.id) overrides[up.module] = up.level
    return effectivePermissions(u.role, u.active, roleDefaults, overrides)
  }

  /** Every call starts here, like a server checking the session token. */
  /** @internal (used by module files) */ ctx() {
    const db = this.load()
    const id = store.get(SESSION_KEY)
    const me = db.users.find((u) => u.id === id)
    if (!me || !me.active) throw new ApiError('Not signed in')
    return { db, me, perms: this.permsFor(db, me) }
  }

  /** @internal (used by module files) */ toProfile(u: DemoUser): Profile {
    const { password: _pw, ...p } = u
    void _pw
    return p
  }

  async getSession(): Promise<SessionUser | null> {
    const db = this.load()
    const me = db.users.find((u) => u.id === store.get(SESSION_KEY))
    if (!me || !me.active) return null
    return { profile: this.toProfile(me), permissions: this.permsFor(db, me) }
  }

  async signIn(email: string, password: string): Promise<SessionUser> {
    const db = this.load()
    const u = db.users.find((x) => x.email.toLowerCase() === toLoginEmail(email))
    if (!u || u.password !== password) throw new ApiError('Wrong ID / email or password')
    if (!u.active) throw new ApiError('This account has been deactivated. Please contact the Owner.')
    store.set(SESSION_KEY, u.id)
    return { profile: this.toProfile(u), permissions: this.permsFor(db, u) }
  }

  async signOut() {
    store.del(SESSION_KEY)
  }

  async changePassword(newPassword: string) {
    const { db, me } = this.ctx()
    if (newPassword.length < 8) throw new ApiError('Password must be at least 8 characters')
    me.password = newPassword
    this.save(db)
  }

  /** @internal (used by module files) */ audit(db: DemoDb, actor: DemoUser, action: string, table: string, recordId: string, before: unknown, after: unknown) {
    db.audit.unshift({
      id: uid(),
      actor_id: actor.id,
      actor_name: actor.full_name,
      action,
      table_name: table,
      record_id: recordId,
      before: before ?? null,
      after: after ?? null,
      created_at: now(),
    })
    if (db.audit.length > 500) db.audit.length = 500
  }

  /** @internal (used by module files) */ requireOwner(me: DemoUser) {
    if (me.role !== 'owner') throw new ApiError('Only the Owner can do this')
  }

  async listProfiles() {
    const { db, me } = this.ctx()
    if (me.role === 'owner') return db.users.map((u) => this.toProfile(u))
    return [this.toProfile(me)] // Staff Management: own record only
  }

  async listStaffNames(): Promise<StaffName[]> {
    const { db } = this.ctx()
    return db.users.map((u) => ({ id: u.id, full_name: u.full_name, role: u.role, active: u.active }))
  }

  async createUser(input: NewUserInput) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    const bad = checkLoginId(input.email)
    if (bad) throw new ApiError(bad)
    const email = toLoginEmail(input.email)
    if (db.users.some((u) => u.email.toLowerCase() === email)) throw new ApiError('This ID or email is already used')
    if (input.password.length < 8) throw new ApiError('Password must be at least 8 characters')
    const u: DemoUser = { ...input, email, id: uid(), active: true, created_at: now() }
    db.users.push(u)
    this.audit(db, me, 'INSERT', 'profiles', u.id, null, this.toProfile(u))
    this.save(db)
  }

  async listProfilePhotos() {
    const { db, me } = this.ctx()
    const all = db.profile_photos ?? {}
    return me.role === 'owner' ? { ...all } : all[me.id] ? { [me.id]: all[me.id] } : {}
  }

  async setProfilePhoto(userId: string, dataUrl: string | null) {
    const { db, me } = this.ctx()
    if (userId !== me.id && me.role !== 'owner') throw new ApiError('You can only change your own photo')
    if (dataUrl && (!dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.length > 300_000)) throw new ApiError('Photo is not valid or too large')
    db.profile_photos = { ...(db.profile_photos ?? {}) }
    if (dataUrl) db.profile_photos[userId] = dataUrl
    else delete db.profile_photos[userId]
    this.audit(db, me, dataUrl ? 'UPDATE' : 'DELETE', 'profile_photos', userId, null, null)
    this.save(db)
  }

  async setUserPassword(userId: string, password: string) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    if (password.length < 8) throw new ApiError('Password must be at least 8 characters')
    const u = db.users.find((x) => x.id === userId)
    if (!u) throw new ApiError('User not found')
    u.password = password
    this.audit(db, me, 'UPDATE', 'profiles', u.id, null, { password: 'reset by Owner' })
    this.save(db)
  }

  async updateProfile(id: string, patch: Partial<Omit<Profile, 'id' | 'email'>>) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    const u = db.users.find((x) => x.id === id)
    if (!u) throw new ApiError('User not found')
    if (u.id === me.id && (patch.active === false || (patch.role && patch.role !== 'owner')))
      throw new ApiError('You cannot deactivate or demote your own Owner account')
    const before = this.toProfile(u)
    Object.assign(u, patch)
    this.audit(db, me, 'UPDATE', 'profiles', u.id, before, this.toProfile(u))
    this.save(db)
  }

  async listRolePermissions() {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    return clone(db.role_permissions)
  }

  async setRolePermission(role: Role, module: Module, level: Level) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    if (role === 'owner') throw new ApiError('Owner always has full access')
    const rp = db.role_permissions.find((r) => r.role === role && r.module === module)
    const before = rp ? clone(rp) : null
    if (rp) rp.level = level
    else db.role_permissions.push({ role, module, level })
    this.audit(db, me, before ? 'UPDATE' : 'INSERT', 'role_permissions', `${role}/${module}`, before, { role, module, level })
    this.save(db)
  }

  async listUserPermissions() {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    return clone(db.user_permissions)
  }

  async setUserPermission(userId: string, module: Module, level: Level | null) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    const i = db.user_permissions.findIndex((p) => p.user_id === userId && p.module === module)
    const before = i >= 0 ? clone(db.user_permissions[i]) : null
    if (i >= 0) db.user_permissions.splice(i, 1)
    if (level) db.user_permissions.push({ user_id: userId, module, level })
    this.audit(db, me, level ? (before ? 'UPDATE' : 'INSERT') : 'DELETE', 'user_permissions', `${userId}/${module}`, before, level ? { user_id: userId, module, level } : null)
    this.save(db)
  }

  async listAudit(limit = 200) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    return db.audit.slice(0, limit)
  }

  // ---------- customers ----------
  async listCustomers(q?: string) {
    const { db, perms } = this.ctx()
    if (!can(perms, 'orders', 'use')) throw new ApiError('No access to customers')
    const s = q?.trim().toLowerCase()
    return db.customers
      .filter((c) => !s || c.name.toLowerCase().includes(s) || c.phone.replace(/\D/g, '').includes(s.replace(/\D/g, '') || '\u0000') || c.company.toLowerCase().includes(s))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  async saveCustomer(c: Partial<Customer> & { name: string }) {
    const { db, me, perms } = this.ctx()
    if (!can(perms, 'orders', 'use')) throw new ApiError('No access to customers')
    if (!c.name.trim()) throw new ApiError('Customer name is required')
    if (c.id) {
      const ex = db.customers.find((x) => x.id === c.id)
      if (!ex) throw new ApiError('Customer not found')
      const before = clone(ex)
      Object.assign(ex, { name: c.name, phone: c.phone ?? ex.phone, company: c.company ?? ex.company, notes: c.notes ?? ex.notes })
      this.audit(db, me, 'UPDATE', 'customers', ex.id, before, ex)
      this.save(db)
      return clone(ex)
    }
    const nc: Customer = { id: uid(), name: c.name.trim(), phone: c.phone ?? '', company: c.company ?? '', notes: c.notes ?? '', created_at: now() }
    db.customers.push(nc)
    this.audit(db, me, 'INSERT', 'customers', nc.id, null, nc)
    this.save(db)
    return clone(nc)
  }

  // ---------- orders: visibility ----------
  /** @internal (used by module files) */ canSee(db: DemoDb, me: DemoUser, perms: PermissionMap, o: Order) {
    if (can(perms, 'orders', 'manage')) return true
    const assigned = db.assignments.some((a) => a.order_id === o.id && a.user_id === me.id)
    if (can(perms, 'orders', 'use')) return o.needs_design || o.created_by === me.id || assigned
    if (can(perms, 'orders', 'limited')) return assigned
    return false
  }

  /** @internal (used by module files) */ getVisible(db: DemoDb, me: DemoUser, perms: PermissionMap, id: string) {
    const o = db.orders.find((x) => x.id === id)
    if (!o || !this.canSee(db, me, perms, o)) throw new ApiError('Order not found or no access')
    return o
  }

  private canEditOrder(perms: PermissionMap, me: DemoUser, o: Order) {
    return can(perms, 'orders', 'manage') || (can(perms, 'orders', 'use') && o.created_by === me.id && o.status === 'new')
  }

  /** @internal (used by module files) */ event(db: DemoDb, me: DemoUser, orderId: string, e: Partial<OrderEvent> & { kind: OrderEvent['kind'] }) {
    db.events.push({
      id: uid(),
      order_id: orderId,
      actor_id: me.id,
      actor_name: me.full_name,
      from_status: null,
      to_status: null,
      delay_reason: null,
      note: '',
      created_at: now(),
      ...e,
    })
  }

  /** @internal (used by module files) */ touch(o: Order) {
    o.updated_at = now()
  }

  async listOrders(filter: OrderFilter = {}): Promise<OrderSummary[]> {
    const { db, me, perms } = this.ctx()
    const canCustomers = can(perms, 'orders', 'use')
    const s = filter.q?.trim().toLowerCase()
    const digits = s?.replace(/\D/g, '')
    return db.orders
      .filter((o) => this.canSee(db, me, perms, o))
      .filter((o) => !filter.statuses || filter.statuses.includes(o.status))
      .filter((o) => !filter.mine || db.assignments.some((a) => a.order_id === o.id && a.user_id === me.id))
      .filter((o) => {
        if (!s) return true
        if (o.order_no.toLowerCase().includes(s) || o.customer_name.toLowerCase().includes(s) || o.title.toLowerCase().includes(s)) return true
        if (canCustomers && digits && digits.length >= 3) {
          const c = db.customers.find((x) => x.id === o.customer_id)
          return !!c && c.phone.replace(/\D/g, '').includes(digits)
        }
        return false
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((o) => ({ ...clone(o), assignees: db.assignments.filter((a) => a.order_id === o.id) }))
  }

  async getOrder(id: string): Promise<OrderDetail> {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, id)
    const fullFiles = can(perms, 'design', 'manage') || can(perms, 'orders', 'manage')
    const files = db.files
      .filter((f) => f.order_id === id)
      .filter((f) => fullFiles || f.kind === 'photo' || (f.kind === 'artwork' && f.approved_at && can(perms, 'design', 'view')))
      .map(({ data_url: _d, ...f }) => {
        void _d
        return f
      })
    return {
      ...clone(o),
      assignees: db.assignments.filter((a) => a.order_id === id),
      customer: can(perms, 'orders', 'use') ? clone(db.customers.find((c) => c.id === o.customer_id) ?? null) : null,
      items: clone(db.items.filter((i) => i.order_id === id)),
      // Restricted fields are never returned to users without the pricing permission.
      pricing: can(perms, 'pricing', 'view') ? clone(db.pricing.find((p) => p.order_id === id) ?? null) : null,
      events: clone(db.events.filter((e) => e.order_id === id)).sort((a, b) => a.created_at.localeCompare(b.created_at)),
      files,
      installation: o.needs_installation ? clone(db.installation.find((x) => x.order_id === id) ?? null) : null,
      steps: db.order_steps
        .filter((x) => x.order_id === id)
        .map((x) => ({ step: x.step, label: db.production_steps.find((p) => p.key === x.step)?.label ?? x.step, sort: x.sort, done_at: x.done_at, done_by: x.done_by, started_at: x.started_at ?? null, started_by: x.started_by ?? null }))
        .sort((a, b) => a.sort - b.sort),
      deadline_changes: clone(db.deadline_changes.filter((c) => c.order_id === id)).sort((a, b) => a.changed_at.localeCompare(b.changed_at)),
      delays: clone(db.delays.filter((d) => d.order_id === id)).sort((a, b) => a.started_at.localeCompare(b.started_at)),
      // Owner/Admin see every issue; others see what they recorded, or what names them once it is confirmed.
      issues: clone(db.issues.filter((w) => w.order_id === id && (can(perms, 'orders', 'manage') || w.recorded_by === me.id || (w.responsible_user_id === me.id && w.status === 'confirmed')))),
      assignment_history: clone(db.assignment_history.filter((h) => h.order_id === id)).sort((a, b) => a.assigned_at.localeCompare(b.assigned_at)),
    }
  }

  async createOrder(input: NewOrderInput): Promise<string> {
    const { db, me, perms } = this.ctx()
    if (!can(perms, 'orders', 'use')) throw new ApiError('You cannot create orders')
    if (!input.title.trim()) throw new ApiError('Order title is required')
    if (input.complexity && !lookupActive(db, 'complexity', input.complexity)) throw new ApiError('Unknown complexity level')
    let customer = input.customer_id ? db.customers.find((c) => c.id === input.customer_id) : undefined
    if (!customer && input.new_customer) {
      if (!input.new_customer.name.trim()) throw new ApiError('Customer name is required')
      customer = { id: uid(), name: input.new_customer.name.trim(), phone: input.new_customer.phone, company: input.new_customer.company, notes: '', created_at: now() }
      db.customers.push(customer)
      this.audit(db, me, 'INSERT', 'customers', customer.id, null, customer)
    }
    if (!customer) throw new ApiError('Choose or add a customer')
    const o: Order = {
      id: uid(),
      order_no: nextOrderNo(db),
      customer_id: customer.id,
      customer_name: customer.name,
      title: input.title.trim(),
      status: 'new',
      held_from_status: null,
      needs_design: input.needs_design,
      needs_installation: input.needs_installation,
      deadline: input.deadline,
      original_deadline: input.deadline,
      complexity: input.complexity ?? null,
      priority: input.priority,
      notes: input.notes,
      created_by: me.id,
      created_at: now(),
      updated_at: now(),
    }
    db.orders.push(o)
    for (const it of input.items) db.items.push({ ...it, id: uid(), order_id: o.id })
    this.event(db, me, o.id, { kind: 'created', to_status: 'new', note: 'Order created' })
    this.audit(db, me, 'INSERT', 'orders', o.id, null, o)
    this.save(db)
    return o.id
  }

  async updateOrder(id: string, patch: OrderPatch) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, id)
    if (!this.canEditOrder(perms, me, o)) throw new ApiError('You cannot edit this order')
    if (patch.complexity && !lookupActive(db, 'complexity', patch.complexity)) throw new ApiError('Unknown complexity level')
    const before = clone(o)
    const { deadline: _ignored, ...safe } = patch as OrderPatch & { deadline?: unknown } // the deadline only changes through setDeadline()
    void _ignored
    Object.assign(o, safe)
    this.touch(o)
    this.event(db, me, id, { kind: 'update', note: `Updated: ${Object.keys(safe).join(', ')}` })
    this.audit(db, me, 'UPDATE', 'orders', id, before, o)
    this.save(db)
  }

  async saveItems(orderId: string, items: (Omit<OrderItem, 'id' | 'order_id'> & { id?: string })[]) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, orderId)
    if (!this.canEditOrder(perms, me, o)) throw new ApiError('You cannot edit this order')
    const before = db.items.filter((i) => i.order_id === orderId)
    db.items = db.items.filter((i) => i.order_id !== orderId)
    for (const it of items) db.items.push({ ...it, id: it.id ?? uid(), order_id: orderId })
    this.touch(o)
    this.event(db, me, orderId, { kind: 'update', note: 'Items updated' })
    this.audit(db, me, 'UPDATE', 'order_items', orderId, before, items)
    this.save(db)
  }

  async changeStatus(id: string, to: OrderStatus, note: string, opts: StatusReason = {}) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, id)
    if (!STATUSES.includes(to)) throw new ApiError('Unknown status')
    const assignments = db.assignments.filter((a) => a.order_id === id)
    const t = allowedTransitions(o, perms, me.id, assignments).find((x) => x.to === to)
    if (!t) throw new ApiError('This status change is not allowed for you')
    if (t.noteRequired && !note.trim()) throw new ApiError('A note is required for this change')
    const from = o.status
    // A design revision and a cancellation need a reason from the Owner's list.
    const list = from === 'awaiting_approval' && to === 'design' ? 'revision_reason' : to === 'cancelled' ? 'cancel_reason' : null
    let reason: string | null = null
    let responsible: string | null = null
    if (list) {
      reason = opts.reason?.trim() || null
      if (!reason) throw new ApiError('Choose a reason for this change')
      if (!lookupActive(db, list, reason)) throw new ApiError('Unknown reason')
      responsible = opts.responsible_user_id ?? null
      if (responsible && !db.users.some((u) => u.id === responsible)) throw new ApiError('Unknown staff member')
      const designers = db.assignments.filter((a) => a.order_id === id && a.job_type === 'design')
      if (list === 'revision_reason' && !responsible && db.lookups.find((x) => x.list === list && x.key === reason)?.attrs.counts_against_staff === true && designers.length === 1) responsible = designers[0].user_id
    }
    const before = clone(o)
    if (to === 'on_hold') o.held_from_status = from
    if (from === 'on_hold') o.held_from_status = null
    o.status = to
    if (to === 'approved') {
      for (const f of db.files) if (f.order_id === id && f.kind === 'artwork' && !f.approved_at) f.approved_at = now()
    }
    this.touch(o)
    this.event(db, me, id, { kind: 'status', from_status: from, to_status: to, note: note.trim(), ...(list ? { reason_list: list, reason_code: reason, responsible_user_id: responsible } : {}) })
    this.audit(db, me, 'UPDATE', 'orders', id, before, o)
    this.save(db)
  }

  async recordDelay(id: string, d: DelayInput) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, id)
    if (!isOpen(o.status)) throw new ApiError('Order is closed')
    if (!d.note.trim()) throw new ApiError('Please describe the delay')
    if (!lookupActive(db, 'delay_cause', d.reason)) throw new ApiError('Choose the cause of the delay')
    const started = d.started_at ?? now()
    if (new Date(started).getTime() > Date.now() + 300_000) throw new ApiError('The delay cannot start in the future')
    if (d.ended_at && (d.ended_at < started || new Date(d.ended_at).getTime() > Date.now() + 300_000)) throw new ApiError('Check the end time of the delay')
    if (d.responsible_user_id && !db.users.some((u) => u.id === d.responsible_user_id)) throw new ApiError('Unknown staff member')
    const mgr = can(perms, 'orders', 'manage')
    const stage = d.stage ?? ({ design: 'design', awaiting_approval: 'customer_approval', approved: 'production', production: 'production', installation: 'installation', ready_for_collection: 'collection' } as Record<string, NonNullable<DelayInput['stage']>>)[o.status] ?? 'other'
    const row = {
      id: crypto.randomUUID(), order_id: id, stage, cause: d.reason, responsible_user_id: d.responsible_user_id ?? null, started_at: started, ended_at: d.ended_at ?? null,
      note: d.note.trim(), logged_by: me.id, logged_at: now(), status: mgr ? ('confirmed' as const) : ('pending' as const), decided_by: mgr ? me.id : null, decided_at: mgr ? now() : null, decision_note: '',
    }
    db.delays.push(row)
    this.event(db, me, id, { kind: 'delay', delay_reason: d.reason, note: d.note.trim() })
    this.audit(db, me, 'INSERT', 'order_delays', row.id, null, row)
    this.touch(o)
    this.save(db)
    return row.id
  }

  async addNote(id: string, note: string) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, id)
    if (!note.trim()) throw new ApiError('Note is empty')
    this.event(db, me, id, { kind: 'note', note: note.trim() })
    this.touch(o)
    this.save(db)
  }

  async setAssignees(id: string, jobType: JobType, userIds: string[]) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, id)
    const allowed =
      can(perms, 'orders', 'manage') ||
      (jobType === 'design' && can(perms, 'design', 'manage')) ||
      (jobType !== 'design' && can(perms, jobType, 'manage'))
    if (!allowed) throw new ApiError('You cannot assign this job')
    if (!isOpen(o.status)) throw new ApiError('Order is closed: assignments can no longer change')
    for (const u of userIds) if (!db.users.some((x) => x.id === u && x.active)) throw new ApiError('Unknown or inactive staff')
    const current = db.assignments.filter((a) => a.order_id === id && a.job_type === jobType).map((a) => a.user_id)
    const added = userIds.filter((u) => !current.includes(u))
    const removed = current.filter((u) => !userIds.includes(u))
    if (added.includes(me.id) && !can(perms, 'orders', 'manage')) throw new ApiError('Only the Owner or an Admin can assign you to a job')
    if (!added.length && !removed.length) return
    // Removing someone ends their history row; it is never deleted.
    for (const h of db.assignment_history) if (h.order_id === id && h.job_type === jobType && removed.includes(h.user_id) && !h.removed_at) Object.assign(h, { removed_at: now(), removed_by: me.id })
    for (const u of added) db.assignment_history.push({ id: crypto.randomUUID(), order_id: id, user_id: u, job_type: jobType, assigned_at: now(), assigned_by: me.id, removed_at: null, removed_by: null })
    db.assignments = db.assignments.filter((a) => !(a.order_id === id && a.job_type === jobType && removed.includes(a.user_id)))
    for (const u of added) db.assignments.push({ order_id: id, user_id: u, job_type: jobType })
    const nm = (ids: string[]) => ids.map((u) => db.users.find((x) => x.id === u)?.full_name).join(', ')
    const msg = [added.length ? `added ${nm(added)}` : '', removed.length ? `removed ${nm(removed)}` : ''].filter(Boolean).join('; ')
    this.event(db, me, id, { kind: 'assignment', note: `${jobType}: ${msg}` })
    this.audit(db, me, 'UPDATE', 'order_assignments', `${o.id}/${jobType}`, current, userIds)
    this.touch(o)
    this.save(db)
  }

  async savePricing(id: string, lines: PriceLine[], discount: number) {
    const { db, me, perms } = this.ctx()
    this.getVisible(db, me, perms, id)
    if (!can(perms, 'pricing', 'manage')) throw new ApiError('You cannot set prices')
    const existing = db.pricing.find((p) => p.order_id === id)
    const prevDiscount = existing?.discount ?? 0
    if (discount !== prevDiscount && !can(perms, 'discount', 'use')) throw new ApiError('Only the Owner (or an Admin with a configured allowance) can change discounts')
    if (lines.some((l) => l.unit_price < 0) || discount < 0) throw new ApiError('Amounts cannot be negative')
    const items = db.items.filter((i) => i.order_id === id)
    const clean = lines
      .filter((l) => items.some((i) => i.id === l.item_id))
      .map((l) => {
        const qty = items.find((i) => i.id === l.item_id)!.quantity
        return { item_id: l.item_id, unit_price: l.unit_price, amount: Math.round(l.unit_price * qty * 100) / 100 }
      })
    const subtotal = clean.reduce((s, l) => s + l.amount, 0)
    const total = Math.round((subtotal - discount) * 100) / 100
    if (total < 0) throw new ApiError('Discount is larger than the subtotal')
    const snapshot = { source: 'manual', at: now(), by: me.full_name, items: clone(items), lines: clean, discount }
    const before = existing ? clone(existing) : null
    const next: OrderPricing = {
      order_id: id,
      lines: clean,
      discount,
      total,
      payment_status: existing?.payment_status ?? 'unpaid',
      amount_paid: existing?.amount_paid ?? 0,
      price_snapshot: snapshot,
      priced_by: me.id,
      priced_at: now(),
    }
    db.pricing = db.pricing.filter((p) => p.order_id !== id)
    db.pricing.push(next)
    this.event(db, me, id, { kind: 'pricing', note: 'Selling price updated' })
    this.audit(db, me, before ? 'UPDATE' : 'INSERT', 'order_pricing', id, before, next)
    this.save(db)
  }

  async savePayment(id: string, status: PaymentStatus, amountPaid: number) {
    const { db, me, perms } = this.ctx()
    this.getVisible(db, me, perms, id)
    if (!can(perms, 'pricing', 'manage')) throw new ApiError('You cannot update payments')
    const p = db.pricing.find((x) => x.order_id === id)
    if (!p) throw new ApiError('Enter the selling price first')
    if (amountPaid < 0) throw new ApiError('Amount cannot be negative')
    const before = clone(p)
    p.payment_status = status
    p.amount_paid = amountPaid
    this.event(db, me, id, { kind: 'pricing', note: 'Payment status updated' })
    this.audit(db, me, 'UPDATE', 'order_pricing', id, before, p)
    this.save(db)
  }

  async saveInstallation(d: InstallationDetails) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, d.order_id)
    if (!can(perms, 'orders', 'manage') && !can(perms, 'installation', 'manage')) throw new ApiError('You cannot edit installation details')
    if (!o.needs_installation) throw new ApiError('This order has no installation')
    const before = db.installation.find((x) => x.order_id === d.order_id) ?? null
    db.installation = db.installation.filter((x) => x.order_id !== d.order_id)
    db.installation.push(clone(d))
    this.event(db, me, d.order_id, { kind: 'update', note: 'Installation details updated' })
    this.audit(db, me, before ? 'UPDATE' : 'INSERT', 'installation_details', d.order_id, before, d)
    this.save(db)
  }


  // ---------- Production steps ----------
  async listProductionSteps() {
    const { db } = this.ctx()
    return clone(db.production_steps).sort((a, b) => a.sort - b.sort)
  }

  async saveProductionStep(step: ProductionStep) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    if (!/^[a-z][a-z0-9_]*$/.test(step.key)) throw new ApiError('Key must be lowercase letters, digits or _')
    if (!step.label.trim()) throw new ApiError('Label is required')
    const ex = db.production_steps.find((p) => p.key === step.key)
    const before = ex ? clone(ex) : null
    if (ex) Object.assign(ex, step)
    else db.production_steps.push(clone(step))
    this.audit(db, me, before ? 'UPDATE' : 'INSERT', 'production_steps', step.key, before, step)
    this.save(db)
  }

  async setOrderSteps(orderId: string, stepKeys: string[]) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, orderId)
    if (!can(perms, 'orders', 'manage') && !can(perms, 'production', 'manage')) throw new ApiError('You cannot choose production steps')
    if (stepKeys.some((k) => !db.production_steps.some((p) => p.key === k))) throw new ApiError('Unknown production step')
    const before = db.order_steps.filter((x) => x.order_id === orderId)
    db.order_steps = db.order_steps.filter((x) => x.order_id !== orderId || stepKeys.includes(x.step))
    for (const k of stepKeys)
      if (!db.order_steps.some((x) => x.order_id === orderId && x.step === k))
        db.order_steps.push({ order_id: orderId, step: k, sort: db.production_steps.find((p) => p.key === k)!.sort, done_at: null, done_by: null })
    const labels = db.production_steps.filter((p) => stepKeys.includes(p.key)).sort((a, b) => a.sort - b.sort).map((p) => p.label).join(', ') || 'none'
    this.event(db, me, orderId, { kind: 'update', note: `Production steps: ${labels}` })
    this.audit(db, me, 'UPDATE', 'order_production_steps', orderId, before, stepKeys)
    this.touch(o)
    this.save(db)
  }

  async setStepDone(orderId: string, stepKey: string, done: boolean) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, orderId)
    const assigned = db.assignments.some((a) => a.order_id === orderId && a.user_id === me.id && a.job_type === 'production')
    if (!can(perms, 'production', 'manage') && !(can(perms, 'production', 'use') && assigned)) throw new ApiError('Only staff assigned to production can update steps')
    if (o.status !== 'production') throw new ApiError('Start production first')
    const st = db.order_steps.find((x) => x.order_id === orderId && x.step === stepKey)
    if (!st) throw new ApiError('This step is not part of the job')
    if (done && st.done_at) throw new ApiError('This step is already done')
    if (!done && !st.done_at) throw new ApiError('This step is not done yet')
    const before = clone(st)
    st.done_at = done ? now() : null
    st.done_by = done ? me.id : null
    db.step_events.push({ id: crypto.randomUUID(), order_id: orderId, step: stepKey, action: done ? 'done' : 'undone', actor_id: me.id, at: now() })
    const label = db.production_steps.find((p) => p.key === stepKey)?.label ?? stepKey
    this.event(db, me, orderId, { kind: 'step', note: `${label} ${done ? 'done' : 'marked not done'}` })
    this.audit(db, me, 'UPDATE', 'order_production_steps', `${orderId}/${stepKey}`, before, st)
    this.touch(o)
    this.save(db)
  }

  async startDesign(orderId: string) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, orderId)
    if (!can(perms, 'design', 'manage')) throw new ApiError('You cannot start design')
    if (o.status !== 'design') throw new ApiError('Order is not in Design')
    this.event(db, me, orderId, { kind: 'design_started', note: 'Design started' })
    this.touch(o)
    this.save(db)
  }

  // ---------- Schedule calendar ----------
  async getScheduleSettings() {
    const { db } = this.ctx()
    return clone(db.schedule_settings)
  }

  async saveScheduleSettings(s: ScheduleSettings) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    const err = validateScheduleSettings(s)
    if (err) throw new ApiError(err)
    const before = clone(db.schedule_settings)
    db.schedule_settings = { ...clone(s), closed_dates: [...new Set(s.closed_dates)].sort() }
    this.audit(db, me, 'UPDATE', 'schedule_settings', '1', before, db.schedule_settings)
    this.save(db)
  }

  async getScheduleLoad(from: string, to: string, excludeOrderId?: string | null) {
    const { db } = this.ctx()
    const days: string[] = []
    for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d = new Date(d.getTime() + 86_400_000)) days.push(d.toISOString().slice(0, 10))
    if (days.length > 63) throw new ApiError('Date range must be 0 to 62 days')
    return countLoad(days, db.orders, db.order_steps, db.installation, excludeOrderId)
  }

  // ---------- Display management (Owner) ----------
  async listDisplaySettings() {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    return clone(db.display_settings)
  }

  async saveDisplaySettings(s: DisplaySettings) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    if (s.rotation_seconds < 5 || s.rotation_seconds > 120) throw new ApiError('Rotation must be 5 to 120 seconds')
    if (s.install_days < 1 || s.install_days > 60) throw new ApiError('Installation days must be 1 to 60')
    const i = db.display_settings.findIndex((x) => x.display === s.display)
    const before = clone(db.display_settings[i])
    db.display_settings[i] = clone(s)
    this.audit(db, me, 'UPDATE', 'display_settings', s.display, before, s)
    this.save(db)
  }

  async listDisplayDevices(): Promise<DisplayDevice[]> {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    return db.display_devices.map(({ token_hash: _t, pairing_code_hash: _p, ...d }) => {
      void _t
      void _p
      return clone(d)
    })
  }

  async createDisplayPairing(display: DisplayName, name: string) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    if (!name.trim()) throw new ApiError('Give the device a name')
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
    const d = {
      id: uid(),
      display,
      name: name.trim(),
      created_at: now(),
      paired_at: null,
      last_seen_at: null,
      revoked_at: null,
      pairing_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      token_hash: null,
      pairing_code_hash: await sha256(code),
    }
    db.display_devices.push(d)
    this.audit(db, me, 'INSERT', 'display_devices', d.id, null, { display, name: d.name })
    this.save(db)
    return code
  }

  async revokeDisplayDevice(id: string) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    const d = db.display_devices.find((x) => x.id === id)
    if (!d) throw new ApiError('Device not found')
    d.revoked_at = now()
    d.pairing_code_hash = null
    this.audit(db, me, 'UPDATE', 'display_devices', id, null, { revoked_at: d.revoked_at })
    this.save(db)
  }

  async getDisplayFeedPreview(display: DisplayName) {
    const { db, me } = this.ctx()
    if (me.role !== 'owner') throw new ApiError('Only the Owner can preview displays')
    return buildDisplayFeed(db, display)
  }

  // ---------- Called by a TV (no staff session) ----------
  async pairDisplay(code: string) {
    const db = this.load()
    const h = await sha256(code.trim())
    const d = db.display_devices.find((x) => x.pairing_code_hash === h && !x.revoked_at && !x.token_hash && x.pairing_expires_at && x.pairing_expires_at > now())
    if (!d) throw new ApiError('Invalid or expired code')
    const token = randomHex(32)
    d.token_hash = await sha256(token)
    d.pairing_code_hash = null
    d.pairing_expires_at = null
    d.paired_at = now()
    d.last_seen_at = now()
    this.save(db)
    return { token, display: d.display, name: d.name }
  }

  private async deviceFor(db: DemoDb, token: string) {
    if (!token || token.length < 32) throw new ApiError('DISPLAY_NOT_AUTHORISED')
    const h = await sha256(token)
    const d = db.display_devices.find((x) => x.token_hash === h)
    if (!d) throw new ApiError('DISPLAY_NOT_AUTHORISED')
    if (d.revoked_at) throw new ApiError('DISPLAY_REVOKED')
    if (!db.display_settings.find((s) => s.display === d.display)?.enabled) throw new ApiError('DISPLAY_DISABLED')
    return d
  }

  async getDisplayFeed(token: string) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError('Network unavailable')
    const db = this.load()
    const d = await this.deviceFor(db, token)
    if (!d.last_seen_at || Date.now() - new Date(d.last_seen_at).getTime() > 60_000) {
      d.last_seen_at = now()
      try {
        store.set(DB_KEY, JSON.stringify(db)) // no version bump, like the database
      } catch {
        /* ignore */
      }
    }
    return buildDisplayFeed(db, d.display)
  }

  async displayFeedVersion(token: string) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError('Network unavailable')
    const db = this.load()
    await this.deviceFor(db, token)
    return db.display_version
  }

  subscribeDisplay(cb: () => void) {
    return this.subscribe(cb)
  }

  async uploadFile(orderId: string, kind: FileKind, file: File) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, orderId)
    if (kind !== 'photo' && !can(perms, 'design', 'manage')) throw new ApiError('You cannot upload artwork or approval files')
    if (file.size > 1_500_000) throw new ApiError('Demo mode only stores files up to 1.5 MB (the real system allows larger files)')
    const data_url = await new Promise<string>((res, rej) => {
      const r = new FileReader()
      r.onload = () => res(r.result as string)
      r.onerror = () => rej(new ApiError('Could not read file'))
      r.readAsDataURL(file)
    })
    const f: DemoFile = {
      id: uid(),
      order_id: orderId,
      kind,
      name: file.name,
      storage_path: `demo/${uid()}`,
      approved_at: kind === 'artwork' && ['approved', 'production', 'installation', 'ready_for_collection', 'completed'].includes(o.status) ? now() : null,
      uploaded_by: me.id,
      created_at: now(),
      data_url,
    }
    db.files.push(f)
    this.event(db, me, orderId, { kind: 'file', note: `Uploaded ${kind}: ${file.name}` })
    this.touch(o)
    this.save(db)
  }

  async fileUrl(storagePath: string) {
    const { db, me, perms } = this.ctx()
    const f = db.files.find((x) => x.storage_path === storagePath)
    if (!f) throw new ApiError('File not found')
    const detail = await this.getOrder(f.order_id)
    if (!detail.files.some((x) => x.id === f.id)) throw new ApiError('No access to this file')
    void me
    void perms
    return f.data_url
  }
}

// Phase 2 to 4 module methods live in their own files and are merged in here.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging, typescript/no-empty-object-type -- module methods are merged in below
export interface DemoApi extends InventoryApi, AttendanceApi, FinanceApi, HrApi, PayrollApi, IntegrityApi, StaffMgmtApi, CompetencyApi, KpiApi, ReviewApi, CareerApi, CompensationApi {}
Object.assign(DemoApi.prototype, demoInventory, demoAttendance, demoFinance, demoPayroll, demoIntegrity, demoStaffMgmt, demoCompetency, demoKpi, demoReview, demoCareer, demoComp)

/** Exported for tests. */
export { buildDisplayFeed }
export const __demo = { DB_KEY, SESSION_KEY, ROLES, MODULES, DEFAULT_ROLE_PERMISSIONS }

/** Mirror of build_display_feed() in SQL: only the listed safe fields leave the backend. */
function buildDisplayFeed(db: DemoDb, display: DisplayName): DisplayFeed {
  const s = db.display_settings.find((x) => x.display === display)!
  const kl = new Date(Date.now() + 8 * 3600_000)
  kl.setUTCHours(0, 0, 0, 0)
  const todayStart = new Date(kl.getTime() - 8 * 3600_000).toISOString()
  const name = (id: string) => db.users.find((u) => u.id === id)?.full_name ?? 'Unknown'
  const orders = db.orders
    .filter((o) => o.status !== 'cancelled' && (o.status !== 'completed' || o.updated_at >= todayStart))
    .filter((o) => display === 'office' || ['approved', 'production', 'installation', 'ready_for_collection', 'completed'].includes(o.status) || (o.needs_installation && o.status !== 'completed'))
    .sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') || a.order_no.localeCompare(b.order_no))
    .map((o) => {
      const inst = db.installation.find((x) => x.order_id === o.id)
      return {
        id: o.id,
        order_no: o.order_no,
        customer_name: s.show_customer_name ? o.customer_name : null,
        title: o.title,
        status: o.status,
        needs_design: o.needs_design,
        needs_installation: o.needs_installation,
        deadline: o.deadline,
        priority: o.priority,
        items: db.items
          .filter((i) => i.order_id === o.id)
          .map((i) => ({
            product_category: i.product_category,
            product: i.product,
            quantity: i.quantity,
            unit: i.unit,
            width: i.width ?? null,
            height: i.height ?? null,
            size_unit: i.size_unit ?? null,
            material: i.material ?? '',
            specs: display === 'workshop' ? i.specs : '',
          })),
        assignees: db.assignments.filter((a) => a.order_id === o.id).map((a) => ({ job_type: a.job_type, name: name(a.user_id) })),
        events: db.events
          .filter((e) => e.order_id === o.id && ['created', 'status', 'design_started'].includes(e.kind))
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .map((e) => ({ kind: e.kind as 'created' | 'status' | 'design_started', from: e.from_status, to: e.to_status, at: e.created_at })),
        steps: db.order_steps
          .filter((x) => x.order_id === o.id)
          .sort((a, b) => a.sort - b.sort)
          .map((x) => ({ key: x.step, label: db.production_steps.find((p) => p.key === x.step)?.label ?? x.step, done_at: x.done_at })),
        installation: o.needs_installation && inst ? { site_name: inst.site_name ?? '', site_address: inst.site_address, scheduled_at: inst.scheduled_at } : null,
      }
    })
  return {
    display,
    version: db.display_version,
    generated_at: new Date().toISOString(),
    settings: { enabled: s.enabled, sections: s.sections, rotation_seconds: s.rotation_seconds, show_completed: s.show_completed, install_days: s.install_days, show_customer_name: s.show_customer_name },
    production_steps: db.production_steps.filter((p) => p.active).sort((a, b) => a.sort - b.sort).map((p) => ({ key: p.key, label: p.label })),
    orders,
  }
}




