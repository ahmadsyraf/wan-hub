// Supabase backend for the data-integrity features (migration 0011). Rules are enforced in SQL.
// Not yet run against a live Supabase project; test on staging first.

import type { LookupOption } from '../lib/types'
import { ApiError, type IntegrityApi } from './contract'
import type { SupabaseApi } from './supabase'

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message)
  return res.data
}

export const supabaseIntegrity: IntegrityApi & ThisType<SupabaseApi> = {
  async listLookups(this: SupabaseApi) {
    return check(await this.sb.from('lookup_options').select('*').order('list').order('sort')) as LookupOption[]
  },
  async saveLookup(this: SupabaseApi, o) {
    return check(
      await this.sb.rpc('save_lookup_option', { p_list: o.list, p_key: o.key ?? null, p_label: o.label, p_sort: o.sort ?? null, p_active: o.active ?? true, p_attrs: o.attrs ?? null }),
    ) as string
  },
  async setDeadline(this: SupabaseApi, orderId, deadline, reason, note) {
    check(await this.sb.rpc('set_order_deadline', { p_order: orderId, p_deadline: deadline, p_reason: reason, p_note: note }))
  },
  async decideDelay(this: SupabaseApi, delayId, confirm, note) {
    check(await this.sb.rpc('decide_order_delay', { p_id: delayId, p_confirm: confirm, p_note: note }))
  },
  async endDelay(this: SupabaseApi, delayId) {
    check(await this.sb.rpc('end_order_delay', { p_id: delayId }))
  },
  async startStep(this: SupabaseApi, orderId, stepKey) {
    check(await this.sb.rpc('start_step', { p_order: orderId, p_step: stepKey }))
  },
  async recordIssue(this: SupabaseApi, input) {
    return check(await this.sb.rpc('record_work_issue', { p: input })) as string
  },
  async decideIssue(this: SupabaseApi, issueId, confirm, note) {
    check(await this.sb.rpc('decide_work_issue', { p_id: issueId, p_confirm: confirm, p_note: note }))
  },
}
