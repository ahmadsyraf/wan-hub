import type { DayLoad, ScheduleSettings } from '../lib/schedule'
// The one data layer every screen uses. Two implementations:
//  - SupabaseApi: real backend (when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set)
//  - DemoApi: browser-only DEMO with clearly labelled mock data (localStorage)
// Keeping all calls here means the backend can be swapped later without touching screens.

import type { Level, Module, PermissionMap, Role } from '../lib/permissions'
import type {
  AuditEntry,
  Customer,
  DelayInput,
  LookupList,
  LookupOption,
  OrderDelay,
  StatusReason,
  WorkIssue,
  WorkIssueInput,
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
import type { Bonus, SalaryBand, SalaryChange, SalaryKind } from '../lib/compensation'
import type { CareerLevel, StaffLevel } from '../lib/career'
import type { PerformanceReview, ReviewType } from '../lib/review'
import type { AutoMetric,KpiDefinition, KpiKind, KpiScore } from '../lib/kpi'
import type { AttendanceRequest, AttendanceSettings, DateRange, GeoReading, LeaveRequest, LeaveType, MonthSummary, Punch, PunchKind, PunchMethod, SiteCheckin } from '../lib/attendance'
import type { OvertimeRequest, OvertimeStatus, StaffSchedule } from '../lib/staffmgmt'
import type { DocumentCategory, SkillAssessment, SkillDefinition, SkillDepartment, StaffDocument } from '../lib/competency'
import type { Expense, ExpenseInput, FinanceMonth, JobProfit, LeaveEntitlement, OrderCost, Outstanding, PerformanceRow, StaffDetails, StaffTraining } from '../lib/finance'
import type { PayrollApi } from '../lib/payroll'
import type { Material, MaterialCost, MaterialCostOverview, MaterialInput, MovementFilter, MovementKind, PriceMode, StockMovement } from '../lib/inventory'

export interface SessionUser {
  profile: Profile
  permissions: PermissionMap
}

export interface OrderFilter {
  q?: string
  statuses?: OrderStatus[]
  mine?: boolean
}

/** The deadline is not here: it changes only through setDeadline(), which needs a reason (migration 0011). */
export type OrderPatch = Partial<
  Pick<Order, 'title' | 'needs_design' | 'needs_installation' | 'priority' | 'notes' | 'complexity'>
>

/** Data integrity (migration 0011): Owner lists, deadline history, delays, work issues, step start. */
export interface IntegrityApi {
  /** Every list entry, including retired ones (so old records keep their names). */
  listLookups(): Promise<LookupOption[]>
  /** Owner only. A new entry has no key; an existing one is edited by key. Entries are retired, never deleted. */
  saveLookup(o: { list: LookupList; key?: string; label: string; sort?: number; active?: boolean; attrs?: Record<string, unknown> }): Promise<string>
  /** Needs a reason from the 'deadline_reason' list (not needed for the first deadline). Not allowed on closed orders. */
  setDeadline(orderId: string, deadline: string | null, reason: string | null, note: string): Promise<void>
  /** Owner or Admin confirm or reject; only confirmed delays count in the work record. */
  decideDelay(delayId: string, confirm: boolean, note: string): Promise<void>
  endDelay(delayId: string): Promise<void>
  startStep(orderId: string, stepKey: string): Promise<void>
  recordIssue(input: WorkIssueInput): Promise<string>
  decideIssue(issueId: string, confirm: boolean, note: string): Promise<void>
}
export type { OrderDelay, WorkIssue }

// Phase 2 to 4 modules. Each is implemented in its own file for both backends
// (src/data/demo-*.ts and src/data/supabase-*.ts) and merged into the backend classes.
export interface InventoryApi {
  listMaterials(includeInactive?: boolean): Promise<Material[]>
  /** Inventory "manage". Returns the material id. */
  saveMaterial(m: MaterialInput): Promise<string>
  /** "used" needs Inventory "limited"; "received" and "adjusted" need "manage". qty is positive except for adjustments. */
  recordStockMovement(materialId: string, kind: MovementKind, qty: number, orderId?: string | null, note?: string): Promise<void>
  listStockMovements(f?: MovementFilter): Promise<StockMovement[]>
  // Material Cost (Owner only, enforced by the database)
  getMaterialCostOverview(): Promise<MaterialCostOverview[]>
  listMaterialCosts(materialId: string): Promise<MaterialCost[]>
  addMaterialCost(materialId: string, supplier: string, unitCost: number, effectiveFrom: string | null, note: string): Promise<void>
  setMaterialPriceRule(materialId: string, mode: PriceMode | null, value: number | null): Promise<void>
}

export interface AttendanceApi {
  getAttendanceSettings(): Promise<AttendanceSettings>
  saveAttendanceSettings(s: AttendanceSettings): Promise<void>
  /** Owner: make or replace the office QR (old posters stop working). Returns the token to print. */
  generateOfficeQr(): Promise<string>
  /** Owner: current QR token for reprinting, or null. */
  getOfficeQr(): Promise<string | null>
  revokeOfficeQr(): Promise<void>
  /** Location is read by the screen only when the button is pressed. The server checks and stamps the time. */
  clockPunch(kind: PunchKind, location: GeoReading | null, qr: string | null): Promise<{ at: string; method: PunchMethod; distance_m: number | null }>
  /** Own punches, or everyone's for the Owner. Includes voided originals. */
  listPunches(r: DateRange): Promise<Punch[]>
  requestAttendance(kind: PunchKind, day: string, time: string, reason: string): Promise<void>
  cancelAttendanceRequest(id: string): Promise<void>
  listAttendanceRequests(onlyPending?: boolean): Promise<AttendanceRequest[]>
  decideAttendanceRequest(id: string, approve: boolean, note: string): Promise<void>
  /** Owner only. time null = remove the punch. The original is kept as voided. */
  correctAttendance(userId: string, day: string, kind: PunchKind, time: string | null, reason: string): Promise<void>
  requestLeave(type: LeaveType, from: string, to: string, reason: string): Promise<void>
  cancelLeave(id: string): Promise<void>
  listLeave(r?: Partial<DateRange> & { onlyPending?: boolean }): Promise<LeaveRequest[]>
  decideLeave(id: string, approve: boolean, note: string): Promise<void>
  siteCheck(orderId: string, kind: PunchKind, location: GeoReading | null): Promise<{ distance_m: number | null }>
  listSiteCheckins(r: Partial<DateRange> & { orderId?: string }): Promise<SiteCheckin[]>
  purgeOldLocations(): Promise<number>
}

export interface FinanceApi {
  getFinanceSummary(from: string, to: string): Promise<FinanceMonth[]>
  getJobProfitability(from: string, to: string): Promise<JobProfit[]>
  getOutstanding(): Promise<Outstanding[]>
  listExpenses(from: string, to: string): Promise<Expense[]>
  saveExpense(e: ExpenseInput): Promise<void>
  deleteExpense(id: string): Promise<void>
  listOrderCosts(orderId: string): Promise<OrderCost[]>
  addOrderCost(orderId: string, description: string, amount: number): Promise<void>
  deleteOrderCost(id: string): Promise<void>
}

export interface HrApi {
  /** Own record, or anyone's for the Owner. null when nothing saved yet. */
  getStaffDetails(userId: string): Promise<StaffDetails | null>
  saveStaffDetails(d: StaffDetails): Promise<void>
  /** Owner: everyone's details (for the bank payment file). Others: their own. */
  listStaffDetails(): Promise<StaffDetails[]>
  listLeaveEntitlements(year: number, userId?: string): Promise<LeaveEntitlement[]>
  setLeaveEntitlement(userId: string, year: number, leaveType: string, days: number | null): Promise<void>
  listTraining(userId?: string): Promise<StaffTraining[]>
  addTraining(t: Omit<StaffTraining, 'id'>): Promise<void>
  deleteTraining(id: string): Promise<void>
  /** Owner: everyone. Others: themselves only. */
  getStaffPerformance(from: string, to: string): Promise<PerformanceRow[]>
}

/** Staff Management Stage B (migration 0012). Staff see their own rows; the Owner sees and decides everything. */
export interface StaffMgmtApi {
  listSchedules(userId: string): Promise<StaffSchedule[]>
  /** Owner only. Adds a schedule that starts on a date; earlier schedules are kept. */
  setSchedule(input: { user_id: string; effective_from: string; work_days: number[]; start_time: string; end_time: string; note: string }): Promise<void>
  listOvertime(f?: { userId?: string; status?: OvertimeStatus }): Promise<OvertimeRequest[]>
  /** For today or an earlier day (up to 31 days back); one open request per day. */
  /** Production & Installation staff only. `userId` (Owner only) records a request for someone who forgot. */
  requestOvertime(workDate: string, minutes: number, reason: string, userId?: string): Promise<void>
  cancelOvertime(id: string): Promise<void>
  /** Owner only. minutes defaults to what was requested. */
  decideOvertime(id: string, approve: boolean, minutes: number | null, note: string): Promise<void>
}

/** Staff Management Stage C1 (migration 0014): Skill Matrix 0-5, employee documents, server-side attendance summary. */
export interface CompetencyApi {
  /** Everyone can read the skill list (Owner also sees retired skills). */
  listSkillDefs(): Promise<SkillDefinition[]>
  /** Owner only. Without an id it adds a skill; with an id it renames, moves or retires it (history is kept). */
  saveSkillDef(d: { id?: string; department: SkillDepartment; name: string; sort?: number; active?: boolean }): Promise<void>
  /** Full assessment history of one person. Staff see their own; the Owner sees everyone. */
  listSkillAssessments(userId: string): Promise<SkillAssessment[]>
  /** Owner only. Always adds a new assessment; earlier ones are never changed. */
  assessSkill(a: { user_id: string; skill_id: string; level: number; target_level: number | null; evidence: string; training_needed: string }): Promise<void>
  /** Owner: all documents. Staff: only their own that the Owner allowed them to see. */
  listDocuments(userId: string): Promise<StaffDocument[]>
  /** Owner only. PDF/JPEG/PNG/WebP up to 10 MB. */
  addDocument(d: { user_id: string; category: DocumentCategory; title: string; employee_can_view: boolean }, file: File): Promise<void>
  /** A short-lived link to open the file. */
  documentUrl(id: string): Promise<string>
  setDocumentVisibility(id: string, employeeCanView: boolean): Promise<void>
  /** Owner only. The file is kept; it is withdrawn with a reason. */
  voidDocument(id: string, reason: string): Promise<void>
  /** Owner: every tracked person. Others: themselves only. Same day rules as the attendance page. */
  getAttendanceSummary(from: string, to: string): Promise<MonthSummary[]>
}

/** Staff Management Stage C2 (migration 0015): configurable KPIs. */
export interface KpiApi {
  /** Everyone can read the KPI list (Owner also sees retired ones). */
  listKpiDefs(): Promise<KpiDefinition[]>
  /** Owner only. Without an id it adds a KPI; with an id it edits it (name, weight, target, retire). */
  saveKpiDef(d: { id?: string; name: string; department: SkillDepartment; kind: KpiKind; metric: AutoMetric | null; weight: number; target: number; sort?: number; active?: boolean }): Promise<void>
  /** Manual scores of one person (all periods). Staff see their own; the Owner sees everyone. */
  listKpiScores(userId: string): Promise<KpiScore[]>
  /** Owner only. Adds a manual score for a month (YYYY-MM); earlier scores stay, the newest counts. */
  scoreKpi(s: { user_id: string; kpi_id: string; period: string; score: number; note: string }): Promise<void>
}

/** Staff Management Stage C3 (migration 0016): performance reviews. */
export interface ReviewApi {
  /** Owner: every review of a person with history. Staff: only their own newest review of a period, and only if shared. */
  listReviews(userId: string): Promise<PerformanceReview[]>
  /** Owner only. Adds a new version; earlier ones are kept and the newest counts. */
  saveReview(r: { user_id: string; period_type: ReviewType; period: string; strengths: string; improvements: string; goals: string; comment: string; kpi_total: number | null; share: boolean }): Promise<void>
}

/** Staff Management Stage D (migration 0017): career levels. Roles never change; only the level does. */
export interface CareerApi {
  /** Everyone can read the level list (Owner also sees retired levels). */
  listCareerLevels(): Promise<CareerLevel[]>
  /** Owner only. Without an id it adds a level; with an id it edits or retires it. */
  saveCareerLevel(d: { id?: string; department: SkillDepartment; name: string; rank: number; description?: string; min_months: number | null; min_kpi: number | null; min_avg_skill: number | null; active?: boolean }): Promise<void>
  /** Level history of one person. Staff see their own; the Owner sees everyone. */
  listStaffLevels(userId: string): Promise<StaffLevel[]>
  /** Owner only. Adds to the history with a reason; earlier entries stay. Does not change salary. */
  setStaffLevel(s: { user_id: string; level_id: string; effective_date: string; reason: string }): Promise<void>
}

/** Staff Management Stage E (migration 0018): salary bands, salary history, bonuses. Owner records everything; nothing is automatic. */
export interface CompensationApi {
  /** Owner only. One band per career level; none exist until the Owner sets them. */
  listSalaryBands(): Promise<SalaryBand[]>
  saveSalaryBand(b: { level_id: string; min_salary: number; max_salary: number }): Promise<void>
  /** Salary history of one person. Staff see their own; the Owner sees everyone. */
  listSalaryChanges(userId: string): Promise<SalaryChange[]>
  /** Owner only: everyone's history (for the increment simulator). */
  listAllSalaryChanges(): Promise<SalaryChange[]>
  /** Owner only. Recording is the approval; it adds to the history and does not edit a payslip. */
  recordSalaryChange(c: { user_id: string; effective_date: string; new_amount: number; kind: SalaryKind; level_id: string | null; reason: string }): Promise<void>
  listBonuses(userId: string): Promise<Bonus[]>
  /** Owner only. */
  recordBonus(b: { user_id: string; awarded_on: string; amount: number; reason: string }): Promise<void>
}

export interface DataApi extends InventoryApi, AttendanceApi, FinanceApi, HrApi, PayrollApi, IntegrityApi, StaffMgmtApi, CompetencyApi, KpiApi, ReviewApi, CareerApi, CompensationApi {
  readonly mode: 'demo' | 'supabase'

  // Auth
  getSession(): Promise<SessionUser | null>
  signIn(email: string, password: string): Promise<SessionUser>
  signOut(): Promise<void>
  changePassword(newPassword: string): Promise<void>

  // Users and permissions (Owner)
  listProfiles(): Promise<Profile[]>
  listStaffNames(): Promise<StaffName[]>
  /** input.email may be a simple ID (e.g. "ali"); see lib/loginId.ts. */
  createUser(input: NewUserInput): Promise<void>
  /** Profile photos as data URLs by user id: your own, or everyone's for the Owner. */
  listProfilePhotos(): Promise<Record<string, string>>
  /** Your own photo (or anyone's for the Owner). null removes it. */
  setProfilePhoto(userId: string, dataUrl: string | null): Promise<void>
  /** Owner sets a new password for a staff member (no email reset for ID accounts). */
  setUserPassword(userId: string, password: string): Promise<void>
  updateProfile(id: string, patch: Partial<Omit<Profile, 'id' | 'email'>>): Promise<void>
  listRolePermissions(): Promise<RolePermission[]>
  setRolePermission(role: Role, module: Module, level: Level): Promise<void>
  listUserPermissions(): Promise<UserPermission[]>
  setUserPermission(userId: string, module: Module, level: Level | null): Promise<void>
  listAudit(limit?: number): Promise<AuditEntry[]>

  // Customers
  listCustomers(q?: string): Promise<Customer[]>
  saveCustomer(c: Partial<Customer> & { name: string }): Promise<Customer>

  // Orders
  listOrders(filter?: OrderFilter): Promise<OrderSummary[]>
  getOrder(id: string): Promise<OrderDetail>
  createOrder(input: NewOrderInput): Promise<string>
  updateOrder(id: string, patch: OrderPatch): Promise<void>
  saveItems(orderId: string, items: (Omit<OrderItem, 'id' | 'order_id'> & { id?: string })[]): Promise<void>
  /** Sending design back and cancelling need a reason from the Owner's list (opts.reason). */
  changeStatus(id: string, to: OrderStatus, note: string, opts?: StatusReason): Promise<void>
  recordDelay(id: string, input: DelayInput): Promise<string>
  addNote(id: string, note: string): Promise<void>
  setAssignees(id: string, jobType: JobType, userIds: string[]): Promise<void>
  savePricing(id: string, lines: PriceLine[], discount: number): Promise<void>
  savePayment(id: string, status: PaymentStatus, amountPaid: number): Promise<void>
  saveInstallation(details: InstallationDetails): Promise<void>
  uploadFile(orderId: string, kind: FileKind, file: File): Promise<void>
  fileUrl(storagePath: string): Promise<string>

  /** Called whenever orders change (realtime). Returns an unsubscribe function. */
  subscribe(cb: () => void): () => void

  // Production steps (Digital Job Board)
  listProductionSteps(): Promise<ProductionStep[]>
  saveProductionStep(step: ProductionStep): Promise<void>
  setOrderSteps(orderId: string, stepKeys: string[]): Promise<void>
  setStepDone(orderId: string, stepKey: string, done: boolean): Promise<void>
  startDesign(orderId: string): Promise<void>

  // Display management (Owner)
  listDisplaySettings(): Promise<DisplaySettings[]>
  saveDisplaySettings(s: DisplaySettings): Promise<void>
  listDisplayDevices(): Promise<DisplayDevice[]>
  createDisplayPairing(display: DisplayName, name: string): Promise<string>
  revokeDisplayDevice(id: string): Promise<void>
  getDisplayFeedPreview(display: DisplayName): Promise<DisplayFeed>

  // Schedule calendar (busy-day colours on date pickers)
  getScheduleSettings(): Promise<ScheduleSettings>
  saveScheduleSettings(s: ScheduleSettings): Promise<void>
  /** Per-day job counts for [from, to] ('YYYY-MM-DD', Malaysia days), leaving out one order if given. */
  getScheduleLoad(from: string, to: string, excludeOrderId?: string | null): Promise<DayLoad[]>

  // Called by a TV with its device token, no staff login
  pairDisplay(code: string): Promise<{ token: string; display: DisplayName; name: string }>
  getDisplayFeed(token: string): Promise<DisplayFeed>
  displayFeedVersion(token: string): Promise<number>
  /** Data-free "something changed" signal for displays. */
  subscribeDisplay(cb: () => void): () => void
}

export class ApiError extends Error {}
