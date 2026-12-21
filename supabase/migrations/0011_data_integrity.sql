-- WAN ADVERTISING HUB: data integrity for future performance reviews (approved by the Owner on 21 Dec 2026,
-- audit report section E, "luluskan semua sekali"). Additive only: no table or column is dropped or renamed.
--
--  E1 Deadline history: original deadline kept; every change needs a reason (order_deadline_changes).
--  E2 Assignment history: removing someone ends their row, it is never deleted (order_assignment_history).
--  E3 Delays: stage, cause, responsible party/person, start and end; customer and external delays count in the
--     work record only after the Owner or an Admin confirms them (order_delays).
--  E4 Reason codes on design revisions and cancellations (order_events.reason_code, responsible_user_id).
--  E5 Production step history with start time (order_step_events, order_production_steps.started_at).
--  E6 Work issues: QC fail, rework, production error, installation issue, wastage, safety/SOP, complaint (work_issues).
--  E7 Job complexity and an Owner-editable product category list.
--  E8 Protect history: audit log append-only, HR rows never cascade-deleted, no self-assignment by non-managers,
--     no assignment changes on closed orders, touch_order() no longer callable from the browser.
--
-- Every list (reasons, causes, issue types, complexity levels, categories) lives in lookup_options and is
-- editable by the Owner in Settings › Lists. Nothing here scores, weights or ranks anyone.

-- ===========================================================================
-- Owner-editable lists
-- ===========================================================================
create table public.lookup_options (
  list text not null check (list in ('deadline_reason', 'revision_reason', 'cancel_reason', 'delay_cause', 'issue_type', 'complexity', 'product_category')),
  key text not null check (key ~ '^[a-z][a-z0-9_]*$'),
  label text not null check (length(trim(label)) > 0),
  sort int not null default 0,
  active boolean not null default true,
  -- deadline_reason: {"excuses_staff": bool}; revision_reason: {"counts_against_staff": bool};
  -- delay_cause: {"party": "employee" | "customer" | "supplier" | "company" | "external" | "other"}
  attrs jsonb not null default '{}' check (jsonb_typeof(attrs) = 'object'),
  primary key (list, key)
);

insert into public.lookup_options (list, key, label, sort, attrs) values
  ('deadline_reason', 'first_set', 'Deadline set for the first time', 0, '{"excuses_staff": true}'),
  ('deadline_reason', 'customer_request', 'Customer asked for a different date', 10, '{"excuses_staff": true}'),
  ('deadline_reason', 'customer_late_approval', 'Customer approved late', 20, '{"excuses_staff": true}'),
  ('deadline_reason', 'customer_late_content', 'Customer sent content or details late', 30, '{"excuses_staff": true}'),
  ('deadline_reason', 'customer_change', 'Customer changed the job', 40, '{"excuses_staff": true}'),
  ('deadline_reason', 'material_shortage', 'Material shortage', 50, '{"excuses_staff": true}'),
  ('deadline_reason', 'supplier_delay', 'Supplier delay', 60, '{"excuses_staff": true}'),
  ('deadline_reason', 'equipment', 'Equipment breakdown', 70, '{"excuses_staff": true}'),
  ('deadline_reason', 'management_priority', 'Management rescheduled or reprioritised', 80, '{"excuses_staff": true}'),
  ('deadline_reason', 'staff_leave', 'Approved staff leave', 90, '{"excuses_staff": true}'),
  ('deadline_reason', 'weather_site', 'Weather or site conditions', 100, '{"excuses_staff": true}'),
  ('deadline_reason', 'entry_mistake', 'Correcting a typing mistake', 110, '{"excuses_staff": true}'),
  ('deadline_reason', 'staff_behind', 'Work is behind schedule (staff)', 120, '{"excuses_staff": false}'),
  ('deadline_reason', 'other', 'Other (explain in the note)', 999, '{"excuses_staff": false}'),

  ('revision_reason', 'customer_change', 'Customer changed their mind or added changes', 10, '{"counts_against_staff": false}'),
  ('revision_reason', 'designer_error', 'Designer mistake (spelling, size, colour, missed instruction)', 20, '{"counts_against_staff": true}'),
  ('revision_reason', 'unclear_brief', 'Brief was unclear or incomplete', 30, '{"counts_against_staff": false}'),
  ('revision_reason', 'internal_request', 'Owner or Admin asked for changes', 40, '{"counts_against_staff": false}'),

  ('cancel_reason', 'customer_cancelled', 'Customer cancelled', 10, '{}'),
  ('cancel_reason', 'customer_no_response', 'Customer stopped responding', 20, '{}'),
  ('cancel_reason', 'price_not_agreed', 'Price not agreed', 30, '{}'),
  ('cancel_reason', 'cannot_produce', 'We cannot do this job', 40, '{}'),
  ('cancel_reason', 'duplicate', 'Duplicate or wrong order', 50, '{}'),
  ('cancel_reason', 'other', 'Other (explain in the note)', 999, '{}'),

  -- The first seven keys are the Phase 1 delay reasons, so older delay entries stay valid.
  ('delay_cause', 'customer_approval', 'Waiting for customer approval', 10, '{"party": "customer"}'),
  ('delay_cause', 'customer_change', 'Customer asked for changes', 15, '{"party": "customer"}'),
  ('delay_cause', 'customer_other', 'Other customer delay (late content, payment, site access)', 20, '{"party": "customer"}'),
  ('delay_cause', 'material', 'Material shortage', 30, '{"party": "company"}'),
  ('delay_cause', 'supplier', 'Supplier delay', 35, '{"party": "supplier"}'),
  ('delay_cause', 'machine', 'Equipment breakdown', 40, '{"party": "company"}'),
  ('delay_cause', 'management', 'Management scheduling decision', 45, '{"party": "company"}'),
  ('delay_cause', 'approved_leave', 'Approved staff leave', 50, '{"party": "company"}'),
  ('delay_cause', 'weather', 'Weather or site conditions', 55, '{"party": "external"}'),
  ('delay_cause', 'staff', 'Staff (work behind schedule)', 60, '{"party": "employee"}'),
  ('delay_cause', 'other', 'Other external factor', 999, '{"party": "other"}'),

  ('issue_type', 'qc_fail', 'Quality check failed', 10, '{}'),
  ('issue_type', 'rework', 'Rework needed', 20, '{}'),
  ('issue_type', 'production_error', 'Production error', 30, '{}'),
  ('issue_type', 'installation_issue', 'Installation issue', 40, '{}'),
  ('issue_type', 'wastage', 'Material wastage', 50, '{}'),
  ('issue_type', 'safety_sop', 'Safety or SOP breach', 60, '{}'),
  ('issue_type', 'customer_complaint', 'Customer complaint', 70, '{}'),

  ('complexity', 'simple', 'Simple', 10, '{}'),
  ('complexity', 'standard', 'Standard', 20, '{}'),
  ('complexity', 'complex', 'Complex', 30, '{}'),

  ('product_category', 'banner', 'Banner', 10, '{}'),
  ('product_category', 'sticker', 'Sticker', 20, '{}'),
  ('product_category', 'board', 'Board', 30, '{}'),
  ('product_category', 'signboard', 'Signboard', 40, '{}'),
  ('product_category', 'other', 'Other', 999, '{}');

