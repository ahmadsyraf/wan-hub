import type { Level, Module, Role } from './permissions'
import type { OrderStatus } from './workflow'

export interface Profile {
  id: string
  email: string
  full_name: string
  phone: string
  role: Role
  department: string
  job_title: string
  active: boolean
  /** When the account was created. Attendance is not counted before this day. */
  created_at?: string
}

/** Names only, readable by every signed-in user (for assignment pickers). */
export interface StaffName {
  id: string
  full_name: string
  role: Role
  active: boolean
}

export interface RolePermission {
  role: Role
  module: Module
  level: Level
}

export interface UserPermission {
  user_id: string
  module: Module
  level: Level
}

export interface AuditEntry {
  id: string
  actor_id: string | null
  actor_name: string
  action: string
  table_name: string
  record_id: string
  before: unknown
  after: unknown
  created_at: string
}

export interface Customer {
  id: string
  name: string
  phone: string
  company: string
  notes: string
  created_at: string
}

export type JobType = 'design' | 'production' | 'installation'

export interface Assignment {
  order_id: string
  user_id: string
  job_type: JobType
}

export interface OrderItem {
  id: string
  order_id: string
  product_category: string
  product: string
  specs: string
  quantity: number
  unit: string
  width?: number | null
  height?: number | null
  size_unit?: SizeUnit | null
  material?: string
}

export const SIZE_UNITS = ['in', 'ft', 'cm', 'mm', 'm'] as const
export type SizeUnit = (typeof SIZE_UNITS)[number]

export type PaymentStatus = 'unpaid' | 'deposit' | 'paid'

export interface PriceLine {
  item_id: string
  unit_price: number
  amount: number
}

/** Only sent to users with the "pricing" permission. */
export interface OrderPricing {
  order_id: string
  lines: PriceLine[]
  discount: number
  total: number
  payment_status: PaymentStatus
  amount_paid: number
  price_snapshot: unknown
  priced_by: string | null
  priced_at: string | null
}

export type EventKind = 'created' | 'status' | 'note' | 'delay' | 'assignment' | 'file' | 'pricing' | 'update' | 'design_started' | 'step' | 'issue'

/** Phase 1 delay reasons. Since 0011 the list comes from the Owner's `delay_cause` list; these labels are the fallback. */
export const DELAY_REASONS: Record<string, string> = {
  customer_approval: 'Waiting for customer approval',
  customer_other: 'Customer request / other customer delay',
  material: 'Material not available',
  machine: 'Machine / equipment problem',
  weather: 'Weather / site not ready',
  staff: 'Staff availability',
  other: 'Other',
}
export type DelayReason = string

export interface OrderEvent {
  id: string
  order_id: string
  actor_id: string | null
  actor_name: string
  kind: EventKind
  from_status: OrderStatus | null
  to_status: OrderStatus | null
  delay_reason: DelayReason | null
  reason_list?: 'revision_reason' | 'cancel_reason' | null
  reason_code?: string | null
  responsible_user_id?: string | null
  note: string
  created_at: string
}

export type FileKind = 'artwork' | 'approval' | 'photo'

export interface OrderFile {
  id: string
  order_id: string
  kind: FileKind
  name: string
  storage_path: string
  approved_at: string | null
  uploaded_by: string
  created_at: string
}

export interface InstallationDetails {
  order_id: string
  site_name?: string
  site_address: string
  contact_name: string
  contact_phone: string
  scheduled_at: string | null
  notes: string
  /** Phase 3: approved site location for installation check-in (Admin / Owner set it). */
  site_lat?: number | null
  site_lng?: number | null
  site_radius_m?: number
}

export type Priority = 'normal' | 'urgent'

export interface Order {
  id: string
  order_no: string
  customer_id: string | null
  customer_name: string
  title: string
  status: OrderStatus
  held_from_status: OrderStatus | null
  needs_design: boolean
  needs_installation: boolean
  deadline: string | null
  /** Deadline when the order was created. Never changes (0011). */
  original_deadline?: string | null
  complexity?: string | null
  priority: Priority
  notes: string
  created_by: string
  created_at: string
  updated_at: string
}

export interface OrderSummary extends Order {
  assignees: Assignment[]
}

export interface OrderDetail extends OrderSummary {
  customer: Customer | null // null when the user may not read customer contact details
  items: OrderItem[]
  pricing: OrderPricing | null // null when the user may not see prices
  events: OrderEvent[]
  files: OrderFile[]
  installation: InstallationDetails | null
  steps: OrderStep[]
  deadline_changes: DeadlineChange[]
  delays: OrderDelay[]
  issues: WorkIssue[]
  assignment_history: AssignmentHistory[]
}

export interface ProductionStep {
  key: string
  label: string
  sort: number
  active: boolean
}

export interface OrderStep {
  step: string
  label: string
  sort: number
  done_at: string | null
  done_by: string | null
  started_at?: string | null
  started_by?: string | null
}

