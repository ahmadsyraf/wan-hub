// Real backend: Supabase Auth + Postgres (RLS) + Storage + Realtime.
// All permission and workflow checks happen in the database (see supabase/migrations).
// NOTE: the SQL is tested on PostgreSQL; this client has not yet been run against a
// live Supabase project because none exists yet. Test on staging before go-live.

import { checkLoginId, toLoginEmail } from '../lib/loginId'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { MODULES, type Level, type Module, type PermissionMap, type Role } from '../lib/permissions'
import type {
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
  OrderDetail,
  OrderItem,
  OrderSummary,
  PaymentStatus,
  PriceLine,
  Profile,
  RolePermission,
  StaffName,
  UserPermission,
} from '../lib/types'
import type { OrderStatus } from '../lib/workflow'
import { validateScheduleSettings, type DayLoad, type ScheduleSettings } from '../lib/schedule'
import { supabaseInventory } from './supabase-inventory'
import { supabaseAttendance } from './supabase-attendance'
import { supabaseFinance } from './supabase-finance'
import { supabaseStaffMgmt } from './supabase-staffmgmt'
import { supabaseCompetency } from './supabase-competency'
import { supabaseKpi } from './supabase-kpi'
import { supabaseReview } from './supabase-review'
import { supabaseCareer } from './supabase-career'
import { supabaseComp } from './supabase-comp'
import { supabasePayroll } from './supabase-payroll'
import { supabaseIntegrity } from './supabase-integrity'
import type { PayrollApi } from '../lib/payroll'
import { ApiError, type DataApi, type InventoryApi, type AttendanceApi, type FinanceApi, type HrApi, type IntegrityApi, type StaffMgmtApi, type CompetencyApi, type KpiApi, type ReviewApi, type CareerApi, type CompensationApi, type OrderFilter, type OrderPatch, type SessionUser } from './contract'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

// oxlint-disable-next-line typescript/no-unsafe-declaration-merging -- module methods are merged in at the end of the file
export class SupabaseApi implements DataApi {
  readonly mode = 'supabase' as const
  readonly sb: SupabaseClient

  constructor(url: string, key: string) {
    this.sb = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  }

  private async session(): Promise<SessionUser | null> {
    const { data } = await this.sb.auth.getUser()
    if (!data.user) return null
    const { data: profile } = await this.sb.from('profiles').select('*').eq('id', data.user.id).maybeSingle()
    if (!profile || !profile.active) return null
    const perms = check(await this.sb.rpc('my_permissions')) as Record<string, Level>
    const permissions = Object.fromEntries(MODULES.map((m) => [m, perms[m] ?? 'none'])) as PermissionMap
    return { profile: profile as Profile, permissions }
  }

  getSession() {
    return this.session()
  }

  async signIn(email: string, password: string) {
    const { error } = await this.sb.auth.signInWithPassword({ email: toLoginEmail(email), password })
    if (error) throw new ApiError(error.message.includes('banned') ? 'This account has been deactivated. Please contact the Owner.' : 'Wrong ID / email or password')
    const s = await this.session()
    if (!s) {
      await this.sb.auth.signOut()
      throw new ApiError('This account is not active. Please contact the Owner.')
    }
    return s
  }

  async signOut() {
    await this.sb.auth.signOut()
  }

  async changePassword(newPassword: string) {
    if (newPassword.length < 8) throw new ApiError('Password must be at least 8 characters')
    const { error } = await this.sb.auth.updateUser({ password: newPassword })
    if (error) throw new ApiError(error.message)
  }

  async adminFn(body: Record<string, unknown>) {
    const { data, error } = await this.sb.functions.invoke('admin-users', { body })
    if (error) throw new ApiError((data as { error?: string })?.error ?? error.message)
    if ((data as { error?: string })?.error) throw new ApiError((data as { error: string }).error)
  }

  async listProfiles() {
    return check(await this.sb.from('profiles').select('*').order('full_name')) as Profile[]
  }

  async listStaffNames() {
    return check(await this.sb.rpc('list_staff_names')) as StaffName[]
  }

  createUser(input: NewUserInput) {
    const bad = checkLoginId(input.email)
    if (bad) throw new ApiError(bad)
    return this.adminFn({ action: 'create', ...input, email: toLoginEmail(input.email) } as Record<string, unknown>)
  }

  async listProfilePhotos() {
    const rows = check(await this.sb.from('profile_photos').select('user_id, data')) as { user_id: string; data: string }[]
    return Object.fromEntries(rows.map((r) => [r.user_id, r.data]))
  }

  async setProfilePhoto(userId: string, dataUrl: string | null) {
    check(await this.sb.rpc('set_profile_photo', { p_user: userId, p_data: dataUrl }))
  }