create function public.lookup_label(p_list text, p_key text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select label from public.lookup_options where list = p_list and key = p_key), p_key)
$$;

create function public.lookup_active(p_list text, p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.lookup_options where list = p_list and key = p_key and active)
$$;

-- Owner adds or edits a list entry. Entries are never deleted (old records keep pointing at them); untick Active instead.
create function public.save_lookup_option(p_list text, p_key text, p_label text, p_sort int default null, p_active boolean default true, p_attrs jsonb default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  k text := nullif(trim(coalesce(p_key, '')), '');
begin
  if not public.is_owner() then raise exception 'Only the Owner can change these lists'; end if;
  if coalesce(trim(p_label), '') = '' then raise exception 'A name is required'; end if;
  if k is null then
    k := trim(both '_' from regexp_replace(lower(trim(p_label)), '[^a-z0-9]+', '_', 'g'));
    if k = '' or k !~ '^[a-z]' then k := 'item_' || k; end if;
    if exists (select 1 from public.lookup_options where list = p_list and key = k) then
      k := k || '_' || (select count(*) + 1 from public.lookup_options where list = p_list);
    end if;
    insert into public.lookup_options (list, key, label, sort, active, attrs)
    values (p_list, k, trim(p_label),
      coalesce(p_sort, (select coalesce(max(sort), 0) + 10 from public.lookup_options where list = p_list and sort < 999)),
      coalesce(p_active, true), coalesce(p_attrs, '{}'));
  else
    update public.lookup_options set label = trim(p_label), sort = coalesce(p_sort, sort), active = coalesce(p_active, active),
      attrs = coalesce(p_attrs, attrs)
    where list = p_list and key = k;
    if not found then raise exception 'List entry not found'; end if;
  end if;
  return k;
end $$;

-- ===========================================================================
-- E8 Protect history
-- ===========================================================================
create function public.audit_log_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'The audit log is permanent: entries cannot be changed or deleted';
end $$;
create trigger audit_log_no_change before update or delete on public.audit_log for each row execute function public.audit_log_append_only();
create trigger audit_log_no_truncate before truncate on public.audit_log for each statement execute function public.audit_log_append_only();

-- HR rows are never removed together with a profile (a profile with history cannot be deleted at all).
alter table public.staff_details drop constraint staff_details_user_id_fkey,
  add constraint staff_details_user_id_fkey foreign key (user_id) references public.profiles on delete restrict;
alter table public.leave_entitlements drop constraint leave_entitlements_user_id_fkey,
  add constraint leave_entitlements_user_id_fkey foreign key (user_id) references public.profiles on delete restrict;
alter table public.staff_skills drop constraint staff_skills_user_id_fkey,
  add constraint staff_skills_user_id_fkey foreign key (user_id) references public.profiles on delete restrict;
alter table public.staff_training drop constraint staff_training_user_id_fkey,
  add constraint staff_training_user_id_fkey foreign key (user_id) references public.profiles on delete restrict;
alter table public.profile_photos drop constraint profile_photos_user_id_fkey,
  add constraint profile_photos_user_id_fkey foreign key (user_id) references public.profiles on delete restrict;

-- Only used inside server functions.
revoke all on function public.touch_order(uuid) from public, anon, authenticated;

-- ===========================================================================
-- E7 Complexity (order) and category list
-- ===========================================================================
alter table public.orders
  add column original_deadline timestamptz,
  add column complexity text,
  add column complexity_list text generated always as ('complexity') stored,
  add constraint orders_complexity_fkey foreign key (complexity_list, complexity) references public.lookup_options (list, key);

-- ===========================================================================
-- E1 Deadline history
-- ===========================================================================
create table public.order_deadline_changes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  old_deadline timestamptz,
  new_deadline timestamptz,
  reason_list text not null generated always as ('deadline_reason') stored,
  reason text not null,
  note text not null default '',
  changed_by uuid references public.profiles default auth.uid(),
  changed_at timestamptz not null default now(),
  foreign key (reason_list, reason) references public.lookup_options (list, key)
);
create index order_deadline_changes_order_idx on public.order_deadline_changes (order_id, changed_at);

