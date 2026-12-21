// DEMO copy of the data-integrity rules in migration 0011 (reason lists, deadline history, assignment history,
// delays with confirmation, step history, work issues). MOCK data in the browser only; SQL is the real thing.

import { can } from '../lib/permissions'
import { DEFAULT_LOOKUPS } from '../lib/lookups'
import type { AssignmentHistory, DeadlineChange, LookupOption, OrderDelay, WorkIssue } from '../lib/types'
import { keyFromLabel } from '../lib/lookups'
import { ApiError, type IntegrityApi } from './contract'
import type { DemoApi, DemoDb } from './demo'

export interface StepEvent {
  id: string
  order_id: string
  step: string
  action: 'started' | 'done' | 'undone'
  actor_id: string | null
  at: string
}

export interface IntegrityTables {
  lookups: LookupOption[]
  deadline_changes: DeadlineChange[]
  assignment_history: AssignmentHistory[]
  delays: OrderDelay[]
  issues: WorkIssue[]
  step_events: StepEvent[]
}

const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

export const lookupActive = (db: Pick<DemoDb, 'lookups'>, list: LookupOption['list'], key: string | null | undefined) =>
  !!key && db.lookups.some((o) => o.list === list && o.key === key && o.active)
export const lookupLabel = (db: Pick<DemoDb, 'lookups'>, list: LookupOption['list'], key: string) => db.lookups.find((o) => o.list === list && o.key === key)?.label ?? key

/** Adds the 0011 tables to older demo data, like the migration does for a live database. */
export function upgradeIntegrity(db: DemoDb): void {
  if (db.lookups?.length) return
  db.lookups = clone(DEFAULT_LOOKUPS)
  db.deadline_changes = []
  db.delays = []
  db.issues = []
  db.step_events = []
  for (const o of db.orders) if (o.original_deadline === undefined) o.original_deadline = o.deadline
  db.assignment_history = db.assignments.map((a) => {
    const first = db.events.filter((e) => e.order_id === a.order_id && e.kind === 'assignment').map((e) => e.created_at).sort()[0]
    const o = db.orders.find((x) => x.id === a.order_id)
    return { id: uid(), order_id: a.order_id, user_id: a.user_id, job_type: a.job_type, assigned_at: first ?? o?.created_at ?? now(), assigned_by: null, removed_at: null, removed_by: null }
  })
  for (const st of db.order_steps) if (st.done_at) db.step_events.push({ id: uid(), order_id: st.order_id, step: st.step, action: 'done', actor_id: st.done_by, at: st.done_at })
  for (const e of db.events.filter((x) => x.kind === 'delay' && x.delay_reason))
    db.delays.push({
      id: uid(), order_id: e.order_id, stage: 'other', cause: e.delay_reason!, responsible_user_id: null, started_at: e.created_at, ended_at: null,
      note: e.note || '(no details)', logged_by: e.actor_id, logged_at: e.created_at, status: 'pending', decided_by: null, decided_at: null, decision_note: '',
    })
}

