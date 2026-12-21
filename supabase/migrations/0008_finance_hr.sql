-- WAN ADVERTISING HUB, Phase 4: Finance (Owner only) and advanced HR. Additive only.
--
-- Confirmed by the Owner (21 Dec 2026, "ok ikut cadangan"):
--   * Revenue is counted in the month an order is Completed (order total after discount).
--   * Job cost = materials used on the job at their cost on the day of use (stock_movement_costs, Phase 2)
--     + other direct costs the Owner enters per job (order_costs).
--   * Payroll, EPF (KWSP), SOCSO (PERKESO), EIS and PCB are NOT built: they need separately confirmed rules.
--   * Leave entitlement: the Owner enters each person's days per year; there is no default number.
-- Material purchases are not entered as expenses (materials count when used on a job), so nothing is counted twice.
-- Performance is a factual record per person, not a score or ranking. Late jobs where the customer caused the delay
-- are shown apart and never counted against the staff member.

-- ---------------------------------------------------------------------------
-- Finance (module "finance": Owner only by role_cap)
-- ---------------------------------------------------------------------------
create table public.expense_categories (
  key text primary key,
  label text not null,
  sort int not null
);
insert into public.expense_categories values
  ('rent', 'Rent', 10), ('utilities', 'Utilities (electric, water, internet)', 20), ('salaries', 'Salaries paid (entered manually)', 30),
  ('transport', 'Transport & fuel', 40), ('equipment', 'Equipment & maintenance', 50), ('marketing', 'Marketing', 60),
  ('fees', 'Bank, licence & professional fees', 70), ('other', 'Other', 99);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  expense_date date not null,
  category text not null references public.expense_categories,
  description text not null check (length(trim(description)) > 0),
  amount numeric not null check (amount > 0),
  supplier text not null default '',
  note text not null default '',
  created_by uuid references public.profiles default auth.uid(),
  created_at timestamptz not null default now()
);
create index expenses_date_idx on public.expenses (expense_date);

create table public.order_costs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  description text not null check (length(trim(description)) > 0),
  amount numeric not null check (amount > 0),
  created_by uuid references public.profiles default auth.uid(),
  created_at timestamptz not null default now()
);
create index order_costs_order_idx on public.order_costs (order_id);