-- Original deadline = the deadline the order was created with (from the audit log for existing orders).
update public.orders o set original_deadline = coalesce(
  (select (a.after ->> 'deadline')::timestamptz from public.audit_log a
    where a.table_name = 'orders' and a.action = 'INSERT' and a.record_id = o.id::text order by a.id limit 1),
  o.deadline);

create function public.set_original_deadline() returns trigger
language plpgsql as $$
begin
  new.original_deadline := new.deadline;
  return new;
end $$;
create trigger orders_original_deadline before insert on public.orders for each row execute function public.set_original_deadline();

-- Status, number, creator and now deadlines can only change through server functions.
create or replace function public.guard_order_update() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('wan.via_rpc', true), '') <> 'on' then
    if new.status is distinct from old.status or new.held_from_status is distinct from old.held_from_status
      or new.order_no is distinct from old.order_no or new.created_by is distinct from old.created_by
      or new.created_at is distinct from old.created_at then
      raise exception 'Use change_order_status() to change status';
    end if;
    if new.deadline is distinct from old.deadline or new.original_deadline is distinct from old.original_deadline then
      raise exception 'Use set_order_deadline() to change the deadline (a reason is required)';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

create function public.kl_text(p timestamptz) returns text
language sql stable as $$
  select coalesce(to_char(p at time zone 'Asia/Kuala_Lumpur', 'DD Mon YYYY HH24:MI'), 'none')
$$;

create function public.set_order_deadline(p_order uuid, p_deadline timestamptz, p_reason text default null, p_note text default '')
returns void
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  r text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if not public.can_edit_order(p_order) then raise exception 'You cannot edit this order'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.status in ('completed', 'cancelled') then raise exception 'Order is closed: the deadline can no longer change'; end if;
  if p_deadline is not distinct from o.deadline then raise exception 'The deadline has not changed'; end if;
  if o.deadline is null and r is null then r := 'first_set'; end if;
  if r is null then raise exception 'Choose a reason for changing the deadline'; end if;
  if r = 'first_set' and o.deadline is not null then raise exception 'Choose a reason for changing the deadline'; end if;
  if not public.lookup_active('deadline_reason', r) then raise exception 'Unknown reason'; end if;
  if r = 'other' and coalesce(trim(p_note), '') = '' then raise exception 'Please explain the reason in the note'; end if;

  perform set_config('wan.via_rpc', 'on', true);
  update public.orders set deadline = p_deadline, original_deadline = coalesce(original_deadline, p_deadline) where id = p_order;
  perform set_config('wan.via_rpc', 'off', true);

  insert into public.order_deadline_changes (order_id, old_deadline, new_deadline, reason, note)
  values (p_order, o.deadline, p_deadline, r, coalesce(trim(p_note), ''));
  insert into public.order_events (order_id, kind, note)
  values (p_order, 'update', 'Deadline ' || public.kl_text(o.deadline) || ' → ' || public.kl_text(p_deadline) || ': '
    || public.lookup_label('deadline_reason', r) || case when coalesce(trim(p_note), '') <> '' then ' (' || trim(p_note) || ')' else '' end);
end $$;

-- ===========================================================================
-- E2 Assignment history
-- ===========================================================================
create table public.order_assignment_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  user_id uuid not null references public.profiles,
  job_type text not null check (job_type in ('design', 'production', 'installation')),
  assigned_at timestamptz not null default now(),
  assigned_by uuid references public.profiles,
  removed_at timestamptz,
  removed_by uuid references public.profiles,
  backfilled boolean not null default false, -- true = copied from the assignments that existed before this migration
  check (removed_at is null or removed_at >= assigned_at)
);
create unique index order_assignment_history_open_idx on public.order_assignment_history (order_id, user_id, job_type) where removed_at is null;
create index order_assignment_history_user_idx on public.order_assignment_history (user_id, job_type);

insert into public.order_assignment_history (order_id, user_id, job_type, assigned_at, backfilled)
select a.order_id, a.user_id, a.job_type,
  coalesce((select min(e.created_at) from public.order_events e where e.order_id = a.order_id and e.kind = 'assignment' and e.note like a.job_type || ' %'),
    o.created_at),
  true
from public.order_assignments a join public.orders o on o.id = a.order_id;

