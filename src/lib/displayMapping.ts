// Digital Job Board: how existing order data maps to TV sections.
// Every section is a filter on existing statuses; nothing here creates a status.
// Shared by the TV pages, the demo backend and the tests.

import type { DisplayFeed, DisplayOrder } from './types'
import { isOpen, isOverdue } from './workflow'

const KL_OFFSET = 8 * 3600_000 // Malaysia, no daylight saving
export function klDayStart(now = new Date()): Date {
  const kl = new Date(now.getTime() + KL_OFFSET)
  kl.setUTCHours(0, 0, 0, 0)
  return new Date(kl.getTime() - KL_OFFSET)
}
const DAY = 24 * 3600_000

// ---------- Office ----------

export const OFFICE_SECTIONS = [
  { key: 'new', label: 'New Orders' },
  { key: 'pending_design', label: 'Pending Design' },
  { key: 'designing', label: 'Designing' },
  { key: 'awaiting_approval', label: 'Awaiting Customer Approval' },
  { key: 'ready_for_production', label: 'Ready for Production' },
  { key: 'ready_for_collection', label: 'Ready for Collection' },
] as const
export type OfficeSection = (typeof OFFICE_SECTIONS)[number]['key']

/** When the order last entered Design (status change into design). */
function enteredDesignAt(o: DisplayOrder): string | null {
  let at: string | null = null
  for (const e of o.events) if (e.kind === 'status' && e.to === 'design') at = e.at
  return at
}

/** D1: design counts as started if "Start design" was recorded after the order last entered Design. */
export function designStarted(o: DisplayOrder): boolean {
  const since = enteredDesignAt(o)
  return o.events.some((e) => e.kind === 'design_started' && (!since || e.at >= since))
}

/** Sent back to design by the customer at least once. */
export function isRevision(o: DisplayOrder): boolean {
  return o.events.some((e) => e.kind === 'status' && e.from === 'awaiting_approval' && e.to === 'design')
}

const stepsDone = (o: DisplayOrder) => o.steps.filter((s) => s.done_at).length

export function officeSection(o: DisplayOrder): OfficeSection | null {
  switch (o.status) {
    case 'new':
      return 'new'
    case 'design':
      return designStarted(o) ? 'designing' : 'pending_design'
    case 'awaiting_approval':
      return 'awaiting_approval'
    case 'approved':
      return 'ready_for_production'
    case 'production':
      return o.steps.length > 0 && stepsDone(o) === 0 ? 'ready_for_production' : null
    case 'ready_for_collection':
      return 'ready_for_collection'
    default:
      return null
  }
}

export function designStatus(o: DisplayOrder): string {
  if (!o.needs_design) return 'No design'
  if (o.status === 'new') return 'Not started'
  if (o.status === 'design') return designStarted(o) ? (isRevision(o) ? 'Revision' : 'In progress') : isRevision(o) ? 'Revision to start' : 'Not started'
  return 'Done'
}

/** Time since the order entered Awaiting Customer Approval (ms), or null. */
export function awaitingSince(o: DisplayOrder): number | null {
  if (o.status !== 'awaiting_approval') return null
  let at: string | null = null
  for (const e of o.events) if (e.kind === 'status' && e.to === 'awaiting_approval') at = e.at
  return at ? Date.now() - new Date(at).getTime() : null
}

export function approvalStatus(o: DisplayOrder): string {
  if (!o.needs_design) return '–'
  if (o.status === 'awaiting_approval') {
    const ms = awaitingSince(o) ?? 0
    const d = Math.floor(ms / DAY)
    return d >= 1 ? `Waiting ${d} day${d > 1 ? 's' : ''}` : 'Waiting today'
  }
  if (o.status === 'design' && isRevision(o)) return 'Changes requested'
  if (['new', 'design'].includes(o.status)) return 'Not sent'
  return 'Approved'
}

