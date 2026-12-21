-- Digital Job Board (Office TV and Workshop TV). Additive only: nothing in Phase 1 is removed or renamed.
-- Decisions (21 Dec 2026, owner approved recommendations D1-D4):
--  D1 "Start design" is a timeline entry, not a status.
--  D2 Admin picks production steps per order; steps never change the order status.
--  D3 Customer name hidden on the Workshop TV (Owner can change in display settings).
--  D4 Additive database changes below.

-- ---------------------------------------------------------------------------
-- Missing order data
-- ---------------------------------------------------------------------------

alter table public.order_items
  add column width numeric check (width > 0),
  add column height numeric check (height > 0),
  add column size_unit text check (size_unit in ('in', 'ft', 'cm', 'mm', 'm')),
  add column material text not null default '';

alter table public.installation_details add column site_name text not null default '';

alter table public.order_events drop constraint order_events_kind_check;
alter table public.order_events add constraint order_events_kind_check
  check (kind in ('created', 'status', 'note', 'delay', 'assignment', 'file', 'pricing', 'update', 'design_started', 'step'));

-- Owner-editable list of production steps.
create table public.production_steps (
  key text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  label text not null,
  sort int not null default 0,
  active boolean not null default true
);
insert into public.production_steps (key, label, sort) values
  ('printing', 'Printing', 10), ('cutting', 'Cutting', 20), ('finishing', 'Finishing', 30),
  ('fabrication', 'Fabrication', 40), ('quality_control', 'Quality Control', 50);

-- Steps chosen for each order, and when each was done.
create table public.order_production_steps (
  order_id uuid not null references public.orders on delete cascade,
  step text not null references public.production_steps on update cascade,
  sort int not null default 0,
  done_at timestamptz,
  done_by uuid references public.profiles,
  primary key (order_id, step)
);

create trigger audit_production_steps after insert or update or delete on public.production_steps for each row execute function public.audit_row();
create trigger audit_order_production_steps after insert or update or delete on public.order_production_steps for each row execute function public.audit_row();

