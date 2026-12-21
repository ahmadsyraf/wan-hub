// Order workflow (master prompt section 5).
// New Order → Design → Awaiting Customer Approval → Approved → Production →
// Installation (if applicable) or Ready for Collection → Completed.
// on_hold and cancelled are a suggestion from the plan, not from the brief.
// The same rules are enforced in the database by change_order_status().

import { can, type Level, type Module, type PermissionMap } from './permissions'
import type { Assignment, JobType, Order } from './types'

export const STATUSES = [
  'new',
  'design',
  'awaiting_approval',
  'approved',
  'production',
  'installation',
  'ready_for_collection',
  'completed',
  'on_hold',
  'cancelled',
] as const
export type OrderStatus = (typeof STATUSES)[number]

export const STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'New Order',
  design: 'Design',
  awaiting_approval: 'Awaiting Customer Approval',
  approved: 'Approved',
  production: 'Production',
  installation: 'Installation',
  ready_for_collection: 'Ready for Collection',
  completed: 'Completed',
  on_hold: 'On Hold',
  cancelled: 'Cancelled',
}

export const CLOSED_STATUSES: OrderStatus[] = ['completed', 'cancelled']
export const isOpen = (s: OrderStatus) => !CLOSED_STATUSES.includes(s)

export interface Transition {
  from: OrderStatus
  to: OrderStatus
  label: string
  module: Module
  min: Level
  /** If the user only has "use" level, they must be assigned to this job type. */
  assignedJob?: JobType
  when?: (o: Pick<Order, 'needs_design' | 'needs_installation'>) => boolean
  noteRequired?: boolean
  noteHint?: string
}

export const TRANSITIONS: Transition[] = [
  { from: 'new', to: 'design', label: 'Send to Design', module: 'design', min: 'manage', when: (o) => o.needs_design },
  { from: 'new', to: 'production', label: 'Send to Production', module: 'orders', min: 'manage', when: (o) => !o.needs_design },
  { from: 'design', to: 'awaiting_approval', label: 'Sent to customer for approval', module: 'design', min: 'manage' },
  {
    from: 'awaiting_approval',
    to: 'approved',
    label: 'Customer approved',
    module: 'design',
    min: 'manage',
    noteRequired: true,
    noteHint: 'Approval proof: who approved, how (WhatsApp, email, in person)',
  },
  {
    from: 'awaiting_approval',
    to: 'design',
    label: 'Customer asked for changes',
    module: 'design',
    min: 'manage',
    noteRequired: true,
    noteHint: 'What does the customer want changed?',
  },
  { from: 'approved', to: 'production', label: 'Start production', module: 'production', min: 'use', assignedJob: 'production' },
  {
    from: 'production',
    to: 'installation',
    label: 'Production done → Installation',
    module: 'production',
    min: 'use',
    assignedJob: 'production',
    when: (o) => o.needs_installation,
  },
  {
    from: 'production',
    to: 'ready_for_collection',
    label: 'Production done → Ready for collection',
    module: 'production',
    min: 'use',
    assignedJob: 'production',
    when: (o) => !o.needs_installation,
  },
  { from: 'installation', to: 'completed', label: 'Installation done', module: 'installation', min: 'use', assignedJob: 'installation' },
  { from: 'ready_for_collection', to: 'completed', label: 'Customer collected', module: 'orders', min: 'manage' },
]

/** Put on hold / cancel / resume: managers only, reason required. */
export const canManageOrders = (perms: PermissionMap) => can(perms, 'orders', 'manage')

export function allowedTransitions(
  order: Pick<Order, 'status' | 'needs_design' | 'needs_installation' | 'held_from_status'>,
  perms: PermissionMap,
  userId: string,
  assignments: Assignment[],
): Transition[] {
  const out: Transition[] = []
  for (const t of TRANSITIONS) {
    if (t.from !== order.status) continue
    if (t.when && !t.when(order)) continue
    if (!can(perms, t.module, t.min)) continue
    if (t.assignedJob && !can(perms, t.module, 'manage')) {
      const assigned = assignments.some((a) => a.user_id === userId && a.job_type === t.assignedJob)
      if (!assigned) continue
    }
    out.push(t)
  }
  if (canManageOrders(perms)) {
    if (order.status === 'on_hold' && order.held_from_status) {
      out.push({ from: 'on_hold', to: order.held_from_status, label: 'Resume', module: 'orders', min: 'manage' })
    }
    if (isOpen(order.status) && order.status !== 'on_hold') {
      out.push({ from: order.status, to: 'on_hold', label: 'Put on hold', module: 'orders', min: 'manage', noteRequired: true, noteHint: 'Reason for hold' })
    }
    if (isOpen(order.status)) {
      out.push({ from: order.status, to: 'cancelled', label: 'Cancel order', module: 'orders', min: 'manage', noteRequired: true, noteHint: 'Reason for cancelling' })
    }
  }
  return out
}

export function isOverdue(o: Pick<Order, 'deadline' | 'status'>, now = new Date()): boolean {
  return !!o.deadline && isOpen(o.status) && new Date(o.deadline).getTime() < now.getTime()
}

/** Which statuses each Orders sub-menu shows. */
export const QUEUES: Record<string, { label: string; statuses: OrderStatus[] }> = {
  all: { label: 'All Orders', statuses: STATUSES.filter((s) => isOpen(s)) },
  design: { label: 'Design', statuses: ['new', 'design', 'awaiting_approval'] },
  production: { label: 'Production', statuses: ['approved', 'production'] },
  installation: { label: 'Installation', statuses: ['installation'] },
  collection: { label: 'Ready for Collection', statuses: ['ready_for_collection'] },
  completed: { label: 'Completed Orders', statuses: ['completed', 'cancelled'] },
}