export function officeBoard(feed: DisplayFeed, now = new Date()) {
  const open = feed.orders.filter((o) => isOpen(o.status))
  const bySection = new Map<OfficeSection, DisplayOrder[]>()
  for (const s of OFFICE_SECTIONS) bySection.set(s.key, [])
  for (const o of feed.orders) {
    const s = officeSection(o)
    if (s) bySection.get(s)!.push(o)
  }
  for (const list of bySection.values()) list.sort(urgencySort(now))
  const count = (k: OfficeSection) => bySection.get(k)!.length
  return {
    summary: [
      { label: 'Active Orders', value: open.length },
      { label: 'Pending Design', value: count('pending_design') },
      { label: 'Design in Progress', value: count('designing') },
      { label: 'Awaiting Approval', value: count('awaiting_approval'), tone: 'yellow' as const },
      { label: 'Ready for Production', value: count('ready_for_production') },
      { label: 'Ready for Collection', value: count('ready_for_collection'), tone: 'green' as const },
      { label: 'Overdue', value: open.filter((o) => isOverdue(o, now)).length, tone: 'red' as const },
    ],
    sections: OFFICE_SECTIONS.filter((s) => feed.settings.sections.includes(s.key)).map((s) => ({ ...s, orders: bySection.get(s.key)! })),
  }
}

/** One row per order for the Office schedule table: the shown sections, most urgent first. */
export function officeRows(feed: DisplayFeed, now = new Date()) {
  return officeBoard(feed, now)
    .sections.flatMap((s) => s.orders.map((order) => ({ order, key: s.key, label: s.label })))
    .sort((a, b) => urgencySort(now)(a.order, b.order))
}

// ---------- Workshop ----------

export const WORKSHOP_SECTION_OPTIONS = [
  { key: 'ready_for_production', label: 'Ready for Production' },
  { key: 'steps', label: 'Jobs in progress (with current step)' },
  { key: 'production_completed', label: 'Production Completed (today)' },
  { key: 'installation', label: 'Installation schedule' },
] as const

/** Production finished at (production → installation / ready_for_collection), or null. */
export function productionDoneAt(o: DisplayOrder): string | null {
  let at: string | null = null
  for (const e of o.events) if (e.kind === 'status' && e.from === 'production' && (e.to === 'installation' || e.to === 'ready_for_collection')) at = e.at
  return at
}

function installationDoneAt(o: DisplayOrder): string | null {
  let at: string | null = null
  for (const e of o.events) if (e.kind === 'status' && e.from === 'installation' && e.to === 'completed') at = e.at
  return at
}

/** Column key for the Workshop board: 'ready_for_production', a step key, 'in_production', 'production_completed' or null. */
export function workshopColumn(o: DisplayOrder, now = new Date()): string | null {
  if (o.status === 'approved') return 'ready_for_production'
  if (o.status === 'production') {
    if (o.steps.length === 0) return 'in_production'
    if (stepsDone(o) === 0) return 'ready_for_production'
    const next = o.steps.find((s) => !s.done_at)
    return (next ?? o.steps[o.steps.length - 1]).key
  }
  const done = productionDoneAt(o)
  if (done && new Date(done) >= klDayStart(now)) return 'production_completed'
  return null
}

export type InstallState = 'waiting' | 'ready' | 'today' | 'late' | 'done' | 'unscheduled'
export const INSTALL_LABELS: Record<InstallState, string> = {
  waiting: 'Waiting for production',
  ready: 'Ready to install',
  today: 'Today',
  late: 'Late',
  done: 'Done',
  unscheduled: 'Not scheduled',
}

export function installState(o: DisplayOrder, now = new Date()): InstallState {
  if (o.status === 'completed') return 'done'
  const at = o.installation?.scheduled_at ? new Date(o.installation.scheduled_at) : null
  if (!at) return o.status === 'installation' ? 'unscheduled' : 'waiting'
  if (at < now) return 'late'
  if (at < new Date(klDayStart(now).getTime() + DAY)) return 'today'
  return o.status === 'installation' ? 'ready' : 'waiting'
}

export function installationSchedule(feed: DisplayFeed, now = new Date()) {
  const dayStart = klDayStart(now)
  const until = new Date(dayStart.getTime() + (feed.settings.install_days + 1) * DAY)
  return feed.orders
    .filter((o) => o.needs_installation && o.installation)
    .filter((o) => {
      if (o.status === 'completed') {
        const done = installationDoneAt(o)
        return feed.settings.show_completed && !!done && new Date(done) >= dayStart
      }
      if (!isOpen(o.status)) return false
      const at = o.installation!.scheduled_at
      if (!at) return o.status === 'installation'
      return new Date(at) < until // includes late ones (before today)
    })
    .map((o) => ({ order: o, state: installState(o, now) }))
    .sort((a, b) => {
      const rank: Record<InstallState, number> = { late: 0, today: 1, done: 2, ready: 3, waiting: 3, unscheduled: 4 }
      return rank[a.state] - rank[b.state] || (a.order.installation?.scheduled_at ?? '').localeCompare(b.order.installation?.scheduled_at ?? '')
    })
}

