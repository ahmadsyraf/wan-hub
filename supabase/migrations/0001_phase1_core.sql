-- WAN ADVERTISING HUB, Phase 1: users, permissions, audit, customers, orders.
-- Every table has Row Level Security. Restricted data (prices, payment) lives in
-- its own table so a user without permission can never receive it.
-- Business rules (permission defaults, status transitions) are stored as data so
-- the Owner can change them without code changes. The TypeScript copies in
-- src/lib/permissions.ts and src/lib/workflow.ts must be kept in step.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Users and permissions
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text not null,
  phone text not null default '',
  role text not null check (role in ('owner', 'admin', 'designer', 'production')),
  department text not null default '',
  job_title text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.permission_levels (
  level text primary key,
  rank int not null unique
);
insert into public.permission_levels values
  ('none', 0), ('view', 1), ('limited', 2), ('use', 3), ('manage', 4), ('full', 5);

create table public.modules (
  module text primary key,
  label text not null,
  phase int not null
);
insert into public.modules values
  ('calculator', 'Price Calculator', 1),
  ('orders', 'Order Management', 1),
  ('design', 'Design', 1),
  ('production', 'Production', 1),
  ('installation', 'Installation', 1),
  ('pricing', 'Order selling price & payment', 1),
  ('discount', 'Discounts', 1),
  ('inventory', 'Inventory', 2),
  ('material_cost', 'Material Cost', 2),
  ('staff', 'Staff Management', 3),
  ('finance', 'Finance', 4);

create table public.role_permissions (
  role text not null check (role in ('admin', 'designer', 'production')),
  module text not null references public.modules,
  level text not null references public.permission_levels,
  primary key (role, module)
);

-- DRAFT default matrix from the master prompt, section 3 (owner always has full access).
insert into public.role_permissions (role, module, level) values
  ('admin', 'calculator', 'use'), ('admin', 'orders', 'manage'), ('admin', 'design', 'manage'),
  ('admin', 'production', 'view'), ('admin', 'installation', 'manage'), ('admin', 'pricing', 'manage'),
  ('admin', 'discount', 'none'), ('admin', 'inventory', 'manage'), ('admin', 'material_cost', 'none'),
  ('admin', 'staff', 'limited'), ('admin', 'finance', 'none'),
  ('designer', 'calculator', 'use'), ('designer', 'orders', 'use'), ('designer', 'design', 'manage'),
  ('designer', 'production', 'view'), ('designer', 'installation', 'view'), ('designer', 'pricing', 'manage'),
  ('designer', 'discount', 'none'), ('designer', 'inventory', 'view'), ('designer', 'material_cost', 'none'),
  ('designer', 'staff', 'limited'), ('designer', 'finance', 'none'),
  ('production', 'calculator', 'none'), ('production', 'orders', 'limited'), ('production', 'design', 'view'),
  ('production', 'production', 'use'), ('production', 'installation', 'use'), ('production', 'pricing', 'none'),
  ('production', 'discount', 'none'), ('production', 'inventory', 'limited'), ('production', 'material_cost', 'none'),
  ('production', 'staff', 'limited'), ('production', 'finance', 'none');

create table public.user_permissions (
  user_id uuid not null references public.profiles on delete cascade,
  module text not null references public.modules,
  level text not null references public.permission_levels,
  primary key (user_id, module)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  table_name text not null,
  record_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Permission helpers (security definer so they can read the permission tables)
-- ---------------------------------------------------------------------------

create function public.level_rank(p_level text) returns int
language sql immutable as $$
  select case p_level when 'none' then 0 when 'view' then 1 when 'limited' then 2
    when 'use' then 3 when 'manage' then 4 when 'full' then 5 else 0 end
$$;

-- Confirmed business rules that settings can never override (mirrors roleCap() in TS).
create function public.role_cap(p_role text, p_module text) returns int
language sql immutable as $$
  select case
    when p_role = 'owner' then 5
    when p_module in ('material_cost', 'finance') then 0
    when p_module = 'calculator' then 3
    when p_module = 'discount' then case when p_role = 'admin' then 3 else 0 end
    when p_module = 'pricing' then case when p_role = 'production' then 0 else 4 end
    else 4 end
$$;

create function public.current_profile() returns public.profiles
language sql stable security definer set search_path = public as $$
  select * from public.profiles where id = auth.uid() and active
$$;

create function public.perm_rank(p_module text) returns int
language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  lvl text;
begin
  select * into p from public.profiles where id = auth.uid();
  if p.id is null or not p.active then return 0; end if;
  if p.role = 'owner' then return 5; end if;
  select level into lvl from public.user_permissions where user_id = p.id and module = p_module;
  if lvl is null then
    select level into lvl from public.role_permissions where role = p.role and module = p_module;
  end if;
  return least(public.level_rank(coalesce(lvl, 'none')), public.role_cap(p.role, p_module));
end $$;

create function public.has_perm(p_module text, p_min text) returns boolean
language sql stable as $$
  select public.perm_rank(p_module) >= public.level_rank(p_min)
$$;

create function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'owner')
$$;