  setUserPassword(userId: string, password: string) {
    if (password.length < 8) throw new ApiError('Password must be at least 8 characters')
    return this.adminFn({ action: 'set_password', user_id: userId, password })
  }

  async updateProfile(id: string, patch: Partial<Omit<Profile, 'id' | 'email'>>) {
    const { active, ...rest } = patch
    if (Object.keys(rest).length) check(await this.sb.from('profiles').update(rest).eq('id', id))
    if (active !== undefined) await this.adminFn({ action: 'set_active', user_id: id, active })
  }

  async listRolePermissions() {
    return check(await this.sb.from('role_permissions').select('*')) as RolePermission[]
  }

  async setRolePermission(role: Role, module: Module, level: Level) {
    if (role === 'owner') throw new ApiError('Owner always has full access')
    check(await this.sb.from('role_permissions').upsert({ role, module, level }))
  }

  async listUserPermissions() {
    return check(await this.sb.from('user_permissions').select('*')) as UserPermission[]
  }

  async setUserPermission(userId: string, module: Module, level: Level | null) {
    if (level) check(await this.sb.from('user_permissions').upsert({ user_id: userId, module, level }))
    else check(await this.sb.from('user_permissions').delete().eq('user_id', userId).eq('module', module))
  }

  async listAudit(limit = 200) {
    const rows = check(await this.sb.from('audit_log').select('*').order('created_at', { ascending: false }).limit(limit)) as (AuditEntry & { id: number })[]
    const names = new Map((await this.listStaffNames()).map((s) => [s.id, s.full_name]))
    return rows.map((r) => ({ ...r, id: String(r.id), actor_name: (r.actor_id && names.get(r.actor_id)) || 'System' }))
  }

  async listCustomers(q?: string) {
    let query = this.sb.from('customers').select('*').order('name').limit(200)
    const s = q?.trim()
    if (s) {
      const safe = s.replace(/[%,()]/g, ' ')
      query = query.or(`name.ilike.%${safe}%,company.ilike.%${safe}%,phone.ilike.%${safe}%`)
    }
    return check(await query) as Customer[]
  }

  async saveCustomer(c: Partial<Customer> & { name: string }) {
    const row = { name: c.name.trim(), phone: c.phone ?? '', company: c.company ?? '', notes: c.notes ?? '' }
    if (c.id) return check(await this.sb.from('customers').update(row).eq('id', c.id).select().single()) as Customer
    return check(await this.sb.from('customers').insert(row).select().single()) as Customer
  }