export function workshopBoard(feed: DisplayFeed, now = new Date()) {
  const cols = new Map<string, DisplayOrder[]>()
  for (const o of feed.orders) {
    const c = workshopColumn(o, now)
    if (!c) continue
    if (!cols.has(c)) cols.set(c, [])
    cols.get(c)!.push(o)
  }
  for (const list of cols.values()) list.sort(urgencySort(now))
  const show = (k: string) => feed.settings.sections.includes(k)
  const columns: { key: string; label: string; orders: DisplayOrder[] }[] = []
  if (show('ready_for_production')) columns.push({ key: 'ready_for_production', label: 'Ready for Production', orders: cols.get('ready_for_production') ?? [] })
  if (show('steps')) {
    if (cols.get('in_production')?.length) columns.push({ key: 'in_production', label: 'In Production', orders: cols.get('in_production')! })
    for (const s of feed.production_steps) columns.push({ key: s.key, label: s.label, orders: cols.get(s.key) ?? [] })
    // A job using a step that was later hidden still shows, under its own label.
    for (const [k, list] of cols) {
      if (['ready_for_production', 'in_production', 'production_completed'].includes(k) || feed.production_steps.some((s) => s.key === k)) continue
      columns.push({ key: k, label: list[0].steps.find((s) => s.key === k)?.label ?? k, orders: list })
    }
  }
  if (show('production_completed') && feed.settings.show_completed)
    columns.push({ key: 'production_completed', label: 'Production Completed', orders: cols.get('production_completed') ?? [] })

  const dayStart = klDayStart(now)
  const board = feed.orders.filter((o) => ['approved', 'production', 'installation'].includes(o.status))
  const completedToday =
    feed.orders.filter((o) => {
      const p = productionDoneAt(o)
      return p && new Date(p) >= dayStart
    }).length + feed.orders.filter((o) => {
      const i = installationDoneAt(o)
      return i && new Date(i) >= dayStart
    }).length
  return {
    summary: [
      { label: 'Production Queue', value: (cols.get('ready_for_production') ?? []).length },
      { label: 'In Progress', value: feed.orders.filter((o) => o.status === 'production' && (o.steps.length === 0 || stepsDone(o) > 0)).length },
      { label: 'Pending Installation', value: feed.orders.filter((o) => o.status === 'installation').length },
      { label: 'Completed Today', value: completedToday, tone: 'green' as const },
      { label: 'Urgent Jobs', value: board.filter((o) => o.priority === 'urgent').length, tone: 'orange' as const },
      { label: 'Overdue Jobs', value: board.filter((o) => isOverdue(o, now)).length, tone: 'red' as const },
    ],
    columns,
    /** One row per job for the Production Schedule table: same jobs as the columns, completed ones last. */
    production: columns
      .flatMap((c) => c.orders.map((order) => ({ order, key: c.key, label: c.label })))
      .sort((a, b) => Number(a.key === 'production_completed') - Number(b.key === 'production_completed') || urgencySort(now)(a.order, b.order)),
    installations: show('installation') ? installationSchedule(feed, now) : null,
  }
}

/** Overdue first, then urgent, then by deadline. */
export function urgencySort(now: Date) {
  return (a: DisplayOrder, b: DisplayOrder) => {
    const oa = isOverdue(a, now) ? 0 : 1
    const ob = isOverdue(b, now) ? 0 : 1
    if (oa !== ob) return oa - ob
    const ua = a.priority === 'urgent' ? 0 : 1
    const ub = b.priority === 'urgent' ? 0 : 1
    if (ua !== ub) return ua - ub
    return (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999')
  }
}

export function sizeText(i: DisplayOrder['items'][number]): string {
  if (i.width && i.height) return `${i.width} × ${i.height} ${i.size_unit ?? ''}`.trim()
  return ''
}

/** Office TV: the Workshop's production and installation rows, whatever the Office section settings are. */
export function officeWorkshopRows(feed: DisplayFeed, now = new Date()) {
  const b = workshopBoard({ ...feed, settings: { ...feed.settings, sections: ['ready_for_production', 'steps', 'production_completed', 'installation'] } }, now)
  return { production: b.production, installations: b.installations ?? [] }
}
