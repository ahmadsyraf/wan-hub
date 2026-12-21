import type { LookupList, LookupOption } from './types'

// Mirror of the starter entries in supabase/migrations/0011_data_integrity.sql. The Owner edits these lists in
// Settings › Lists; nothing here is a business rule. Keep both copies in step when a starter entry changes.
type Row = [LookupList, string, string, number, Record<string, unknown>?]
const rows: Row[] = [
  ['deadline_reason', 'first_set', 'Deadline set for the first time', 0, { excuses_staff: true }],
  ['deadline_reason', 'customer_request', 'Customer asked for a different date', 10, { excuses_staff: true }],
  ['deadline_reason', 'customer_late_approval', 'Customer approved late', 20, { excuses_staff: true }],
  ['deadline_reason', 'customer_late_content', 'Customer sent content or details late', 30, { excuses_staff: true }],
  ['deadline_reason', 'customer_change', 'Customer changed the job', 40, { excuses_staff: true }],
  ['deadline_reason', 'material_shortage', 'Material shortage', 50, { excuses_staff: true }],
  ['deadline_reason', 'supplier_delay', 'Supplier delay', 60, { excuses_staff: true }],
  ['deadline_reason', 'equipment', 'Equipment breakdown', 70, { excuses_staff: true }],
  ['deadline_reason', 'management_priority', 'Management rescheduled or reprioritised', 80, { excuses_staff: true }],
  ['deadline_reason', 'staff_leave', 'Approved staff leave', 90, { excuses_staff: true }],
  ['deadline_reason', 'weather_site', 'Weather or site conditions', 100, { excuses_staff: true }],
  ['deadline_reason', 'entry_mistake', 'Correcting a typing mistake', 110, { excuses_staff: true }],
  ['deadline_reason', 'staff_behind', 'Work is behind schedule (staff)', 120, { excuses_staff: false }],
  ['deadline_reason', 'other', 'Other (explain in the note)', 999, { excuses_staff: false }],

  ['revision_reason', 'customer_change', 'Customer changed their mind or added changes', 10, { counts_against_staff: false }],
  ['revision_reason', 'designer_error', 'Designer mistake (spelling, size, colour, missed instruction)', 20, { counts_against_staff: true }],
  ['revision_reason', 'unclear_brief', 'Brief was unclear or incomplete', 30, { counts_against_staff: false }],
  ['revision_reason', 'internal_request', 'Owner or Admin asked for changes', 40, { counts_against_staff: false }],

  ['cancel_reason', 'customer_cancelled', 'Customer cancelled', 10],
  ['cancel_reason', 'customer_no_response', 'Customer stopped responding', 20],
  ['cancel_reason', 'price_not_agreed', 'Price not agreed', 30],
  ['cancel_reason', 'cannot_produce', 'We cannot do this job', 40],
  ['cancel_reason', 'duplicate', 'Duplicate or wrong order', 50],
  ['cancel_reason', 'other', 'Other (explain in the note)', 999],

  ['delay_cause', 'customer_approval', 'Waiting for customer approval', 10, { party: 'customer' }],
  ['delay_cause', 'customer_change', 'Customer asked for changes', 15, { party: 'customer' }],
  ['delay_cause', 'customer_other', 'Other customer delay (late content, payment, site access)', 20, { party: 'customer' }],
  ['delay_cause', 'material', 'Material shortage', 30, { party: 'company' }],
  ['delay_cause', 'supplier', 'Supplier delay', 35, { party: 'supplier' }],
  ['delay_cause', 'machine', 'Equipment breakdown', 40, { party: 'company' }],
  ['delay_cause', 'management', 'Management scheduling decision', 45, { party: 'company' }],
  ['delay_cause', 'approved_leave', 'Approved staff leave', 50, { party: 'company' }],
  ['delay_cause', 'weather', 'Weather or site conditions', 55, { party: 'external' }],
  ['delay_cause', 'staff', 'Staff (work behind schedule)', 60, { party: 'employee' }],
  ['delay_cause', 'other', 'Other external factor', 999, { party: 'other' }],

  ['issue_type', 'qc_fail', 'Quality check failed', 10],
  ['issue_type', 'rework', 'Rework needed', 20],
  ['issue_type', 'production_error', 'Production error', 30],
  ['issue_type', 'installation_issue', 'Installation issue', 40],
  ['issue_type', 'wastage', 'Material wastage', 50],
  ['issue_type', 'safety_sop', 'Safety or SOP breach', 60],
  ['issue_type', 'customer_complaint', 'Customer complaint', 70],

  ['complexity', 'simple', 'Simple', 10],
  ['complexity', 'standard', 'Standard', 20],
  ['complexity', 'complex', 'Complex', 30],

  ['product_category', 'banner', 'Banner', 10],
  ['product_category', 'sticker', 'Sticker', 20],
  ['product_category', 'board', 'Board', 30],
  ['product_category', 'signboard', 'Signboard', 40],
  ['product_category', 'other', 'Other', 999],
]

export const DEFAULT_LOOKUPS: LookupOption[] = rows.map(([list, key, label, sort, attrs]) => ({ list, key, label, sort, active: true, attrs: attrs ?? {} }))

export const labelOf = (opts: LookupOption[], list: LookupList, key: string | null | undefined) =>
  key ? (opts.find((o) => o.list === list && o.key === key)?.label ?? key) : ''

export const activeOf = (opts: LookupOption[], list: LookupList) => opts.filter((o) => o.list === list && o.active).sort((a, b) => a.sort - b.sort)

/** Key for a new list entry typed by the Owner, mirroring save_lookup_option() in SQL. */
export function keyFromLabel(label: string, taken: string[]): string {
  let k = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  if (k === '' || !/^[a-z]/.test(k)) k = `item_${k}`
  if (taken.includes(k)) k = `${k}_${taken.length + 1}`
  return k
}