// ---------- Digital Job Board ----------
export type DisplayName = 'office' | 'workshop'

export interface DisplaySettings {
  display: DisplayName
  enabled: boolean
  sections: string[]
  rotation_seconds: number
  show_completed: boolean
  install_days: number
  show_customer_name: boolean
}

export interface DisplayDevice {
  id: string
  display: DisplayName
  name: string
  created_at: string
  paired_at: string | null
  last_seen_at: string | null
  revoked_at: string | null
  pairing_expires_at: string | null
}

/** One order as a TV receives it. Built on the server from a fixed list of safe fields only. */
export interface DisplayOrder {
  id: string
  order_no: string
  customer_name: string | null
  title: string
  status: OrderStatus
  needs_design: boolean
  needs_installation: boolean
  deadline: string | null
  priority: Priority
  items: {
    product_category: string
    product: string
    quantity: number
    unit: string
    width: number | null
    height: number | null
    size_unit: SizeUnit | null
    material: string
    specs: string
  }[]
  assignees: { job_type: JobType; name: string }[]
  events: { kind: 'created' | 'status' | 'design_started'; from: OrderStatus | null; to: OrderStatus | null; at: string }[]
  steps: { key: string; label: string; done_at: string | null }[]
  installation: { site_name: string; site_address: string; scheduled_at: string | null } | null
}

export interface DisplayFeed {
  display: DisplayName
  version: number
  generated_at: string
  settings: Omit<DisplaySettings, 'display'>
  production_steps: { key: string; label: string }[]
  orders: DisplayOrder[]
}

export interface NewOrderInput {
  customer_id: string | null
  new_customer?: { name: string; phone: string; company: string }
  title: string
  needs_design: boolean
  needs_installation: boolean
  deadline: string | null
  priority: Priority
  complexity?: string | null
  notes: string
  items: Omit<OrderItem, 'id' | 'order_id'>[]
}

export interface NewUserInput {
  email: string
  password: string
  full_name: string
  phone: string
  role: Role
  department: string
  job_title: string
}

// ---------- Data integrity (migration 0011) ----------
export type LookupList = 'deadline_reason' | 'revision_reason' | 'cancel_reason' | 'delay_cause' | 'issue_type' | 'complexity' | 'product_category'
export const LOOKUP_LIST_LABELS: Record<LookupList, string> = {
  deadline_reason: 'Reasons for changing a deadline',
  revision_reason: 'Reasons for sending design back',
  cancel_reason: 'Reasons for cancelling an order',
  delay_cause: 'Causes of delay',
  issue_type: 'Work issue types',
  complexity: 'Job complexity levels',
  product_category: 'Product categories',
}

export interface LookupOption {
  list: LookupList
  key: string
  label: string
  sort: number
  active: boolean
  /** deadline_reason: excuses_staff; revision_reason: counts_against_staff; delay_cause: party */
  attrs: Record<string, unknown>
}

export interface DeadlineChange {
  id: string
  order_id: string
  old_deadline: string | null
  new_deadline: string | null
  reason: string
  note: string
  changed_by: string | null
  changed_at: string
}

export interface AssignmentHistory {
  id: string
  order_id: string
  user_id: string
  job_type: JobType
  assigned_at: string
  assigned_by: string | null
  removed_at: string | null
  removed_by: string | null
}

export type DelayStage = 'design' | 'customer_approval' | 'production' | 'installation' | 'collection' | 'other'
export const DELAY_STAGES: Record<DelayStage, string> = {
  design: 'Design', customer_approval: 'Customer approval', production: 'Production', installation: 'Installation', collection: 'Collection', other: 'Other',
}
export type Decision = 'pending' | 'confirmed' | 'rejected'

export interface OrderDelay {
  id: string
  order_id: string
  stage: DelayStage
  cause: string
  responsible_user_id: string | null
  started_at: string
  ended_at: string | null
  note: string
  logged_by: string | null
  logged_at: string
  status: Decision
  decided_by: string | null
  decided_at: string | null
  decision_note: string
}

export interface DelayInput {
  reason: string
  note: string
  stage?: DelayStage
  started_at?: string | null
  ended_at?: string | null
  responsible_user_id?: string | null
}

export interface WorkIssue {
  id: string
  order_id: string
  stage: 'design' | 'production' | 'installation' | 'collection' | 'other'
  issue_type: string
  description: string
  responsible_user_id: string | null
  material_id: string | null
  quantity: number | null
  recorded_by: string | null
  recorded_at: string
  status: Decision
  decided_by: string | null
  decided_at: string | null
  decision_note: string
}

export interface WorkIssueInput {
  order_id: string
  issue_type: string
  description: string
  stage?: WorkIssue['stage']
  responsible_user_id?: string | null
  material_id?: string | null
  quantity?: number | null
}

export interface StatusReason {
  reason?: string | null
  responsible_user_id?: string | null
}