-- create_order now also stores size and material (same behaviour otherwise).
create or replace function public.create_order(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c public.customers;
  o_id uuid;
  it jsonb;
begin
  if not public.has_perm('orders', 'use') then raise exception 'You cannot create orders'; end if;
  if coalesce(trim(p ->> 'title'), '') = '' then raise exception 'Order title is required'; end if;
  if p ->> 'customer_id' is not null then
    select * into c from public.customers where id = (p ->> 'customer_id')::uuid;
  elsif p -> 'new_customer' is not null then
    insert into public.customers (name, phone, company)
    values (trim(p -> 'new_customer' ->> 'name'), coalesce(p -> 'new_customer' ->> 'phone', ''), coalesce(p -> 'new_customer' ->> 'company', ''))
    returning * into c;
  end if;
  if c.id is null then raise exception 'Choose or add a customer'; end if;

  insert into public.orders (order_no, customer_id, customer_name, title, needs_design, needs_installation, deadline, priority, notes)
  values ('pending', c.id, c.name, trim(p ->> 'title'), coalesce((p ->> 'needs_design')::boolean, true),
    coalesce((p ->> 'needs_installation')::boolean, false), (p ->> 'deadline')::timestamptz,
    coalesce(p ->> 'priority', 'normal'), coalesce(p ->> 'notes', ''))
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

-- D1: designer records that design work has started. Not a status change.
create function public.start_design(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if not public.has_perm('design', 'manage') then raise exception 'You cannot start design'; end if;
  if not exists (select 1 from public.orders where id = p_order and status = 'design') then raise exception 'Order is not in Design'; end if;
  insert into public.order_events (order_id, kind, note) values (p_order, 'design_started', 'Design started');
  perform public.touch_order(p_order);
end $$;

-- D2: Admin (orders manage or production manage) chooses which steps a job needs.
create function public.set_order_steps(p_order uuid, p_steps text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if not (public.has_perm('orders', 'manage') or public.has_perm('production', 'manage')) then
    raise exception 'You cannot choose production steps';
  end if;
  if exists (select 1 from unnest(p_steps) s where not exists (select 1 from public.production_steps where key = s)) then
    raise exception 'Unknown production step';
  end if;
  delete from public.order_production_steps where order_id = p_order and step <> all (p_steps);
  insert into public.order_production_steps (order_id, step, sort)
  select p_order, ps.key, ps.sort from public.production_steps ps where ps.key = any (p_steps)
  on conflict (order_id, step) do nothing;
  insert into public.order_events (order_id, kind, note)
  values (p_order, 'update', 'Production steps: ' || coalesce((select string_agg(label, ', ' order by sort) from public.production_steps where key = any (p_steps)), 'none'));
  perform public.touch_order(p_order);
end $$;

-- Assigned production staff (or managers) mark a step done or undone. Never changes the status.
create function public.set_step_done(p_order uuid, p_step text, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  lbl text;
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if not (public.has_perm('production', 'manage')
    or (public.has_perm('production', 'use') and public.is_assigned(p_order, 'production'))) then
    raise exception 'Only staff assigned to production can update steps';
  end if;
  if not exists (select 1 from public.orders where id = p_order and status = 'production') then
    raise exception 'Start production first';
  end if;
  update public.order_production_steps
    set done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end
    where order_id = p_order and step = p_step;
  if not found then raise exception 'This step is not part of the job'; end if;
  select label into lbl from public.production_steps where key = p_step;
  insert into public.order_events (order_id, kind, note) values (p_order, 'step', lbl || case when p_done then ' done' else ' marked not done' end);
  perform public.touch_order(p_order);
end $$;

-- ---------------------------------------------------------------------------
-- Display settings and devices
-- ---------------------------------------------------------------------------

create table public.display_settings (
  display text primary key check (display in ('office', 'workshop')),
  enabled boolean not null default true,
  sections text[] not null,
  rotation_seconds int not null default 15 check (rotation_seconds between 5 and 120),
  show_completed boolean not null default true, -- keep completed jobs until end of today
  install_days int not null default 7 check (install_days between 1 and 60),
  show_customer_name boolean not null,
  updated_at timestamptz not null default now()
);
insert into public.display_settings (display, sections, show_customer_name) values
  ('office', array['new', 'pending_design', 'designing', 'awaiting_approval', 'ready_for_production', 'ready_for_collection'], true),
  ('workshop', array['ready_for_production', 'steps', 'production_completed', 'installation'], false);

create table public.display_devices (
  id uuid primary key default gen_random_uuid(),
  display text not null references public.display_settings,
  name text not null,
  pairing_code_hash text,
  pairing_expires_at timestamptz,
  token_hash text unique,
  created_by uuid references public.profiles default auth.uid(),
  created_at timestamptz not null default now(),
  paired_at timestamptz,
  last_seen_at timestamptz,
  revoked_at timestamptz
);

create table public.display_pair_attempts (
  at timestamptz not null default now()
);

-- One counter that changes whenever anything a display shows changes.
create table public.display_state (
  id int primary key default 1 check (id = 1),
  version bigint not null default 1
);
insert into public.display_state values (1, 1);

create trigger audit_display_settings after insert or update or delete on public.display_settings for each row execute function public.audit_row();
create trigger audit_display_devices after insert or update or delete on public.display_devices for each row execute function public.audit_row();

-- Live signal: bump the version and send a data-free "changed" broadcast. The TV then calls the feed function.
create function public.bump_display_version() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v bigint;
begin
  update public.display_state set version = version + 1 where id = 1 returning version into v;
  begin
    perform realtime.send(jsonb_build_object('version', v), 'changed', 'wan-display', false);
  exception when others then
    null; -- realtime not available (local tests) or temporarily failing: polling covers it
  end;
  return null;
end $$;

create trigger display_bump_orders after insert or update or delete on public.orders for each statement execute function public.bump_display_version();
create trigger display_bump_events after insert on public.order_events for each statement execute function public.bump_display_version();
create trigger display_bump_items after insert or update or delete on public.order_items for each statement execute function public.bump_display_version();
create trigger display_bump_assign after insert or update or delete on public.order_assignments for each statement execute function public.bump_display_version();
create trigger display_bump_install after insert or update or delete on public.installation_details for each statement execute function public.bump_display_version();
create trigger display_bump_steps after insert or update or delete on public.order_production_steps for each statement execute function public.bump_display_version();
create trigger display_bump_step_list after insert or update or delete on public.production_steps for each statement execute function public.bump_display_version();
create trigger display_bump_settings after insert or update or delete on public.display_settings for each statement execute function public.bump_display_version();

create function public.touch_display_settings() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger display_settings_touch before update on public.display_settings for each row execute function public.touch_display_settings();

-- ---------------------------------------------------------------------------
-- The feed: the ONLY data a display can receive. Fields are listed one by one;
-- price, payment, cost, customer phone, contact phone and staff contacts are not among them.
-- ---------------------------------------------------------------------------

create function public.build_display_feed(p_display text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s public.display_settings;
  today_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Kuala_Lumpur')) at time zone 'Asia/Kuala_Lumpur';
  orders_json jsonb;
begin
  select * into s from public.display_settings where display = p_display;
  if s.display is null then raise exception 'Unknown display'; end if;

  select coalesce(jsonb_agg(row_json order by deadline nulls last, order_no), '[]'::jsonb) into orders_json
  from (
    select o.deadline, o.order_no, jsonb_build_object(
      'id', o.id,
      'order_no', o.order_no,
      'customer_name', case when s.show_customer_name then o.customer_name end,
      'title', o.title,
      'status', o.status,
      'needs_design', o.needs_design,
      'needs_installation', o.needs_installation,
      'deadline', o.deadline,
      'priority', o.priority,
      'items', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'product_category', i.product_category, 'product', i.product, 'quantity', i.quantity, 'unit', i.unit,
          'width', i.width, 'height', i.height, 'size_unit', i.size_unit, 'material', i.material,
          'specs', case when p_display = 'workshop' then i.specs else '' end) order by i.product), '[]'::jsonb)
        from public.order_items i where i.order_id = o.id),
      'assignees', (
        select coalesce(jsonb_agg(jsonb_build_object('job_type', a.job_type, 'name', pr.full_name) order by pr.full_name), '[]'::jsonb)
        from public.order_assignments a join public.profiles pr on pr.id = a.user_id where a.order_id = o.id),
      'events', (
        select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'from', e.from_status, 'to', e.to_status, 'at', e.created_at) order by e.created_at), '[]'::jsonb)
        from public.order_events e where e.order_id = o.id and e.kind in ('created', 'status', 'design_started')),
      'steps', (
        select coalesce(jsonb_agg(jsonb_build_object('key', ps.key, 'label', ps.label, 'done_at', ops.done_at) order by ops.sort, ps.sort), '[]'::jsonb)
        from public.order_production_steps ops join public.production_steps ps on ps.key = ops.step where ops.order_id = o.id),
      'installation', case when o.needs_installation then (
        select jsonb_build_object('site_name', d.site_name, 'site_address', d.site_address, 'scheduled_at', d.scheduled_at)
        from public.installation_details d where d.order_id = o.id) end
    ) as row_json
    from public.orders o
    where o.status <> 'cancelled'
      and (o.status <> 'completed' or o.updated_at >= today_start)
      and (p_display = 'office'
        or o.status in ('approved', 'production', 'installation', 'ready_for_collection', 'completed')
        or (o.needs_installation and o.status <> 'completed'))
  ) t;

  return jsonb_build_object(
    'display', p_display,
    'version', (select version from public.display_state where id = 1),
    'generated_at', now(),
    'settings', jsonb_build_object('enabled', s.enabled, 'sections', to_jsonb(s.sections), 'rotation_seconds', s.rotation_seconds,
      'show_completed', s.show_completed, 'install_days', s.install_days, 'show_customer_name', s.show_customer_name),
    'production_steps', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label) order by sort), '[]'::jsonb) from public.production_steps where active),
    'orders', orders_json);