-- When an order was completed (latest change to "completed").
create function public.order_completed_at(p_order uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select max(created_at) from public.order_events where order_id = p_order and kind = 'status' and to_status = 'completed'
$$;

-- One row per completed order in [p_from, p_to] (Malaysia dates).
create function public.get_job_profitability(p_from date, p_to date) returns table (
  order_id uuid, order_no text, title text, customer_name text, completed_at timestamptz, deadline timestamptz,
  revenue numeric, amount_paid numeric, material_cost numeric, uncosted_usage int, other_cost numeric, profit numeric, margin_pct numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('finance', 'full') then raise exception 'Only the Owner can see finance'; end if;
  return query
  with done as (
    select o.*, public.order_completed_at(o.id) as c_at from public.orders o where o.status = 'completed'
  ), j as (
    select d.id, d.order_no, d.title, d.customer_name, d.c_at, d.deadline,
      coalesce(p.total, 0) as rev, coalesce(p.amount_paid, 0) as paid,
      coalesce((select sum(c.amount) from public.stock_movements m join public.stock_movement_costs c on c.movement_id = m.id where m.order_id = d.id), 0) as mat,
      (select count(*)::int from public.stock_movements m join public.stock_movement_costs c on c.movement_id = m.id where m.order_id = d.id and c.amount is null) as unc,
      coalesce((select sum(amount) from public.order_costs oc where oc.order_id = d.id), 0) as oth
    from done d left join public.order_pricing p on p.order_id = d.id
    where (d.c_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to
  )
  select j.id, j.order_no, j.title, j.customer_name, j.c_at, j.deadline, j.rev, j.paid, j.mat, j.unc, j.oth,
    j.rev - j.mat - j.oth, case when j.rev > 0 then round((j.rev - j.mat - j.oth) / j.rev * 100, 1) end
  from j order by j.c_at;
end $$;

-- Monthly totals for months overlapping [p_from, p_to].
create function public.get_finance_summary(p_from date, p_to date) returns table (
  month text, revenue numeric, material_cost numeric, other_job_cost numeric, gross_profit numeric, expenses numeric, net_profit numeric, jobs int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('finance', 'full') then raise exception 'Only the Owner can see finance'; end if;
  return query
  with months as (
    select to_char(g, 'YYYY-MM') as m from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') g
  ), jobs as (
    select to_char(gp.completed_at at time zone 'Asia/Kuala_Lumpur', 'YYYY-MM') as m, gp.revenue as rv, gp.material_cost as mc, gp.other_cost as oc
    from public.get_job_profitability(date_trunc('month', p_from)::date, (date_trunc('month', p_to) + interval '1 month - 1 day')::date) gp
  ), ex as (
    select to_char(expense_date, 'YYYY-MM') as m, sum(amount) as amt from public.expenses group by 1
  )
  select ms.m,
    coalesce(sum(j.rv), 0), coalesce(sum(j.mc), 0), coalesce(sum(j.oc), 0),
    coalesce(sum(j.rv - j.mc - j.oc), 0),
    coalesce((select ex.amt from ex where ex.m = ms.m), 0),
    coalesce(sum(j.rv - j.mc - j.oc), 0) - coalesce((select ex.amt from ex where ex.m = ms.m), 0),
    count(j.m)::int
  from months ms left join jobs j on j.m = ms.m
  group by ms.m order by ms.m;
end $$;

-- Money still to collect on orders that are not cancelled.
create function public.get_outstanding() returns table (order_id uuid, order_no text, title text, customer_name text, status text, total numeric, amount_paid numeric, balance numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('finance', 'full') then raise exception 'Only the Owner can see finance'; end if;
  return query
  select o.id, o.order_no, o.title, o.customer_name, o.status, p.total, p.amount_paid, p.total - p.amount_paid
  from public.orders o join public.order_pricing p on p.order_id = o.id
  where o.status <> 'cancelled' and p.total - p.amount_paid > 0
  order by o.created_at;
end $$;

create function public.save_expense(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  e_id uuid := nullif(p ->> 'id', '')::uuid;
begin
  if not public.has_perm('finance', 'full') then raise exception 'Only the Owner can manage finance'; end if;
  if e_id is null then
    insert into public.expenses (expense_date, category, description, amount, supplier, note)
    values ((p ->> 'expense_date')::date, p ->> 'category', trim(p ->> 'description'), (p ->> 'amount')::numeric,
      coalesce(trim(p ->> 'supplier'), ''), coalesce(trim(p ->> 'note'), ''))
    returning id into e_id;
  else
    update public.expenses set expense_date = (p ->> 'expense_date')::date, category = p ->> 'category', description = trim(p ->> 'description'),
      amount = (p ->> 'amount')::numeric, supplier = coalesce(trim(p ->> 'supplier'), ''), note = coalesce(trim(p ->> 'note'), '')
    where id = e_id;
    if not found then raise exception 'Expense not found'; end if;
  end if;
  return e_id;
end $$;

create function public.delete_expense(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('finance', 'full') then raise exception 'Only the Owner can manage finance'; end if;
  delete from public.expenses where id = p_id;
end $$;

create function public.add_order_cost(p_order uuid, p_description text, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('finance', 'full') then raise exception 'Only the Owner can manage job costs'; end if;
  insert into public.order_costs (order_id, description, amount) values (p_order, trim(p_description), p_amount);
end $$;

create function public.delete_order_cost(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('finance', 'full') then raise exception 'Only the Owner can manage job costs'; end if;
  delete from public.order_costs where id = p_id;
end $$;

-- ---------------------------------------------------------------------------
-- Advanced HR: employee details, leave entitlement, skills and training
-- Staff read their own rows; only the Owner writes. No salary or payroll fields (not confirmed).
-- ---------------------------------------------------------------------------
create table public.staff_details (
  user_id uuid primary key references public.profiles on delete cascade,
  start_date date,
  employment_type text not null default '' check (employment_type in ('', 'full_time', 'part_time', 'contract', 'intern')),
  emergency_contact_name text not null default '',
  emergency_contact_phone text not null default '',
  updated_at timestamptz not null default now()
);

create table public.leave_entitlements (
  user_id uuid not null references public.profiles on delete cascade,
  year int not null check (year between 2020 and 2100),
  leave_type text not null check (leave_type in ('annual', 'medical', 'emergency', 'unpaid')),
  days numeric not null check (days >= 0 and days <= 366),
  primary key (user_id, year, leave_type)
);

create table public.staff_skills (
  user_id uuid not null references public.profiles on delete cascade,
  skill text not null check (length(trim(skill)) > 0),
  level text not null check (level in ('learning', 'can_do', 'can_teach')),
  note text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, skill)
);

create table public.staff_training (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  title text not null check (length(trim(title)) > 0),
  training_date date not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Performance record per person for [p_from, p_to]. Owner: everyone. Others: themselves only.
create function public.get_staff_performance(p_from date, p_to date) returns table (
  user_id uuid, job_type text, completed int, on_time int, late_customer int, late_other int, no_deadline int, steps_done int)
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  own boolean := public.is_owner();
begin
  if public.current_profile() is null then raise exception 'Not signed in'; end if;
  return query
  with done as (
    select o.id, o.deadline, public.order_completed_at(o.id) as c_at,
      exists (select 1 from public.order_events e where e.order_id = o.id and e.kind = 'delay' and e.delay_reason in ('customer_approval', 'customer_other')) as cust_delay
    from public.orders o where o.status = 'completed'
  ), jobs as (
    select a.user_id as u, a.job_type as jt, d.*
    from done d join public.order_assignments a on a.order_id = d.id
    where (d.c_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to and (own or a.user_id = me)
  ), steps as (
    select s.done_by as u, count(*)::int as n from public.order_production_steps s
    where s.done_by is not null and (s.done_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to and (own or s.done_by = me)
    group by s.done_by
  )
  select j.u, j.jt, count(*)::int,
    count(*) filter (where j.deadline is not null and j.c_at <= j.deadline)::int,
    count(*) filter (where j.deadline is not null and j.c_at > j.deadline and j.cust_delay)::int,
    count(*) filter (where j.deadline is not null and j.c_at > j.deadline and not j.cust_delay)::int,
    count(*) filter (where j.deadline is null)::int,
    case when j.jt = 'production' then coalesce((select n from steps where steps.u = j.u), 0) else 0 end
  from jobs j group by j.u, j.jt
  union all
  select s.u, 'production', 0, 0, 0, 0, 0, s.n from steps s
  where not exists (select 1 from jobs j where j.u = s.u and j.jt = 'production');
end $$;

-- ---------------------------------------------------------------------------
-- Audit, RLS, grants
-- ---------------------------------------------------------------------------
create trigger audit_expenses after insert or update or delete on public.expenses for each row execute function public.audit_row();
create trigger audit_order_costs after insert or update or delete on public.order_costs for each row execute function public.audit_row();
create trigger audit_staff_details after insert or update or delete on public.staff_details for each row execute function public.audit_row();
create trigger audit_leave_entitlements after insert or update or delete on public.leave_entitlements for each row execute function public.audit_row();
create trigger audit_staff_skills after insert or update or delete on public.staff_skills for each row execute function public.audit_row();
create trigger audit_staff_training after insert or update or delete on public.staff_training for each row execute function public.audit_row();

alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;
alter table public.order_costs enable row level security;
alter table public.staff_details enable row level security;
alter table public.leave_entitlements enable row level security;
alter table public.staff_skills enable row level security;
alter table public.staff_training enable row level security;

create policy expense_categories_read on public.expense_categories for select to authenticated using (public.has_perm('finance', 'full'));
create policy expenses_owner on public.expenses for select to authenticated using (public.has_perm('finance', 'full'));
create policy order_costs_owner on public.order_costs for select to authenticated using (public.has_perm('finance', 'full'));

create policy staff_details_read on public.staff_details for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy staff_details_owner on public.staff_details for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy leave_ent_read on public.leave_entitlements for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy leave_ent_owner on public.leave_entitlements for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy skills_read on public.staff_skills for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy skills_owner on public.staff_skills for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy training_read on public.staff_training for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy training_owner on public.staff_training for all to authenticated using (public.is_owner()) with check (public.is_owner());

revoke all on public.expense_categories, public.expenses, public.order_costs, public.staff_details, public.leave_entitlements,
  public.staff_skills, public.staff_training from public, anon, authenticated;
grant select on public.expense_categories, public.expenses, public.order_costs to authenticated; -- writes via functions
grant select, insert, update, delete on public.staff_details, public.leave_entitlements, public.staff_skills, public.staff_training to authenticated;

revoke all on function public.order_completed_at(uuid) from public, anon, authenticated; -- internal
revoke all on function public.get_job_profitability(date, date), public.get_finance_summary(date, date), public.get_outstanding(),
  public.save_expense(jsonb), public.delete_expense(uuid), public.add_order_cost(uuid, text, numeric), public.delete_order_cost(uuid),
  public.get_staff_performance(date, date) from public, anon;
grant execute on function public.get_job_profitability(date, date), public.get_finance_summary(date, date), public.get_outstanding(),
  public.save_expense(jsonb), public.delete_expense(uuid), public.add_order_cost(uuid, text, numeric), public.delete_order_cost(uuid),
  public.get_staff_performance(date, date) to authenticated;