create or replace function public.set_order_assignees(p_order uuid, p_job text, p_users uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  added uuid[];
  removed uuid[];
  msg text := '';
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if not (public.has_perm('orders', 'manage') or public.has_perm(p_job, 'manage')) then
    raise exception 'You cannot assign this job';
  end if;
  if exists (select 1 from public.orders where id = p_order and status in ('completed', 'cancelled')) then
    raise exception 'Order is closed: assignments can no longer change';
  end if;
  p_users := coalesce(p_users, '{}');
  if exists (select 1 from unnest(p_users) u where not exists (select 1 from public.profiles where id = u and active)) then
    raise exception 'Unknown or inactive staff';
  end if;
  select coalesce(array_agg(u), '{}') into added from unnest(p_users) u
    where not exists (select 1 from public.order_assignments a where a.order_id = p_order and a.job_type = p_job and a.user_id = u);
  select coalesce(array_agg(a.user_id), '{}') into removed from public.order_assignments a
    where a.order_id = p_order and a.job_type = p_job and a.user_id <> all (p_users);
  if auth.uid() = any (added) and not public.has_perm('orders', 'manage') then
    raise exception 'Only the Owner or an Admin can assign you to a job';
  end if;
  if cardinality(added) = 0 and cardinality(removed) = 0 then return; end if;

  update public.order_assignment_history set removed_at = now(), removed_by = auth.uid()
    where order_id = p_order and job_type = p_job and user_id = any (removed) and removed_at is null;
  insert into public.order_assignment_history (order_id, user_id, job_type, assigned_by)
    select p_order, u, p_job, auth.uid() from unnest(added) u;
  delete from public.order_assignments where order_id = p_order and job_type = p_job and user_id = any (removed);
  insert into public.order_assignments (order_id, user_id, job_type) select p_order, u, p_job from unnest(added) u;

  if cardinality(added) > 0 then
    msg := 'added ' || (select string_agg(full_name, ', ') from public.profiles where id = any (added));
  end if;
  if cardinality(removed) > 0 then
    msg := msg || case when msg <> '' then '; ' else '' end || 'removed ' || (select string_agg(full_name, ', ') from public.profiles where id = any (removed));
  end if;
  insert into public.order_events (order_id, kind, note) values (p_order, 'assignment', p_job || ': ' || msg);
  perform public.touch_order(p_order);
end $$;

-- ===========================================================================
-- E4 Reason codes on design revisions and cancellations
-- ===========================================================================
alter table public.order_events
  add column reason_list text check (reason_list in ('revision_reason', 'cancel_reason')),
  add column reason_code text,
  add column responsible_user_id uuid references public.profiles,
  add constraint order_events_reason_fkey foreign key (reason_list, reason_code) references public.lookup_options (list, key);

alter table public.order_events drop constraint order_events_kind_check;
alter table public.order_events add constraint order_events_kind_check
  check (kind in ('created', 'status', 'note', 'delay', 'assignment', 'file', 'pricing', 'update', 'design_started', 'step', 'issue'));
-- Delay reasons now come from the Owner's list (lookup_options 'delay_cause'); checked by record_order_delay().
alter table public.order_events drop constraint order_events_delay_reason_check;

drop function public.change_order_status(uuid, text, text);
create function public.change_order_status(p_order uuid, p_to text, p_note text default '', p_reason text default null, p_responsible uuid default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  t public.order_transitions;
  ok boolean := false;
  v_list text;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_resp uuid := p_responsible;
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  select * into o from public.orders where id = p_order for update;

  if p_to in ('on_hold', 'cancelled') or (o.status = 'on_hold' and p_to = o.held_from_status) then
    if not public.has_perm('orders', 'manage') then raise exception 'This status change is not allowed for you'; end if;
    if o.status in ('completed', 'cancelled') then raise exception 'Order is closed'; end if;
    if p_to = 'on_hold' and o.status = 'on_hold' then raise exception 'Already on hold'; end if;
    if p_to in ('on_hold', 'cancelled') and coalesce(trim(p_note), '') = '' then raise exception 'A note is required for this change'; end if;
    ok := true;
  else
    select * into t from public.order_transitions where from_status = o.status and to_status = p_to;
    if t.from_status is not null
      and (t.condition is null
        or (t.condition = 'needs_design' and o.needs_design)
        or (t.condition = 'no_design' and not o.needs_design)
        or (t.condition = 'needs_installation' and o.needs_installation)
        or (t.condition = 'no_installation' and not o.needs_installation))
      and public.has_perm(t.module, t.min_level)
      and (t.assigned_job is null or public.has_perm(t.module, 'manage') or public.is_assigned(p_order, t.assigned_job))
    then
      if t.note_required and coalesce(trim(p_note), '') = '' then raise exception 'A note is required for this change'; end if;
      ok := true;
    end if;
  end if;
  if not ok then raise exception 'This status change is not allowed for you'; end if;

  -- E4: a design revision and a cancellation need a reason from the Owner's list.
  v_list := case when o.status = 'awaiting_approval' and p_to = 'design' then 'revision_reason'
                 when p_to = 'cancelled' then 'cancel_reason' end;
  if v_list is null then
    v_reason := null;
    v_resp := null;
  else
    if v_reason is null then raise exception 'Choose a reason for this change'; end if;
    if not public.lookup_active(v_list, v_reason) then raise exception 'Unknown reason'; end if;
    if v_resp is not null and not exists (select 1 from public.profiles where id = v_resp) then raise exception 'Unknown staff member'; end if;
    -- A designer mistake with one designer on the job is attributed to that designer unless someone else is named.
    if v_list = 'revision_reason' and v_resp is null
      and coalesce((select (attrs ->> 'counts_against_staff')::boolean from public.lookup_options where list = v_list and key = v_reason), false)
      and (select count(*) from public.order_assignments where order_id = p_order and job_type = 'design') = 1 then
      select user_id into v_resp from public.order_assignments where order_id = p_order and job_type = 'design';
    end if;
  end if;

  perform set_config('wan.via_rpc', 'on', true);
  update public.orders set
    status = p_to,
    held_from_status = case when p_to = 'on_hold' then o.status else null end
  where id = p_order;
  perform set_config('wan.via_rpc', 'off', true);

  if p_to = 'approved' then
    update public.order_files set approved_at = now() where order_id = p_order and kind = 'artwork' and approved_at is null;
  end if;
  insert into public.order_events (order_id, kind, from_status, to_status, note, reason_list, reason_code, responsible_user_id)
  values (p_order, 'status', o.status, p_to, coalesce(trim(p_note), ''), case when v_reason is not null then v_list end, v_reason, v_resp);
end $$;

-- ===========================================================================
-- E3 Delays with cause, stage, length and confirmation
-- ===========================================================================
create table public.order_delays (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  stage text not null check (stage in ('design', 'customer_approval', 'production', 'installation', 'collection', 'other')),
  cause_list text not null generated always as ('delay_cause') stored,
  cause text not null,
  responsible_user_id uuid references public.profiles,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  note text not null check (length(trim(note)) > 0),
  logged_by uuid references public.profiles default auth.uid(),
  logged_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  decided_by uuid references public.profiles,
  decided_at timestamptz,
  decision_note text not null default '',
  backfilled boolean not null default false,
  foreign key (cause_list, cause) references public.lookup_options (list, key),
  check (ended_at is null or ended_at >= started_at),
  check ((status = 'pending') = (decided_at is null))
);
create index order_delays_order_idx on public.order_delays (order_id, started_at);

-- Delays reported before this migration become pending entries for the Owner or Admin to confirm.
insert into public.order_delays (order_id, stage, cause, started_at, note, logged_by, logged_at, backfilled)
select e.order_id, 'other', e.delay_reason, e.created_at, coalesce(nullif(trim(e.note), ''), '(no details)'), e.actor_id, e.created_at, true
from public.order_events e where e.kind = 'delay' and e.delay_reason is not null;

drop function public.record_order_delay(uuid, text, text);
create function public.record_order_delay(p_order uuid, p_reason text, p_note text, p_stage text default null,
  p_started timestamptz default null, p_ended timestamptz default null, p_responsible uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  v_stage text := nullif(trim(coalesce(p_stage, '')), '');
  v_start timestamptz := coalesce(p_started, now());
  v_mgr boolean := public.has_perm('orders', 'manage');
  d_id uuid;
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  select * into o from public.orders where id = p_order;
  if o.status in ('completed', 'cancelled') then raise exception 'Order is closed'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Please describe the delay'; end if;
  if not public.lookup_active('delay_cause', p_reason) then raise exception 'Choose the cause of the delay'; end if;
  if v_start > now() + interval '5 minutes' then raise exception 'The delay cannot start in the future'; end if;
  if p_ended is not null and (p_ended < v_start or p_ended > now() + interval '5 minutes') then raise exception 'Check the end time of the delay'; end if;
  if p_responsible is not null and not exists (select 1 from public.profiles where id = p_responsible) then raise exception 'Unknown staff member'; end if;
  v_stage := coalesce(v_stage, case o.status when 'new' then 'other' when 'design' then 'design' when 'awaiting_approval' then 'customer_approval'
    when 'approved' then 'production' when 'production' then 'production' when 'installation' then 'installation'
    when 'ready_for_collection' then 'collection' else 'other' end);

  insert into public.order_delays (order_id, stage, cause, responsible_user_id, started_at, ended_at, note, status, decided_by, decided_at)
  values (p_order, v_stage, p_reason, p_responsible, v_start, p_ended, trim(p_note),
    case when v_mgr then 'confirmed' else 'pending' end, case when v_mgr then auth.uid() end, case when v_mgr then now() end)
  returning id into d_id;
  insert into public.order_events (order_id, kind, delay_reason, note) values (p_order, 'delay', p_reason, trim(p_note));
  perform public.touch_order(p_order);
  return d_id;
end $$;

-- Owner or Admin confirms or rejects a delay. Only confirmed delays affect the work record.
create function public.decide_order_delay(p_id uuid, p_confirm boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare
  d public.order_delays;
begin
  select * into d from public.order_delays where id = p_id for update;
  if d.id is null or not public.can_see_order(d.order_id) then raise exception 'Delay not found'; end if;
  if not public.has_perm('orders', 'manage') then raise exception 'Only the Owner or an Admin can confirm delays'; end if;
  if d.status <> 'pending' then raise exception 'This delay has already been decided'; end if;
  if not p_confirm and coalesce(trim(p_note), '') = '' then raise exception 'Give a reason for rejecting'; end if;
  update public.order_delays set status = case when p_confirm then 'confirmed' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = coalesce(trim(p_note), '')
  where id = p_id;
  insert into public.order_events (order_id, kind, note)
  values (d.order_id, 'note', 'Delay (' || public.lookup_label('delay_cause', d.cause) || ') ' || case when p_confirm then 'confirmed' else 'rejected' end
    || case when coalesce(trim(p_note), '') <> '' then ': ' || trim(p_note) else '' end);
end $$;

-- The person who reported a delay, or the Owner / an Admin, records when it ended.
create function public.end_order_delay(p_id uuid, p_ended timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  d public.order_delays;
  v_end timestamptz := coalesce(p_ended, now());
begin
  select * into d from public.order_delays where id = p_id for update;
  if d.id is null or not public.can_see_order(d.order_id) then raise exception 'Delay not found'; end if;
  if not (d.logged_by = auth.uid() or public.has_perm('orders', 'manage')) then raise exception 'Only the person who reported it, the Owner or an Admin can end this delay'; end if;
  if d.ended_at is not null then raise exception 'This delay already has an end time'; end if;
  if v_end < d.started_at or v_end > now() + interval '5 minutes' then raise exception 'Check the end time of the delay'; end if;
  update public.order_delays set ended_at = v_end where id = p_id;
end $$;

-- ===========================================================================
-- E5 Production step history
-- ===========================================================================
alter table public.order_production_steps
  add column started_at timestamptz,
  add column started_by uuid references public.profiles;

create table public.order_step_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  step text not null references public.production_steps on update cascade,
  action text not null check (action in ('started', 'done', 'undone')),
  actor_id uuid references public.profiles default auth.uid(),
  at timestamptz not null default now()
);
create index order_step_events_order_idx on public.order_step_events (order_id, at);
create index order_step_events_actor_idx on public.order_step_events (actor_id, at);

insert into public.order_step_events (order_id, step, action, actor_id, at)
select order_id, step, 'done', done_by, done_at from public.order_production_steps where done_at is not null;

create function public.can_tick_steps(p_order uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_perm('production', 'manage') or (public.has_perm('production', 'use') and public.is_assigned(p_order, 'production'))
$$;

create function public.start_step(p_order uuid, p_step text) returns void
language plpgsql security definer set search_path = public as $$
declare
  s public.order_production_steps;
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if not public.can_tick_steps(p_order) then raise exception 'Only staff assigned to production can update steps'; end if;
  if not exists (select 1 from public.orders where id = p_order and status = 'production') then raise exception 'Start production first'; end if;
  select * into s from public.order_production_steps where order_id = p_order and step = p_step for update;
  if s.order_id is null then raise exception 'This step is not part of the job'; end if;
  if s.done_at is not null then raise exception 'This step is already done'; end if;
  if s.started_at is not null then raise exception 'This step has already started'; end if;
  update public.order_production_steps set started_at = now(), started_by = auth.uid() where order_id = p_order and step = p_step;
  insert into public.order_step_events (order_id, step, action) values (p_order, p_step, 'started');
  insert into public.order_events (order_id, kind, note) values (p_order, 'step', (select label from public.production_steps where key = p_step) || ' started');
  perform public.touch_order(p_order);
end $$;

create or replace function public.set_step_done(p_order uuid, p_step text, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  lbl text;
  s public.order_production_steps;
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if not public.can_tick_steps(p_order) then raise exception 'Only staff assigned to production can update steps'; end if;
  if not exists (select 1 from public.orders where id = p_order and status = 'production') then
    raise exception 'Start production first';
  end if;
  select * into s from public.order_production_steps where order_id = p_order and step = p_step for update;
  if s.order_id is null then raise exception 'This step is not part of the job'; end if;
  if p_done and s.done_at is not null then raise exception 'This step is already done'; end if;
  if not p_done and s.done_at is null then raise exception 'This step is not done yet'; end if;
  update public.order_production_steps
    set done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end
    where order_id = p_order and step = p_step;
  insert into public.order_step_events (order_id, step, action) values (p_order, p_step, case when p_done then 'done' else 'undone' end);
  select label into lbl from public.production_steps where key = p_step;
  insert into public.order_events (order_id, kind, note) values (p_order, 'step', lbl || case when p_done then ' done' else ' marked not done' end);
  perform public.touch_order(p_order);
end $$;

-- ===========================================================================
-- E6 Work issues
-- ===========================================================================
create table public.work_issues (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  stage text not null check (stage in ('design', 'production', 'installation', 'collection', 'other')),
  issue_list text not null generated always as ('issue_type') stored,
  issue_type text not null,
  description text not null check (length(trim(description)) > 0),
  responsible_user_id uuid references public.profiles,
  material_id uuid references public.materials,
  quantity numeric check (quantity is null or quantity > 0),
  recorded_by uuid references public.profiles default auth.uid(),
  recorded_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  decided_by uuid references public.profiles,
  decided_at timestamptz,
  decision_note text not null default '',
  foreign key (issue_list, issue_type) references public.lookup_options (list, key),
  check ((status = 'pending') = (decided_at is null))
);
create index work_issues_order_idx on public.work_issues (order_id, recorded_at);
create index work_issues_person_idx on public.work_issues (responsible_user_id, recorded_at);

-- Anyone who can see the order can record an issue. Recorded by the Owner or an Admin = confirmed at once.
create function public.record_work_issue(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_order uuid := (p ->> 'order_id')::uuid;
  v_type text := p ->> 'issue_type';
  v_resp uuid := nullif(p ->> 'responsible_user_id', '')::uuid;
  v_mat uuid := nullif(p ->> 'material_id', '')::uuid;
  v_qty numeric := nullif(p ->> 'quantity', '')::numeric;
  v_mgr boolean := public.has_perm('orders', 'manage');
  v_stage text := nullif(p ->> 'stage', '');
  i_id uuid;
begin
  if v_order is null or not public.can_see_order(v_order) then raise exception 'Order not found or no access'; end if;
  if not public.lookup_active('issue_type', v_type) then raise exception 'Choose the type of issue'; end if;
  if coalesce(trim(p ->> 'description'), '') = '' then raise exception 'Please describe the issue'; end if;
  if v_resp is not null and not exists (select 1 from public.profiles where id = v_resp) then raise exception 'Unknown staff member'; end if;
  if v_mat is not null and not exists (select 1 from public.materials where id = v_mat) then raise exception 'Unknown material'; end if;
  if v_type = 'wastage' and (v_mat is null or v_qty is null) then raise exception 'For wastage, choose the material and quantity'; end if;
  if v_stage is null then
    v_stage := (select case status when 'design' then 'design' when 'awaiting_approval' then 'design' when 'installation' then 'installation'
      when 'ready_for_collection' then 'collection' when 'production' then 'production' when 'approved' then 'production' else 'other' end
      from public.orders where id = v_order);
  end if;
  insert into public.work_issues (order_id, stage, issue_type, description, responsible_user_id, material_id, quantity, status, decided_by, decided_at)
  values (v_order, v_stage, v_type, trim(p ->> 'description'), v_resp, v_mat, v_qty,
    case when v_mgr then 'confirmed' else 'pending' end, case when v_mgr then auth.uid() end, case when v_mgr then now() end)
  returning id into i_id;
  -- The timeline shows the type only; who was responsible is visible only to the Owner, Admin and that person.
  insert into public.order_events (order_id, kind, note) values (v_order, 'issue', 'Work issue recorded: ' || public.lookup_label('issue_type', v_type));
  perform public.touch_order(v_order);
  return i_id;
end $$;

create function public.decide_work_issue(p_id uuid, p_confirm boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare
  w public.work_issues;
begin
  select * into w from public.work_issues where id = p_id for update;
  if w.id is null or not public.can_see_order(w.order_id) then raise exception 'Issue not found'; end if;
  if not public.has_perm('orders', 'manage') then raise exception 'Only the Owner or an Admin can confirm work issues'; end if;
  if w.status <> 'pending' then raise exception 'This issue has already been decided'; end if;
  if not p_confirm and coalesce(trim(p_note), '') = '' then raise exception 'Give a reason for rejecting'; end if;
  update public.work_issues set status = case when p_confirm then 'confirmed' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = coalesce(trim(p_note), '')
  where id = p_id;
end $$;

-- ===========================================================================
-- create_order: also stores complexity (same behaviour otherwise)
-- ===========================================================================
create or replace function public.create_order(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c public.customers;
  o_id uuid;
  it jsonb;
  v_cx text := nullif(p ->> 'complexity', '');
begin
  if not public.has_perm('orders', 'use') then raise exception 'You cannot create orders'; end if;
  if coalesce(trim(p ->> 'title'), '') = '' then raise exception 'Order title is required'; end if;
  if v_cx is not null and not public.lookup_active('complexity', v_cx) then raise exception 'Unknown complexity level'; end if;
  if p ->> 'customer_id' is not null then
    select * into c from public.customers where id = (p ->> 'customer_id')::uuid;
  elsif p -> 'new_customer' is not null then
    insert into public.customers (name, phone, company)
    values (trim(p -> 'new_customer' ->> 'name'), coalesce(p -> 'new_customer' ->> 'phone', ''), coalesce(p -> 'new_customer' ->> 'company', ''))
    returning * into c;
  end if;
  if c.id is null then raise exception 'Choose or add a customer'; end if;

  insert into public.orders (order_no, customer_id, customer_name, title, needs_design, needs_installation, deadline, priority, notes, complexity)
  values ('pending', c.id, c.name, trim(p ->> 'title'), coalesce((p ->> 'needs_design')::boolean, true),
    coalesce((p ->> 'needs_installation')::boolean, false), (p ->> 'deadline')::timestamptz,
    coalesce(p ->> 'priority', 'normal'), coalesce(p ->> 'notes', ''), v_cx)
  returning id into o_id;

  for it in select * from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) loop
    insert into public.order_items (order_id, product_category, product, specs, quantity, unit, width, height, size_unit, material)
    values (o_id, coalesce(it ->> 'product_category', ''), it ->> 'product', coalesce(it ->> 'specs', ''),
      (it ->> 'quantity')::numeric, coalesce(it ->> 'unit', 'pc'), (it ->> 'width')::numeric, (it ->> 'height')::numeric,
      nullif(it ->> 'size_unit', ''), coalesce(it ->> 'material', ''));
  end loop;

  insert into public.order_events (order_id, kind, to_status, note) values (o_id, 'created', 'new', 'Order created');
  return o_id;
end $$;

-- ===========================================================================
-- Work record (replaces the 0008 version). Still a factual record, not a score.
--  * On time is judged against the original deadline, moved only by changes whose reason does not blame staff.
--  * Late jobs are split by CONFIRMED delays: customer, other outside causes, or not excused.
--  * Everyone who was on the job at completion is counted; people moved off earlier are counted apart.
-- ===========================================================================
create function public.order_fair_deadline(p_order uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select c.new_deadline from public.order_deadline_changes c
      join public.lookup_options l on l.list = 'deadline_reason' and l.key = c.reason
      where c.order_id = p_order and coalesce((l.attrs ->> 'excuses_staff')::boolean, false)
      order by c.changed_at desc limit 1),
    (select coalesce(original_deadline, deadline) from public.orders where id = p_order))
$$;

drop function public.get_staff_performance(date, date);
create function public.get_staff_performance(p_from date, p_to date) returns table (
  user_id uuid, job_type text, completed int, on_time int, late_customer int, late_external int, late_other int,
  no_deadline int, moved_off int, steps_done int, revisions_own_error int, issues_confirmed int)
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  own boolean := public.is_owner();
begin
  if public.current_profile() is null then raise exception 'Not signed in'; end if;
  return query
  with done as (
    select o.id, public.order_fair_deadline(o.id) as dl, public.order_completed_at(o.id) as c_at,
      exists (select 1 from public.order_delays d join public.lookup_options l on l.list = 'delay_cause' and l.key = d.cause
        where d.order_id = o.id and d.status = 'confirmed' and l.attrs ->> 'party' = 'customer') as cust_delay,
      exists (select 1 from public.order_delays d join public.lookup_options l on l.list = 'delay_cause' and l.key = d.cause
        where d.order_id = o.id and d.status = 'confirmed' and l.attrs ->> 'party' in ('supplier', 'company', 'external', 'other')) as ext_delay
    from public.orders o where o.status = 'completed'
  ), people as (
    select h.order_id, h.user_id as u, h.job_type as jt,
      bool_or(h.removed_at is null or h.removed_at >= d.c_at) as at_end
    from public.order_assignment_history h join done d on d.id = h.order_id
    where (d.c_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to and (own or h.user_id = me)
    group by h.order_id, h.user_id, h.job_type
  ), jobs as (
    select p.u, p.jt, p.at_end, d.* from people p join done d on d.id = p.order_id
  ), steps as (
    select s.done_by as u, count(*)::int as n from public.order_production_steps s
    where s.done_by is not null and (s.done_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to and (own or s.done_by = me)
    group by s.done_by
  ), revs as (
    select e.responsible_user_id as u, count(*)::int as n from public.order_events e
    join public.lookup_options l on l.list = e.reason_list and l.key = e.reason_code
    where e.reason_list = 'revision_reason' and coalesce((l.attrs ->> 'counts_against_staff')::boolean, false)
      and e.responsible_user_id is not null and (e.created_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to
      and (own or e.responsible_user_id = me)
    group by e.responsible_user_id
  ), iss as (
    select w.responsible_user_id as u, count(*)::int as n from public.work_issues w
    where w.status = 'confirmed' and w.responsible_user_id is not null
      and (w.recorded_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to and (own or w.responsible_user_id = me)
    group by w.responsible_user_id
  ), base as (
    select j.u, j.jt,
      count(*) filter (where j.at_end)::int as completed,
      count(*) filter (where j.at_end and j.dl is not null and j.c_at <= j.dl)::int as on_time,
      count(*) filter (where j.at_end and j.dl is not null and j.c_at > j.dl and j.cust_delay)::int as late_customer,
      count(*) filter (where j.at_end and j.dl is not null and j.c_at > j.dl and not j.cust_delay and j.ext_delay)::int as late_external,
      count(*) filter (where j.at_end and j.dl is not null and j.c_at > j.dl and not j.cust_delay and not j.ext_delay)::int as late_other,
      count(*) filter (where j.at_end and j.dl is null)::int as no_deadline,
      count(*) filter (where not j.at_end)::int as moved_off
    from jobs j group by j.u, j.jt
  )
  select b.u, b.jt, b.completed, b.on_time, b.late_customer, b.late_external, b.late_other, b.no_deadline, b.moved_off,
    case when b.jt = 'production' then coalesce((select n from steps where steps.u = b.u), 0) else 0 end,
    case when b.jt = 'design' then coalesce((select n from revs where revs.u = b.u), 0) else 0 end,
    case when b.jt = 'production' then coalesce((select n from iss where iss.u = b.u), 0) else 0 end
  from base b
  union all
  select s.u, 'production', 0, 0, 0, 0, 0, 0, 0, s.n, 0, coalesce((select n from iss where iss.u = s.u), 0) from steps s
  where not exists (select 1 from base b where b.u = s.u and b.jt = 'production');
end $$;

-- ===========================================================================
-- Audit, RLS, grants
-- ===========================================================================
create trigger audit_lookup_options after insert or update or delete on public.lookup_options for each row execute function public.audit_row();
create trigger audit_order_deadline_changes after insert or update or delete on public.order_deadline_changes for each row execute function public.audit_row();
create trigger audit_order_assignment_history after insert or update or delete on public.order_assignment_history for each row execute function public.audit_row();
create trigger audit_order_delays after insert or update or delete on public.order_delays for each row execute function public.audit_row();
create trigger audit_work_issues after insert or update or delete on public.work_issues for each row execute function public.audit_row();
create trigger audit_order_step_events after insert on public.order_step_events for each row execute function public.audit_row();

alter table public.lookup_options enable row level security;
alter table public.order_deadline_changes enable row level security;
alter table public.order_assignment_history enable row level security;
alter table public.order_delays enable row level security;
alter table public.order_step_events enable row level security;
alter table public.work_issues enable row level security;

create policy lookup_options_read on public.lookup_options for select to authenticated using (public.current_profile() is not null);
create policy deadline_changes_read on public.order_deadline_changes for select to authenticated using (public.can_see_order(order_id));
create policy assignment_history_read on public.order_assignment_history for select to authenticated using (public.can_see_order(order_id));
create policy order_delays_read on public.order_delays for select to authenticated using (public.can_see_order(order_id));
create policy step_events_read on public.order_step_events for select to authenticated using (public.can_see_order(order_id));
-- Work issues: Owner/Admin see all on orders they can see; the recorder sees what they recorded;
-- the person named sees it once it is confirmed.
create policy work_issues_read on public.work_issues for select to authenticated using (
  public.can_see_order(order_id) and (
    public.has_perm('orders', 'manage') or recorded_by = auth.uid() or (responsible_user_id = auth.uid() and status = 'confirmed')));

revoke all on public.lookup_options, public.order_deadline_changes, public.order_assignment_history, public.order_delays,
  public.order_step_events, public.work_issues from public, anon, authenticated;
grant select on public.lookup_options, public.order_deadline_changes, public.order_assignment_history, public.order_delays,
  public.order_step_events, public.work_issues to authenticated; -- all writes go through the functions above

revoke all on function public.lookup_label(text, text), public.lookup_active(text, text), public.audit_log_append_only(),
  public.set_original_deadline(), public.kl_text(timestamptz), public.can_tick_steps(uuid), public.order_fair_deadline(uuid)
  from public, anon, authenticated; -- internal
revoke all on function public.save_lookup_option(text, text, text, int, boolean, jsonb), public.set_order_deadline(uuid, timestamptz, text, text),
  public.set_order_assignees(uuid, text, uuid[]), public.change_order_status(uuid, text, text, text, uuid),
  public.record_order_delay(uuid, text, text, text, timestamptz, timestamptz, uuid), public.decide_order_delay(uuid, boolean, text),
  public.end_order_delay(uuid, timestamptz), public.start_step(uuid, text), public.set_step_done(uuid, text, boolean),
  public.record_work_issue(jsonb), public.decide_work_issue(uuid, boolean, text), public.create_order(jsonb),
  public.get_staff_performance(date, date) from public, anon;
grant execute on function public.save_lookup_option(text, text, text, int, boolean, jsonb), public.set_order_deadline(uuid, timestamptz, text, text),
  public.set_order_assignees(uuid, text, uuid[]), public.change_order_status(uuid, text, text, text, uuid),
  public.record_order_delay(uuid, text, text, text, timestamptz, timestamptz, uuid), public.decide_order_delay(uuid, boolean, text),
  public.end_order_delay(uuid, timestamptz), public.start_step(uuid, text), public.set_step_done(uuid, text, boolean),
  public.record_work_issue(jsonb), public.decide_work_issue(uuid, boolean, text), public.create_order(jsonb),
  public.get_staff_performance(date, date) to authenticated;