create function public.my_permissions() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(m.module,
    (select level from public.permission_levels where rank = public.perm_rank(m.module))), '{}'::jsonb)
  from public.modules m
$$;

-- Names only, so staff can be picked for assignments without exposing profiles.
create function public.list_staff_names()
returns table (id uuid, full_name text, role text, active boolean)
language sql stable security definer set search_path = public as $$
  select id, full_name, role, active from public.profiles
  where public.current_profile() is not null
  order by full_name
$$;

-- ---------------------------------------------------------------------------
-- Audit trigger (insert only; nobody can update or delete audit rows)
-- ---------------------------------------------------------------------------

create function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb := coalesce(to_jsonb(new), to_jsonb(old));
begin
  insert into public.audit_log (actor_id, action, table_name, record_id, before, after)
  values (
    auth.uid(), tg_op, tg_table_name,
    coalesce(r ->> 'id', r ->> 'order_id', (r ->> 'role') || '/' || (r ->> 'module'), (r ->> 'user_id') || '/' || (r ->> 'module')),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

create trigger audit_profiles after insert or update or delete on public.profiles for each row execute function public.audit_row();
create trigger audit_role_permissions after insert or update or delete on public.role_permissions for each row execute function public.audit_row();
create trigger audit_user_permissions after insert or update or delete on public.user_permissions for each row execute function public.audit_row();

-- Owner cannot lock themselves out.
create function public.protect_own_owner() returns trigger
language plpgsql as $$
begin
  if old.id = auth.uid() and old.role = 'owner' and (not new.active or new.role <> 'owner') then
    raise exception 'You cannot deactivate or demote your own Owner account';
  end if;
  if new.email <> old.email then
    raise exception 'Email is changed through account settings, not here';
  end if;
  return new;
end $$;
create trigger profiles_protect before update on public.profiles for each row execute function public.protect_own_owner();

-- ---------------------------------------------------------------------------
-- Customers and orders
-- ---------------------------------------------------------------------------

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  phone text not null default '',
  company text not null default '',
  notes text not null default '',
  created_by uuid references public.profiles default auth.uid(),
  created_at timestamptz not null default now()
);
create index customers_name_idx on public.customers (lower(name));
create index customers_phone_idx on public.customers (regexp_replace(phone, '\D', '', 'g'));

create table public.order_statuses (
  status text primary key,
  label text not null,
  sort int not null,
  is_open boolean not null
);
insert into public.order_statuses values
  ('new', 'New Order', 1, true),
  ('design', 'Design', 2, true),
  ('awaiting_approval', 'Awaiting Customer Approval', 3, true),
  ('approved', 'Approved', 4, true),
  ('production', 'Production', 5, true),
  ('installation', 'Installation', 6, true),
  ('ready_for_collection', 'Ready for Collection', 7, true),
  ('completed', 'Completed', 8, false),
  ('on_hold', 'On Hold', 9, true),
  ('cancelled', 'Cancelled', 10, false);

