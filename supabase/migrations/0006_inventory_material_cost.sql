-- WAN ADVERTISING HUB, Phase 2: Inventory and Material Cost. Additive only.
--
-- Inventory (module "inventory"): materials, quantities on hand, stock movements, low-stock alerts.
--   view     : see materials, quantities and movements
--   limited  : also record stock USED (optionally against an order they can see)
--   manage   : also add/edit materials, record stock RECEIVED and ADJUSTMENTS
-- Material Cost (module "material_cost", Owner only by role_cap): supplier prices, cost history,
-- markup / fixed selling price and margin. Costs live in separate tables that only the Owner can read,
-- so a staff member recording stock never receives a purchase price.
--
-- Proposed rule (not yet confirmed by the Owner): stock on hand can never go below zero. A usage
-- larger than the balance is refused; an Admin records stock received or an adjustment first.

create table public.material_categories (
  key text primary key,
  label text not null,
  sort int not null
);
insert into public.material_categories values
  ('boards', 'Boards Material', 10),
  ('finishing', 'Finishing Items', 20),
  ('printing', 'Printing Items', 30),
  ('hardware', 'Hardware Items', 40);

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  code text not null default '',
  name text not null check (length(trim(name)) > 0),
  category text not null references public.material_categories,
  unit text not null default 'pc' check (length(trim(unit)) > 0),
  low_stock_level numeric not null default 0 check (low_stock_level >= 0),
  on_hand numeric not null default 0 check (on_hand >= 0), -- changed only by record_stock_movement()
  active boolean not null default true,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index materials_code_idx on public.materials (lower(code)) where code <> '';

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials,
  kind text not null check (kind in ('received', 'used', 'adjusted')),
  qty numeric not null check (qty <> 0), -- signed: received > 0, used < 0, adjusted either way
  balance_after numeric not null,
  order_id uuid references public.orders on delete set null,
  note text not null default '',
  created_by uuid not null references public.profiles default auth.uid(),
  created_at timestamptz not null default now()
);
create index stock_movements_material_idx on public.stock_movements (material_id, created_at desc);
create index stock_movements_order_idx on public.stock_movements (order_id);

-- ---------- Owner only ----------
create table public.material_costs (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials on delete cascade,
  supplier text not null default '',
  unit_cost numeric not null check (unit_cost >= 0), -- RM per material unit
  effective_from date not null default (now() at time zone 'Asia/Kuala_Lumpur')::date,
  note text not null default '',
  created_by uuid references public.profiles default auth.uid(),
  created_at timestamptz not null default now()
);
create index material_costs_material_idx on public.material_costs (material_id, effective_from desc, created_at desc);

-- How the Owner wants to price a material: a fixed selling price per unit, or a markup % on the
-- current cost. Reference only: the calculator and orders do not use it until the Owner decides.
create table public.material_price_rules (
  material_id uuid primary key references public.materials on delete cascade,
  mode text not null check (mode in ('fixed', 'markup')),
  fixed_price numeric check (fixed_price >= 0),
  markup_pct numeric check (markup_pct >= 0),
  updated_at timestamptz not null default now(),
  check ((mode = 'fixed' and fixed_price is not null) or (mode = 'markup' and markup_pct is not null))
);

-- Cost snapshot of each usage, so job costs never change when prices change later.
create table public.stock_movement_costs (
  movement_id uuid primary key references public.stock_movements on delete cascade,
  unit_cost numeric, -- null when no cost was recorded for the material at that time
  amount numeric
);

create function public.material_unit_cost(p_material uuid, p_on date default null) returns numeric
language sql stable security definer set search_path = public as $$
  select unit_cost from public.material_costs
  where material_id = p_material
    and effective_from <= coalesce(p_on, (now() at time zone 'Asia/Kuala_Lumpur')::date)
  order by effective_from desc, created_at desc limit 1
$$;

-- ---------- Functions (the only way to change stock) ----------