  async listOrders(filter: OrderFilter = {}): Promise<OrderSummary[]> {
    let q = this.sb.from('orders').select('*, assignees:order_assignments(order_id,user_id,job_type)').order('created_at', { ascending: false }).limit(500)
    if (filter.statuses) q = q.in('status', filter.statuses)
    if (filter.mine) {
      const { data } = await this.sb.auth.getUser()
      const ids = (check(await this.sb.from('order_assignments').select('order_id').eq('user_id', data.user?.id ?? '')) as { order_id: string }[]).map((r) => r.order_id)
      q = q.in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])
    }
    const s = filter.q?.trim()
    if (s) {
      const safe = s.replace(/[%,()]/g, ' ')
      const digits = s.replace(/\D/g, '')
      const phoneIds = digits.length >= 3 ? ((check(await this.sb.rpc('order_ids_by_phone', { p_digits: digits })) as string[]) ?? []) : []
      const ors = [`order_no.ilike.%${safe}%`, `customer_name.ilike.%${safe}%`, `title.ilike.%${safe}%`]
      if (phoneIds.length) ors.push(`id.in.(${phoneIds.join(',')})`)
      q = q.or(ors.join(','))
    }
    return check(await q) as OrderSummary[]
  }

  async getOrder(id: string): Promise<OrderDetail> {
    const o = check(
      await this.sb
        .from('orders')
        .select('*, assignees:order_assignments(order_id,user_id,job_type), items:order_items(*), events:order_events(*), files:order_files(*), installation:installation_details(*)')
        .eq('id', id)
        .maybeSingle(),
    )
    if (!o) throw new ApiError('Order not found or no access')
    const [{ data: pricing }, { data: customer }, names, { data: steps }, { data: dch }, { data: dly }, { data: iss }, { data: ah }] = await Promise.all([
      this.sb.from('order_pricing').select('*').eq('order_id', id).maybeSingle(), // empty if no permission (RLS)
      o.customer_id ? this.sb.from('customers').select('*').eq('id', o.customer_id).maybeSingle() : Promise.resolve({ data: null }),
      this.listStaffNames(),
      this.sb.from('order_production_steps').select('step, sort, done_at, done_by, started_at, started_by, production_steps(label)').eq('order_id', id).order('sort'),
      this.sb.from('order_deadline_changes').select('*').eq('order_id', id).order('changed_at'),
      this.sb.from('order_delays').select('*').eq('order_id', id).order('started_at'),
      this.sb.from('work_issues').select('*').eq('order_id', id).order('recorded_at'), // RLS: Owner/Admin, recorder, or the person named once confirmed
      this.sb.from('order_assignment_history').select('*').eq('order_id', id).order('assigned_at'),
    ])
    const nameOf = new Map(names.map((n) => [n.id, n.full_name]))
    const inst = Array.isArray(o.installation) ? o.installation[0] : o.installation
    return {
      ...o,
      customer: customer ?? null,
      pricing: pricing ?? null,
      steps: ((steps ?? []) as unknown as { step: string; sort: number; done_at: string | null; done_by: string | null; started_at: string | null; started_by: string | null; production_steps: { label: string } | null }[]).map((x) => ({
        step: x.step,
        sort: x.sort,
        done_at: x.done_at,
        done_by: x.done_by,
        started_at: x.started_at,
        started_by: x.started_by,
        label: x.production_steps?.label ?? x.step,
      })),
      deadline_changes: dch ?? [],
      delays: dly ?? [],
      issues: iss ?? [],
      assignment_history: ah ?? [],
      installation: o.needs_installation ? (inst ?? null) : null,
      events: (o.events as OrderDetail['events'])
        .map((e) => ({ ...e, actor_name: (e.actor_id && nameOf.get(e.actor_id)) || 'System' }))
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    } as OrderDetail
  }

  async createOrder(input: NewOrderInput) {
    return check(await this.sb.rpc('create_order', { p: input })) as string
  }

  async updateOrder(id: string, patch: OrderPatch) {
    check(await this.sb.from('orders').update(patch).eq('id', id))
  }

  async saveItems(orderId: string, items: (Omit<OrderItem, 'id' | 'order_id'> & { id?: string })[]) {
    const keep = items.filter((i) => i.id).map((i) => i.id!)
    let del = this.sb.from('order_items').delete().eq('order_id', orderId)
    if (keep.length) del = del.not('id', 'in', `(${keep.join(',')})`)
    check(await del)
    for (const it of items) {
      const row = {
        order_id: orderId, product_category: it.product_category, product: it.product, specs: it.specs, quantity: it.quantity, unit: it.unit,
        width: it.width ?? null, height: it.height ?? null, size_unit: it.size_unit || null, material: it.material ?? '',
      }
      if (it.id) check(await this.sb.from('order_items').update(row).eq('id', it.id))
      else check(await this.sb.from('order_items').insert(row))
    }
  }

  async changeStatus(id: string, to: OrderStatus, note: string, opts: StatusReason = {}) {
    check(await this.sb.rpc('change_order_status', { p_order: id, p_to: to, p_note: note, p_reason: opts.reason ?? null, p_responsible: opts.responsible_user_id ?? null }))
  }

  async recordDelay(id: string, d: DelayInput) {
    return check(
      await this.sb.rpc('record_order_delay', {
        p_order: id, p_reason: d.reason, p_note: d.note, p_stage: d.stage ?? null, p_started: d.started_at ?? null, p_ended: d.ended_at ?? null, p_responsible: d.responsible_user_id ?? null,
      }),
    ) as string
  }

  async addNote(id: string, note: string) {
    check(await this.sb.rpc('add_order_note', { p_order: id, p_note: note }))
  }

  async setAssignees(id: string, jobType: JobType, userIds: string[]) {
    check(await this.sb.rpc('set_order_assignees', { p_order: id, p_job: jobType, p_users: userIds }))
  }

  async savePricing(id: string, lines: PriceLine[], discount: number) {
    check(await this.sb.rpc('save_order_pricing', { p_order: id, p_lines: lines, p_discount: discount }))
  }

  async savePayment(id: string, status: PaymentStatus, amountPaid: number) {
    check(await this.sb.rpc('save_order_payment', { p_order: id, p_status: status, p_amount: amountPaid }))
  }

  async saveInstallation(d: InstallationDetails) {
    check(await this.sb.from('installation_details').upsert(d))
  }

  async uploadFile(orderId: string, kind: FileKind, file: File) {
    const path = `${orderId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_')}`
    check(await this.sb.storage.from('order-files').upload(path, file))
    const { data } = await this.sb.auth.getUser()
    check(await this.sb.from('order_files').insert({ order_id: orderId, kind, name: file.name, storage_path: path, uploaded_by: data.user?.id }))
    await this.sb.rpc('add_order_note', { p_order: orderId, p_note: `Uploaded ${kind}: ${file.name}` })
  }

  async fileUrl(storagePath: string) {
    const { data, error } = await this.sb.storage.from('order-files').createSignedUrl(storagePath, 300)
    if (error || !data) throw new ApiError(error?.message ?? 'No access to this file')
    return data.signedUrl
  }

  // ---------- Production steps ----------
  async listProductionSteps() {
    return check(await this.sb.from('production_steps').select('*').order('sort')) as ProductionStep[]
  }

  async saveProductionStep(step: ProductionStep) {
    check(await this.sb.from('production_steps').upsert(step))
  }

  async setOrderSteps(orderId: string, stepKeys: string[]) {
    check(await this.sb.rpc('set_order_steps', { p_order: orderId, p_steps: stepKeys }))
  }

  async setStepDone(orderId: string, stepKey: string, done: boolean) {
    check(await this.sb.rpc('set_step_done', { p_order: orderId, p_step: stepKey, p_done: done }))
  }

  async startDesign(orderId: string) {
    check(await this.sb.rpc('start_design', { p_order: orderId }))
  }

  // ---------- Schedule calendar ----------
  async getScheduleSettings() {
    const row = check(await this.sb.from('schedule_settings').select('printing_yellow, printing_red, operating_yellow, operating_red, installation_yellow, installation_red, closed_dates').eq('id', 1).single()) as ScheduleSettings
    return { ...row, closed_dates: row.closed_dates ?? [] }
  }

  async saveScheduleSettings(s: ScheduleSettings) {
    const err = validateScheduleSettings(s)
    if (err) throw new ApiError(err)
    check(await this.sb.from('schedule_settings').update({ ...s, closed_dates: [...new Set(s.closed_dates)].sort(), updated_at: new Date().toISOString() }).eq('id', 1))
  }

  async getScheduleLoad(from: string, to: string, excludeOrderId?: string | null) {
    return check(await this.sb.rpc('get_schedule_load', { p_from: from, p_to: to, p_exclude: excludeOrderId ?? null })) as DayLoad[]
  }

  // ---------- Display management ----------
  async listDisplaySettings() {
    return check(await this.sb.from('display_settings').select('display, enabled, sections, rotation_seconds, show_completed, install_days, show_customer_name').order('display', { ascending: false })) as DisplaySettings[]
  }

  async saveDisplaySettings(s: DisplaySettings) {
    const { display, ...rest } = s
    check(await this.sb.from('display_settings').update(rest).eq('display', display))
  }

  async listDisplayDevices() {
    return check(
      await this.sb.from('display_devices').select('id, display, name, created_at, paired_at, last_seen_at, revoked_at, pairing_expires_at').order('created_at', { ascending: false }),
    ) as DisplayDevice[]
  }

  async createDisplayPairing(display: DisplayName, name: string) {
    return check(await this.sb.rpc('create_display_pairing', { p_display: display, p_name: name })) as string
  }

  async revokeDisplayDevice(id: string) {
    check(await this.sb.rpc('revoke_display_device', { p_id: id }))
  }

  async getDisplayFeedPreview(display: DisplayName) {
    return check(await this.sb.rpc('get_display_feed_preview', { p_display: display })) as DisplayFeed
  }

  async pairDisplay(code: string) {
    return check(await this.sb.rpc('pair_display_device', { p_code: code })) as { token: string; display: DisplayName; name: string }
  }

  async getDisplayFeed(token: string) {
    return check(await this.sb.rpc('get_display_feed', { p_token: token })) as DisplayFeed
  }

  async displayFeedVersion(token: string) {
    return Number(check(await this.sb.rpc('display_feed_version', { p_token: token })))
  }

  subscribeDisplay(cb: () => void) {
    // Public broadcast channel: carries only a version number, never order data.
    const ch = this.sb.channel('wan-display').on('broadcast', { event: 'changed' }, cb).subscribe()
    return () => {
      void this.sb.removeChannel(ch)
    }
  }

  subscribe(cb: () => void) {
    const ch = this.sb
      .channel('orders-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, cb)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'order_events' }, cb)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'materials' }, cb)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'stock_movements' }, cb)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_punches' }, cb)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_requests' }, cb)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_requests' }, cb)
      .subscribe()
    return () => {
      void this.sb.removeChannel(ch)
    }
  }
}

// Phase 2 to 4 module methods live in their own files and are merged in here.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging, typescript/no-empty-object-type -- module methods are merged in below
export interface SupabaseApi extends InventoryApi, AttendanceApi, FinanceApi, HrApi, PayrollApi, IntegrityApi, StaffMgmtApi, CompetencyApi, KpiApi, ReviewApi, CareerApi, CompensationApi {}
Object.assign(SupabaseApi.prototype, supabaseInventory, supabaseAttendance, supabaseFinance, supabasePayroll, supabaseIntegrity, supabaseStaffMgmt, supabaseCompetency, supabaseKpi, supabaseReview, supabaseCareer, supabaseComp)