-- Allowed status changes (mirrors TRANSITIONS in src/lib/workflow.ts).
-- condition: needs_design / no_design / needs_installation / no_installation.
-- assigned_job: if the user only has "use" level on module, they must be assigned to this job.
create table public.order_transitions (
  from_status text not null references public.order_statuses,
  to_status text not null references public.order_statuses,
  module text not null references public.modules,
  min_level text not null references public.permission_levels,
  assigned_job text check (assigned_job in ('design', 'production', 'installation')),
  condition text check (condition in ('needs_design', 'no_design', 'needs_installation', 'no_installation')),
  note_required boolean not null default false,
  primary key (from_status, to_status)
);
insert into public.order_transitions values
  ('new', 'design', 'design', 'manage', null, 'needs_design', false),
  ('new', 'production', 'orders', 'manage', null, 'no_design', false),
  ('design', 'awaiting_approval', 'design', 'manage', null, null, false),
  ('awaiting_approval', 'approved', 'design', 'manage', null, null, true),
  ('awaiting_approval', 'design', 'design', 'manage', null, null, true),
  ('approved', 'production', 'production', 'use', 'production', null, false),
  ('production', 'installation', 'production', 'use', 'production', 'needs_installation', false),
  ('production', 'ready_for_collection', 'production', 'use', 'production', 'no_installation', false),
  ('installation', 'completed', 'installation', 'use', 'installation', null, false),
  ('ready_for_collection', 'completed', 'orders', 'manage', null, null, false);

create table public.order_counters (
  yymm text primary key,
  n int not null
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  customer_id uuid references public.customers,
  customer_name text not null, -- copied at creation so Production can see who it is for without phone/contact
  title text not null check (length(trim(title)) > 0),
  status text not null default 'new' references public.order_statuses,
  held_from_status text references public.order_statuses,
  needs_design boolean not null default true,
  needs_installation boolean not null default false,
  deadline timestamptz,
  priority text not null default 'normal' check (priority in ('normal', 'urgent')),
  notes text not null default '',
  created_by uuid not null references public.profiles default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_status_idx on public.orders (status);
create index orders_deadline_idx on public.orders (deadline);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  product_category text not null default '',
  product text not null,
  specs text not null default '',
  quantity numeric not null check (quantity > 0),
  unit text not null default 'pc'
);
create index order_items_order_idx on public.order_items (order_id);

-- Restricted: never readable by Production (role_cap) or anyone without pricing permission.
create table public.order_pricing (
  order_id uuid primary key references public.orders on delete cascade,
  lines jsonb not null default '[]',
  discount numeric not null default 0 check (discount >= 0),
  total numeric not null default 0 check (total >= 0),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'deposit', 'paid')),
  amount_paid numeric not null default 0 check (amount_paid >= 0),
  price_snapshot jsonb, -- inputs and rates used, so later rate changes never alter this order
  priced_by uuid references public.profiles,
  priced_at timestamptz
);

create table public.order_assignments (
  order_id uuid not null references public.orders on delete cascade,
  user_id uuid not null references public.profiles,
  job_type text not null check (job_type in ('design', 'production', 'installation')),
  primary key (order_id, user_id, job_type)
);
create index order_assignments_user_idx on public.order_assignments (user_id);

create table public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  actor_id uuid references public.profiles default auth.uid(),
  kind text not null check (kind in ('created', 'status', 'note', 'delay', 'assignment', 'file', 'pricing', 'update')),
  from_status text references public.order_statuses,
  to_status text references public.order_statuses,
  delay_reason text check (delay_reason in ('customer_approval', 'customer_other', 'material', 'machine', 'weather', 'staff', 'other')),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index order_events_order_idx on public.order_events (order_id, created_at);