end $$;

create function public.display_device_for(p_token text) returns public.display_devices
language plpgsql security definer set search_path = public as $$
declare
  d public.display_devices;
begin
  if coalesce(length(p_token), 0) < 32 then raise exception 'DISPLAY_NOT_AUTHORISED'; end if;
  select * into d from public.display_devices where token_hash = encode(digest(p_token, 'sha256'), 'hex');
  if d.id is null then raise exception 'DISPLAY_NOT_AUTHORISED'; end if;
  if d.revoked_at is not null then raise exception 'DISPLAY_REVOKED'; end if;
  if not (select enabled from public.display_settings where display = d.display) then raise exception 'DISPLAY_DISABLED'; end if;
  return d;
end $$;

-- Called by the TV with its device token (no staff login).
create function public.get_display_feed(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d public.display_devices := public.display_device_for(p_token);
begin
  if d.last_seen_at is null or d.last_seen_at < now() - interval '1 minute' then
    update public.display_devices set last_seen_at = now() where id = d.id;
  end if;
  return public.build_display_feed(d.display);
end $$;

-- Cheap check used by polling: returns the version only.
create function public.display_feed_version(p_token text) returns bigint
language plpgsql security definer set search_path = public as $$
begin
  perform public.display_device_for(p_token);
  return (select version from public.display_state where id = 1);
end $$;

-- Owner preview with their own login, no pairing needed.
create function public.get_display_feed_preview(p_display text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the Owner can preview displays'; end if;
  return public.build_display_feed(p_display);
end $$;

-- Owner creates a one-time 6-digit pairing code, valid 10 minutes.
create function public.create_display_pairing(p_display text, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare
  code text := lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
begin
  if not public.is_owner() then raise exception 'Only the Owner can add display devices'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Give the device a name'; end if;
  insert into public.display_devices (display, name, pairing_code_hash, pairing_expires_at)
  values (p_display, trim(p_name), encode(digest(code, 'sha256'), 'hex'), now() + interval '10 minutes');
  return code;
end $$;

-- The TV swaps a valid code for its long-lived device token. Limited to 20 failed tries per 10 minutes.
create function public.pair_display_device(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d public.display_devices;
  token text := encode(gen_random_bytes(32), 'hex');
begin
  delete from public.display_pair_attempts where at < now() - interval '10 minutes';
  if (select count(*) from public.display_pair_attempts) >= 20 then raise exception 'Too many attempts. Wait 10 minutes.'; end if;
  select * into d from public.display_devices
  where pairing_code_hash = encode(digest(trim(coalesce(p_code, '')), 'sha256'), 'hex')
    and pairing_expires_at > now() and revoked_at is null and token_hash is null
  for update;
  if d.id is null then
    insert into public.display_pair_attempts default values;
    raise exception 'Invalid or expired code';
  end if;
  update public.display_devices
    set token_hash = encode(digest(token, 'sha256'), 'hex'), pairing_code_hash = null, pairing_expires_at = null,
        paired_at = now(), last_seen_at = now()
    where id = d.id;
  return jsonb_build_object('token', token, 'display', d.display, 'name', d.name);
end $$;

create function public.revoke_display_device(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the Owner can revoke display devices'; end if;
  update public.display_devices set revoked_at = now(), pairing_code_hash = null where id = p_id and revoked_at is null;
end $$;

-- ---------------------------------------------------------------------------
-- Security
-- ---------------------------------------------------------------------------

alter table public.production_steps enable row level security;
alter table public.order_production_steps enable row level security;
alter table public.display_settings enable row level security;
alter table public.display_devices enable row level security;
alter table public.display_pair_attempts enable row level security;
alter table public.display_state enable row level security;

create policy production_steps_read on public.production_steps for select to authenticated using (public.current_profile() is not null);
create policy production_steps_owner on public.production_steps for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy order_steps_read on public.order_production_steps for select to authenticated using (public.can_see_order(order_id));
create policy display_settings_owner on public.display_settings for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy display_devices_owner on public.display_devices for select to authenticated using (public.is_owner());

revoke all on public.production_steps, public.order_production_steps, public.display_settings, public.display_devices,
  public.display_pair_attempts, public.display_state from anon, authenticated;
grant select on public.production_steps, public.order_production_steps to authenticated;
grant insert, update on public.production_steps to authenticated;
grant select, update on public.display_settings to authenticated;
grant select (id, display, name, created_at, paired_at, last_seen_at, revoked_at, pairing_expires_at) on public.display_devices to authenticated;

-- New functions are executable by PUBLIC by default: lock them down, then open only what each caller needs.
revoke all on function public.start_design(uuid), public.set_order_steps(uuid, text[]), public.set_step_done(uuid, text, boolean),
  public.bump_display_version(), public.touch_display_settings(), public.build_display_feed(text), public.display_device_for(text),
  public.get_display_feed(text), public.display_feed_version(text), public.get_display_feed_preview(text),
  public.create_display_pairing(text, text), public.pair_display_device(text), public.revoke_display_device(uuid)
  from public, anon, authenticated;
grant execute on function public.start_design(uuid), public.set_order_steps(uuid, text[]), public.set_step_done(uuid, text, boolean),
  public.get_display_feed_preview(text), public.create_display_pairing(text, text), public.revoke_display_device(uuid) to authenticated;
-- The only functions a TV (anonymous, holding a device token or pairing code) may call:
grant execute on function public.get_display_feed(text), public.display_feed_version(text), public.pair_display_device(text) to anon, authenticated;