export const demoIntegrity: IntegrityApi & ThisType<DemoApi> = {
  async listLookups(this: DemoApi) {
    const { db } = this.ctx()
    return clone(db.lookups).sort((a, b) => a.list.localeCompare(b.list) || a.sort - b.sort)
  },

  async saveLookup(this: DemoApi, o) {
    const { db, me } = this.ctx()
    this.requireOwner(me)
    if (!o.label.trim()) throw new ApiError('A name is required')
    const ex = o.key ? db.lookups.find((x) => x.list === o.list && x.key === o.key) : undefined
    if (o.key && !ex) throw new ApiError('List entry not found')
    const before = ex ? clone(ex) : null
    let key = o.key ?? ''
    if (ex) {
      ex.label = o.label.trim()
      if (o.sort !== undefined) ex.sort = o.sort
      if (o.active !== undefined) ex.active = o.active
      if (o.attrs) ex.attrs = o.attrs
    } else {
      key = keyFromLabel(o.label, db.lookups.filter((x) => x.list === o.list).map((x) => x.key))
      const sorts = db.lookups.filter((x) => x.list === o.list && x.sort < 999).map((x) => x.sort)
      db.lookups.push({ list: o.list, key, label: o.label.trim(), sort: o.sort ?? Math.max(0, ...sorts) + 10, active: o.active ?? true, attrs: o.attrs ?? {} })
    }
    this.audit(db, me, ex ? 'UPDATE' : 'INSERT', 'lookup_options', `${o.list}/${key}`, before, db.lookups.find((x) => x.list === o.list && x.key === key))
    this.save(db)
    return key
  },

  async setDeadline(this: DemoApi, orderId, deadline, reason, note) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, orderId)
    if (!(can(perms, 'orders', 'manage') || (can(perms, 'orders', 'use') && o.created_by === me.id && o.status === 'new'))) throw new ApiError('You cannot edit this order')
    if (!isClosedFree(o.status)) throw new ApiError('Order is closed: the deadline can no longer change')
    if (deadline === o.deadline) throw new ApiError('The deadline has not changed')
    let r = reason?.trim() || null
    if (o.deadline === null && !r) r = 'first_set'
    if (!r || (r === 'first_set' && o.deadline !== null)) throw new ApiError('Choose a reason for changing the deadline')
    if (!lookupActive(db, 'deadline_reason', r)) throw new ApiError('Unknown reason')
    if (r === 'other' && !note.trim()) throw new ApiError('Please explain the reason in the note')
    const before = clone(o)
    db.deadline_changes.push({ id: uid(), order_id: orderId, old_deadline: o.deadline, new_deadline: deadline, reason: r, note: note.trim(), changed_by: me.id, changed_at: now() })
    o.deadline = deadline
    o.original_deadline = o.original_deadline ?? deadline
    this.touch(o)
    const fmt = (v: string | null) => (v ? new Date(v).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short' }) : 'none')
    this.event(db, me, orderId, { kind: 'update', note: `Deadline ${fmt(before.deadline)} → ${fmt(deadline)}: ${lookupLabel(db, 'deadline_reason', r)}${note.trim() ? ` (${note.trim()})` : ''}` })
    this.audit(db, me, 'UPDATE', 'orders', orderId, before, o)
    this.save(db)
  },

  async decideDelay(this: DemoApi, delayId, confirm, note) {
    const { db, me, perms } = this.ctx()
    const d = db.delays.find((x) => x.id === delayId)
    if (!d) throw new ApiError('Delay not found')
    const o = this.getVisible(db, me, perms, d.order_id)
    if (!can(perms, 'orders', 'manage')) throw new ApiError('Only the Owner or an Admin can confirm delays')
    if (d.status !== 'pending') throw new ApiError('This delay has already been decided')
    if (!confirm && !note.trim()) throw new ApiError('Give a reason for rejecting')
    const before = clone(d)
    Object.assign(d, { status: confirm ? 'confirmed' : 'rejected', decided_by: me.id, decided_at: now(), decision_note: note.trim() })
    this.event(db, me, o.id, { kind: 'note', note: `Delay (${lookupLabel(db, 'delay_cause', d.cause)}) ${confirm ? 'confirmed' : 'rejected'}${note.trim() ? `: ${note.trim()}` : ''}` })
    this.audit(db, me, 'UPDATE', 'order_delays', d.id, before, d)
    this.save(db)
  },

  async endDelay(this: DemoApi, delayId) {
    const { db, me, perms } = this.ctx()
    const d = db.delays.find((x) => x.id === delayId)
    if (!d) throw new ApiError('Delay not found')
    this.getVisible(db, me, perms, d.order_id)
    if (!(d.logged_by === me.id || can(perms, 'orders', 'manage'))) throw new ApiError('Only the person who reported it, the Owner or an Admin can end this delay')
    if (d.ended_at) throw new ApiError('This delay already has an end time')
    const before = clone(d)
    d.ended_at = now()
    this.audit(db, me, 'UPDATE', 'order_delays', d.id, before, d)
    this.save(db)
  },

  async startStep(this: DemoApi, orderId, stepKey) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, orderId)
    const assigned = db.assignments.some((a) => a.order_id === orderId && a.user_id === me.id && a.job_type === 'production')
    if (!can(perms, 'production', 'manage') && !(can(perms, 'production', 'use') && assigned)) throw new ApiError('Only staff assigned to production can update steps')
    if (o.status !== 'production') throw new ApiError('Start production first')
    const st = db.order_steps.find((x) => x.order_id === orderId && x.step === stepKey)
    if (!st) throw new ApiError('This step is not part of the job')
    if (st.done_at) throw new ApiError('This step is already done')
    if (st.started_at) throw new ApiError('This step has already started')
    const before = clone(st)
    st.started_at = now()
    st.started_by = me.id
    db.step_events.push({ id: uid(), order_id: orderId, step: stepKey, action: 'started', actor_id: me.id, at: now() })
    this.event(db, me, orderId, { kind: 'step', note: `${db.production_steps.find((p) => p.key === stepKey)?.label ?? stepKey} started` })
    this.audit(db, me, 'UPDATE', 'order_production_steps', `${orderId}/${stepKey}`, before, st)
    this.touch(o)
    this.save(db)
  },

  async recordIssue(this: DemoApi, input) {
    const { db, me, perms } = this.ctx()
    const o = this.getVisible(db, me, perms, input.order_id)
    if (!lookupActive(db, 'issue_type', input.issue_type)) throw new ApiError('Choose the type of issue')
    if (!input.description.trim()) throw new ApiError('Please describe the issue')
    if (input.responsible_user_id && !db.users.some((u) => u.id === input.responsible_user_id)) throw new ApiError('Unknown staff member')
    if (input.issue_type === 'wastage' && (!input.material_id || !input.quantity)) throw new ApiError('For wastage, choose the material and quantity')
    const mgr = can(perms, 'orders', 'manage')
    const w: WorkIssue = {
      id: uid(), order_id: o.id, stage: input.stage ?? (({ design: 'design', awaiting_approval: 'design', installation: 'installation', ready_for_collection: 'collection', production: 'production', approved: 'production' } as Record<string, WorkIssue['stage']>)[o.status] ?? 'other'),
      issue_type: input.issue_type, description: input.description.trim(), responsible_user_id: input.responsible_user_id ?? null, material_id: input.material_id ?? null,
      quantity: input.quantity ?? null, recorded_by: me.id, recorded_at: now(), status: mgr ? 'confirmed' : 'pending', decided_by: mgr ? me.id : null, decided_at: mgr ? now() : null, decision_note: '',
    }
    db.issues.push(w)
    this.event(db, me, o.id, { kind: 'issue', note: `Work issue recorded: ${lookupLabel(db, 'issue_type', w.issue_type)}` })
    this.audit(db, me, 'INSERT', 'work_issues', w.id, null, w)
    this.touch(o)
    this.save(db)
    return w.id
  },

  async decideIssue(this: DemoApi, issueId, confirm, note) {
    const { db, me, perms } = this.ctx()
    const w = db.issues.find((x) => x.id === issueId)
    if (!w) throw new ApiError('Issue not found')
    this.getVisible(db, me, perms, w.order_id)
    if (!can(perms, 'orders', 'manage')) throw new ApiError('Only the Owner or an Admin can confirm work issues')
    if (w.status !== 'pending') throw new ApiError('This issue has already been decided')
    if (!confirm && !note.trim()) throw new ApiError('Give a reason for rejecting')
    const before = clone(w)
    Object.assign(w, { status: confirm ? 'confirmed' : 'rejected', decided_by: me.id, decided_at: now(), decision_note: note.trim() })
    this.audit(db, me, 'UPDATE', 'work_issues', w.id, before, w)
    this.save(db)
  },
}

function isClosedFree(status: string) {
  return status !== 'completed' && status !== 'cancelled'
}