create function public.save_material(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  m_id uuid := nullif(p ->> 'id', '')::uuid;
begin
  if not public.has_perm('inventory', 'manage') then raise exception 'You cannot edit materials'; end if;
  if coalesce(trim(p ->> 'name'), '') = '' then raise exception 'Material name is required'; end if;
  if m_id is null then
    insert into public.materials (code, name, category, unit, low_stock_level, notes)
    values (coalesce(trim(p ->> 'code'), ''), trim(p ->> 'name'), p ->> 'category', coalesce(nullif(trim(p ->> 'unit'), ''), 'pc'),
      coalesce((p ->> 'low_stock_level')::numeric, 0), coalesce(p ->> 'notes', ''))
    returning id into m_id;
  else
    update public.materials set
      code = coalesce(trim(p ->> 'code'), code), name = trim(p ->> 'name'), category = p ->> 'category',
      unit = coalesce(nullif(trim(p ->> 'unit'), ''), unit), low_stock_level = coalesce((p ->> 'low_stock_level')::numeric, low_stock_level),
      notes = coalesce(p ->> 'notes', notes), active = coalesce((p ->> 'active')::boolean, active), updated_at = now()
    where id = m_id;
    if not found then raise exception 'Material not found'; end if;
  end if;
  return m_id;
end $$;

create function public.record_stock_movement(p_material uuid, p_kind text, p_qty numeric, p_order uuid default null, p_note text default '')
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  m public.materials;
  delta numeric;
  mv_id uuid;
  c numeric;
begin
  if p_kind = 'used' then
    if not public.has_perm('inventory', 'limited') then raise exception 'You cannot record stock usage'; end if;
  elsif p_kind in ('received', 'adjusted') then
    if not public.has_perm('inventory', 'manage') then raise exception 'Only inventory managers can record stock received or adjustments'; end if;
  else
    raise exception 'Unknown movement type';
  end if;
  if p_qty is null or p_qty = 0 then raise exception 'Quantity must not be zero'; end if;
  if p_kind in ('received', 'used') and p_qty < 0 then raise exception 'Quantity must be more than zero'; end if;
  if p_kind = 'adjusted' and coalesce(trim(p_note), '') = '' then raise exception 'A reason is required for an adjustment'; end if;
  if p_order is not null and not public.can_see_order(p_order) then raise exception 'Order not found or no access'; end if;

  select * into m from public.materials where id = p_material for update;
  if m.id is null then raise exception 'Material not found'; end if;
  if not m.active and p_kind <> 'adjusted' then raise exception 'This material is no longer active'; end if;

  delta := case p_kind when 'used' then -p_qty else p_qty end;
  if m.on_hand + delta < 0 then
    raise exception 'Not enough stock: % % available. Ask an Admin to record stock received or an adjustment first.', m.on_hand, m.unit;
  end if;

  update public.materials set on_hand = on_hand + delta, updated_at = now() where id = p_material;
  insert into public.stock_movements (material_id, kind, qty, balance_after, order_id, note)
  values (p_material, p_kind, delta, m.on_hand + delta, case when p_kind = 'used' then p_order end, coalesce(trim(p_note), ''))
  returning id into mv_id;

  if p_kind = 'used' then
    c := public.material_unit_cost(p_material);
    insert into public.stock_movement_costs values (mv_id, c, case when c is null then null else round(c * p_qty, 2) end);
    if p_order is not null then
      insert into public.order_events (order_id, kind, note)
      values (p_order, 'update', 'Material used: ' || p_qty || ' ' || m.unit || ' ' || m.name);
      perform public.touch_order(p_order);
    end if;
  end if;
  return mv_id;
end $$;

-- Owner: add a supplier price (keeps history; never edits old rows).
create function public.add_material_cost(p_material uuid, p_supplier text, p_unit_cost numeric, p_from date default null, p_note text default '')
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('material_cost', 'full') then raise exception 'Only the Owner can manage material costs'; end if;
  if p_unit_cost is null or p_unit_cost < 0 then raise exception 'Cost must be zero or more'; end if;
  if not exists (select 1 from public.materials where id = p_material) then raise exception 'Material not found'; end if;
  insert into public.material_costs (material_id, supplier, unit_cost, effective_from, note)
  values (p_material, coalesce(trim(p_supplier), ''), p_unit_cost,
    coalesce(p_from, (now() at time zone 'Asia/Kuala_Lumpur')::date), coalesce(trim(p_note), ''));
end $$;

create function public.set_material_price_rule(p_material uuid, p_mode text, p_value numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('material_cost', 'full') then raise exception 'Only the Owner can manage selling rules'; end if;
  if p_mode is null then
    delete from public.material_price_rules where material_id = p_material;
    return;
  end if;
  if p_value is null or p_value < 0 then raise exception 'Value must be zero or more'; end if;
  insert into public.material_price_rules (material_id, mode, fixed_price, markup_pct, updated_at)
  values (p_material, p_mode, case when p_mode = 'fixed' then p_value end, case when p_mode = 'markup' then p_value end, now())
  on conflict (material_id) do update set mode = excluded.mode, fixed_price = excluded.fixed_price,
    markup_pct = excluded.markup_pct, updated_at = now();
end $$;

-- Owner: current cost, selling rule and margin for every material in one call.
create function public.get_material_cost_overview() returns table (
  material_id uuid, unit_cost numeric, supplier text, effective_from date,
  mode text, fixed_price numeric, markup_pct numeric, selling_price numeric, margin_pct numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('material_cost', 'full') then raise exception 'Only the Owner can see material costs'; end if;
  return query
  with cur as (
    select distinct on (mc.material_id) mc.material_id, mc.unit_cost, mc.supplier, mc.effective_from
    from public.material_costs mc
    where mc.effective_from <= (now() at time zone 'Asia/Kuala_Lumpur')::date
    order by mc.material_id, mc.effective_from desc, mc.created_at desc
  ), priced as (
    select m.id, cur.unit_cost, cur.supplier, cur.effective_from, r.mode, r.fixed_price, r.markup_pct,
      case when r.mode = 'fixed' then r.fixed_price
           when r.mode = 'markup' and cur.unit_cost is not null then round(cur.unit_cost * (1 + r.markup_pct / 100), 2) end as sp
    from public.materials m
    left join cur on cur.material_id = m.id
    left join public.material_price_rules r on r.material_id = m.id
  )
  select p.id, p.unit_cost, p.supplier, p.effective_from, p.mode, p.fixed_price, p.markup_pct, p.sp,
    case when p.sp > 0 and p.unit_cost is not null then round((p.sp - p.unit_cost) / p.sp * 100, 1) end
  from priced p;
end $$;

-- ---------- Audit ----------
create trigger audit_materials after insert or update or delete on public.materials for each row execute function public.audit_row();
create trigger audit_stock_movements after insert on public.stock_movements for each row execute function public.audit_row();
create trigger audit_material_costs after insert or update or delete on public.material_costs for each row execute function public.audit_row();
create trigger audit_material_price_rules after insert or update or delete on public.material_price_rules for each row execute function public.audit_row();

-- ---------- Row Level Security ----------
alter table public.material_categories enable row level security;
alter table public.materials enable row level security;
alter table public.stock_movements enable row level security;
alter table public.material_costs enable row level security;
alter table public.material_price_rules enable row level security;
alter table public.stock_movement_costs enable row level security;

create policy material_categories_read on public.material_categories for select to authenticated using (public.current_profile() is not null);
create policy materials_read on public.materials for select to authenticated using (public.has_perm('inventory', 'view'));
-- Movements: inventory viewers see all; anyone who can see an order sees the usage recorded on it (quantities only).
create policy stock_movements_read on public.stock_movements for select to authenticated using (
  public.has_perm('inventory', 'view') or (order_id is not null and public.can_see_order(order_id)));
create policy material_costs_owner on public.material_costs for select to authenticated using (public.has_perm('material_cost', 'full'));
create policy material_price_rules_owner on public.material_price_rules for select to authenticated using (public.has_perm('material_cost', 'full'));
create policy stock_movement_costs_owner on public.stock_movement_costs for select to authenticated using (public.has_perm('material_cost', 'full'));

revoke all on public.material_categories, public.materials, public.stock_movements, public.material_costs,
  public.material_price_rules, public.stock_movement_costs from public, anon, authenticated;
grant select on public.material_categories, public.materials, public.stock_movements, public.material_costs,
  public.material_price_rules, public.stock_movement_costs to authenticated;
-- All writes go through the functions above.

revoke all on function public.material_unit_cost(uuid, date) from public, anon, authenticated; -- internal only
revoke all on function public.save_material(jsonb), public.record_stock_movement(uuid, text, numeric, uuid, text),
  public.add_material_cost(uuid, text, numeric, date, text), public.set_material_price_rule(uuid, text, numeric),
  public.get_material_cost_overview() from public, anon;
grant execute on function public.save_material(jsonb), public.record_stock_movement(uuid, text, numeric, uuid, text),
  public.add_material_cost(uuid, text, numeric, date, text), public.set_material_price_rule(uuid, text, numeric),
  public.get_material_cost_overview() to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.materials, public.stock_movements;
  end if;
end $$;