create table public.order_files (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  kind text not null check (kind in ('artwork', 'approval', 'photo')),
  name text not null,
  storage_path text not null unique,
  approved_at timestamptz,
  uploaded_by uuid not null references public.profiles default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.installation_details (
  order_id uuid primary key references public.orders on delete cascade,
  site_address text not null default '',
  contact_name text not null default '',
  contact_phone text not null default '',
  scheduled_at timestamptz,
  notes text not null default ''
);

-- Artwork added after the customer approved counts as approved; the browser cannot set this itself.
create function public.set_file_approval() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.approved_at := case when new.kind = 'artwork' and exists (
    select 1 from public.orders where id = new.order_id
      and status in ('approved', 'production', 'installation', 'ready_for_collection', 'completed')) then now() end;
  return new;
end $$;
create trigger order_files_approval before insert on public.order_files for each row execute function public.set_file_approval();

create trigger audit_customers after insert or update or delete on public.customers for each row execute function public.audit_row();
create trigger audit_orders after insert or update or delete on public.orders for each row execute function public.audit_row();
create trigger audit_order_items after insert or update or delete on public.order_items for each row execute function public.audit_row();
create trigger audit_order_pricing after insert or update or delete on public.order_pricing for each row execute function public.audit_row();
create trigger audit_order_assignments after insert or update or delete on public.order_assignments for each row execute function public.audit_row();
create trigger audit_installation after insert or update or delete on public.installation_details for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Order helpers
-- ---------------------------------------------------------------------------

create function public.is_assigned(p_order uuid, p_job text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.order_assignments
    where order_id = p_order and user_id = auth.uid() and (p_job is null or job_type = p_job)
  )
$$;

create function public.can_see_order(p_order uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders;
  r int := public.perm_rank('orders');
begin
  if r >= 4 then return exists (select 1 from public.orders where id = p_order); end if;
  if r < 2 then return false; end if;
  select * into o from public.orders where id = p_order;
  if o.id is null then return false; end if;
  if r >= 3 and (o.needs_design or o.created_by = auth.uid()) then return true; end if;
  return public.is_assigned(p_order);
end $$;

create function public.can_edit_order(p_order uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_perm('orders', 'manage')
    or (public.has_perm('orders', 'use') and exists (
      select 1 from public.orders where id = p_order and created_by = auth.uid() and status = 'new'))
$$;

-- Order number WAN-YYMM-#### in Malaysia time, resetting monthly (A9, still open).
create function public.set_order_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ym text := to_char(now() at time zone 'Asia/Kuala_Lumpur', 'YYMM');
  n int;
begin
  insert into public.order_counters (yymm, n) values (ym, 1)
  on conflict (yymm) do update set n = public.order_counters.n + 1
  returning public.order_counters.n into n;
  new.order_no := 'WAN-' || ym || '-' || lpad(n::text, 4, '0');
  return new;
end $$;
create trigger orders_set_no before insert on public.orders for each row execute function public.set_order_no();

-- Status, number and creator can only change through the functions below.
create function public.guard_order_update() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('wan.via_rpc', true), '') <> 'on' and (
      new.status is distinct from old.status or new.held_from_status is distinct from old.held_from_status
      or new.order_no is distinct from old.order_no or new.created_by is distinct from old.created_by
      or new.created_at is distinct from old.created_at) then
    raise exception 'Use change_order_status() to change status';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger orders_guard before update on public.orders for each row execute function public.guard_order_update();

create function public.touch_order(p_order uuid) returns void
language sql security definer set search_path = public as $$
  update public.orders set updated_at = now() where id = p_order
$$;

-- ---------------------------------------------------------------------------
-- Order functions (the only way to create orders, change status, price, assign)
-- ---------------------------------------------------------------------------

create function public.create_order(p jsonb) returns uuid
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
    insert into public.order_items (order_id, product_category, product, specs, quantity, unit)
    values (o_id, coalesce(it ->> 'product_category', ''), it ->> 'product', coalesce(it ->> 'specs', ''),
      (it ->> 'quantity')::numeric, coalesce(it ->> 'unit', 'pc'));
  end loop;

  insert into public.order_events (order_id, kind, to_status, note) values (o_id, 'created', 'new', 'Order created');
  return o_id;
end $$;

create function public.change_order_status(p_order uuid, p_to text, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  t public.order_transitions;
  ok boolean := false;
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

  perform set_config('wan.via_rpc', 'on', true);
  update public.orders set
    status = p_to,
    held_from_status = case when p_to = 'on_hold' then o.status else null end
  where id = p_order;
  perform set_config('wan.via_rpc', 'off', true);

  if p_to = 'approved' then
    update public.order_files set approved_at = now() where order_id = p_order and kind = 'artwork' and approved_at is null;
  end if;
  insert into public.order_events (order_id, kind, from_status, to_status, note)
  values (p_order, 'status', o.status, p_to, coalesce(trim(p_note), ''));
end $$;

create function public.add_order_note(p_order uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Note is empty'; end if;
  insert into public.order_events (order_id, kind, note) values (p_order, 'note', trim(p_note));
  perform public.touch_order(p_order);
end $$;

create function public.record_order_delay(p_order uuid, p_reason text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if exists (select 1 from public.orders where id = p_order and status in ('completed', 'cancelled')) then raise exception 'Order is closed'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Please describe the delay'; end if;
  insert into public.order_events (order_id, kind, delay_reason, note) values (p_order, 'delay', p_reason, trim(p_note));
  perform public.touch_order(p_order);
end $$;

create function public.set_order_assignees(p_order uuid, p_job text, p_users uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  names text;
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if not (public.has_perm('orders', 'manage') or public.has_perm(p_job, 'manage')) then
    raise exception 'You cannot assign this job';
  end if;
  if exists (select 1 from unnest(p_users) u where not exists (select 1 from public.profiles where id = u and active)) then
    raise exception 'Unknown or inactive staff';
  end if;
  delete from public.order_assignments where order_id = p_order and job_type = p_job and user_id <> all (p_users);
  insert into public.order_assignments (order_id, user_id, job_type)
  select p_order, u, p_job from unnest(p_users) u on conflict do nothing;
  select coalesce(string_agg(full_name, ', '), 'nobody') into names from public.profiles where id = any (p_users);
  insert into public.order_events (order_id, kind, note) values (p_order, 'assignment', p_job || ' assigned to ' || names);
  perform public.touch_order(p_order);
end $$;

-- p_lines: [{item_id, unit_price}]; amount and total are computed here, not trusted from the browser.
create function public.save_order_pricing(p_order uuid, p_lines jsonb, p_discount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare
  prev public.order_pricing;
  clean jsonb;
  subtotal numeric;
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if not public.has_perm('pricing', 'manage') then raise exception 'You cannot set prices'; end if;
  select * into prev from public.order_pricing where order_id = p_order;
  if coalesce(p_discount, 0) <> coalesce(prev.discount, 0) and not public.has_perm('discount', 'use') then
    raise exception 'Only the Owner (or an Admin with a configured allowance) can change discounts';
  end if;
  if coalesce(p_discount, 0) < 0 or exists (select 1 from jsonb_array_elements(p_lines) l where (l ->> 'unit_price')::numeric < 0) then
    raise exception 'Amounts cannot be negative';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'item_id', i.id,
      'unit_price', (l ->> 'unit_price')::numeric,
      'amount', round((l ->> 'unit_price')::numeric * i.quantity, 2))), '[]'::jsonb),
    coalesce(sum(round((l ->> 'unit_price')::numeric * i.quantity, 2)), 0)
  into clean, subtotal
  from jsonb_array_elements(p_lines) l
  join public.order_items i on i.id = (l ->> 'item_id')::uuid and i.order_id = p_order;

  if subtotal - coalesce(p_discount, 0) < 0 then raise exception 'Discount is larger than the subtotal'; end if;

  insert into public.order_pricing (order_id, lines, discount, total, price_snapshot, priced_by, priced_at)
  values (p_order, clean, coalesce(p_discount, 0), subtotal - coalesce(p_discount, 0),
    jsonb_build_object('source', 'manual', 'at', now(), 'lines', clean, 'discount', coalesce(p_discount, 0),
      'items', (select jsonb_agg(to_jsonb(i)) from public.order_items i where i.order_id = p_order)),
    auth.uid(), now())
  on conflict (order_id) do update set
    lines = excluded.lines, discount = excluded.discount, total = excluded.total,
    price_snapshot = excluded.price_snapshot, priced_by = excluded.priced_by, priced_at = excluded.priced_at;

  insert into public.order_events (order_id, kind, note) values (p_order, 'pricing', 'Selling price updated');
  perform public.touch_order(p_order);
end $$;

create function public.save_order_payment(p_order uuid, p_status text, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;
  if not public.has_perm('pricing', 'manage') then raise exception 'You cannot update payments'; end if;
  if not exists (select 1 from public.order_pricing where order_id = p_order) then raise exception 'Enter the selling price first'; end if;
  update public.order_pricing set payment_status = p_status, amount_paid = p_amount where order_id = p_order;
  insert into public.order_events (order_id, kind, note) values (p_order, 'pricing', 'Payment status updated');
  perform public.touch_order(p_order);
end $$;

-- Customer phone search for order lists (only for users who may read customers).
create function public.order_ids_by_phone(p_digits text) returns setof uuid
language sql stable security definer set search_path = public as $$
  select o.id from public.orders o join public.customers c on c.id = o.customer_id
  where public.has_perm('orders', 'use') and length(p_digits) >= 3
    and regexp_replace(c.phone, '\D', '', 'g') like '%' || p_digits || '%'
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.permission_levels enable row level security;
alter table public.modules enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_permissions enable row level security;
alter table public.audit_log enable row level security;
alter table public.customers enable row level security;
alter table public.order_statuses enable row level security;
alter table public.order_transitions enable row level security;
alter table public.order_counters enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_pricing enable row level security;
alter table public.order_assignments enable row level security;
alter table public.order_events enable row level security;
alter table public.order_files enable row level security;
alter table public.installation_details enable row level security;

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

create policy profiles_read on public.profiles for select to authenticated using (id = auth.uid() or public.is_owner());
create policy profiles_owner_update on public.profiles for update to authenticated using (public.is_owner()) with check (public.is_owner());

create policy levels_read on public.permission_levels for select to authenticated using (true);
create policy modules_read on public.modules for select to authenticated using (true);
create policy statuses_read on public.order_statuses for select to authenticated using (true);
create policy transitions_read on public.order_transitions for select to authenticated using (true);
create policy transitions_owner on public.order_transitions for all to authenticated using (public.is_owner()) with check (public.is_owner());

create policy role_perm_owner on public.role_permissions for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy user_perm_read on public.user_permissions for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy user_perm_owner_ins on public.user_permissions for insert to authenticated with check (public.is_owner());
create policy user_perm_owner_upd on public.user_permissions for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy user_perm_owner_del on public.user_permissions for delete to authenticated using (public.is_owner());

create policy audit_owner_read on public.audit_log for select to authenticated using (public.is_owner());

create policy customers_read on public.customers for select to authenticated using (public.has_perm('orders', 'use'));
create policy customers_insert on public.customers for insert to authenticated with check (public.has_perm('orders', 'use'));
create policy customers_update on public.customers for update to authenticated using (public.has_perm('orders', 'use')) with check (public.has_perm('orders', 'use'));

create policy orders_read on public.orders for select to authenticated using (public.can_see_order(id));
create policy orders_update on public.orders for update to authenticated using (public.can_edit_order(id)) with check (public.can_edit_order(id));

create policy items_read on public.order_items for select to authenticated using (public.can_see_order(order_id));
create policy items_insert on public.order_items for insert to authenticated with check (public.can_edit_order(order_id));
create policy items_update on public.order_items for update to authenticated using (public.can_edit_order(order_id)) with check (public.can_edit_order(order_id));
create policy items_delete on public.order_items for delete to authenticated using (public.can_edit_order(order_id));

create policy pricing_read on public.order_pricing for select to authenticated
  using (public.has_perm('pricing', 'view') and public.can_see_order(order_id));

create policy assignments_read on public.order_assignments for select to authenticated using (public.can_see_order(order_id));
create policy events_read on public.order_events for select to authenticated using (public.can_see_order(order_id));

create policy files_read on public.order_files for select to authenticated using (
  public.can_see_order(order_id) and (
    public.has_perm('design', 'manage') or public.has_perm('orders', 'manage') or kind = 'photo'
    or (kind = 'artwork' and approved_at is not null and public.has_perm('design', 'view'))));
create policy files_insert on public.order_files for insert to authenticated with check (
  public.can_see_order(order_id) and uploaded_by = auth.uid()
  and (kind = 'photo' or public.has_perm('design', 'manage')));

create policy installation_read on public.installation_details for select to authenticated using (public.can_see_order(order_id));
create policy installation_write on public.installation_details for insert to authenticated with check (
  public.can_see_order(order_id) and (public.has_perm('orders', 'manage') or public.has_perm('installation', 'manage')));
create policy installation_update on public.installation_details for update to authenticated
  using (public.can_see_order(order_id) and (public.has_perm('orders', 'manage') or public.has_perm('installation', 'manage')))
  with check (public.can_see_order(order_id) and (public.has_perm('orders', 'manage') or public.has_perm('installation', 'manage')));

-- Base grants for signed-in users; RLS above decides which rows.
grant select on all tables in schema public to authenticated;
grant update on public.profiles, public.orders, public.customers, public.order_items, public.installation_details to authenticated;
grant insert on public.customers, public.order_items, public.order_files, public.installation_details, public.user_permissions to authenticated;
grant insert, update, delete on public.role_permissions, public.order_transitions to authenticated;
grant update, delete on public.user_permissions to authenticated;
grant delete on public.order_items to authenticated;
-- Never directly writable from the browser (functions only):
revoke insert, update, delete on public.audit_log, public.order_pricing, public.order_assignments, public.order_events, public.order_counters from authenticated;
-- Owner manages roles through the admin-users Edge Function; profiles fields that matter are audited.

-- Realtime: the owner dashboard refreshes when orders or events change.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders, public.order_events;
  end if;
end $$;
