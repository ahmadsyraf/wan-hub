-- Staff Management Stage C2: configurable KPIs.
-- Names, weights and targets are chosen by the Owner in the app; the starting list has weight 0 (not counted until set).
-- Automatic KPIs are measured in the app from attendance and job records; this migration stores the definitions and the
-- Owner's manual scores. Scores are only added, never edited or deleted.

create table public.kpi_definitions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  department text not null check (department in ('admin', 'designer', 'production', 'all')),
  kind text not null check (kind in ('auto', 'manual')),
  metric text check (metric in ('attendance', 'punctuality', 'on_time_delivery', 'quality')),
  weight numeric not null default 0 check (weight >= 0 and weight <= 1000),
  target numeric not null default 100 check (target > 0 and target <= 100),
  sort int not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((kind = 'auto' and metric is not null) or (kind = 'manual' and metric is null))
);
create unique index kpi_definitions_name_uq on public.kpi_definitions (department, lower(name));

create table public.kpi_scores (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  kpi_id uuid not null references public.kpi_definitions (id),
  period text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  score numeric not null check (score >= 0 and score <= 100),
  note text not null default '',
  scored_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index kpi_scores_user_idx on public.kpi_scores (user_id, period, kpi_id, created_at desc);

insert into public.kpi_definitions (name, department, kind, metric, sort) values
  ('Attendance', 'all', 'auto', 'attendance', 10),
  ('Punctuality', 'all', 'auto', 'punctuality', 20),
  ('On-time delivery', 'production', 'auto', 'on_time_delivery', 30),
  ('Work quality', 'production', 'auto', 'quality', 40),
  ('On-time delivery', 'designer', 'auto', 'on_time_delivery', 30),
  ('Work quality', 'designer', 'auto', 'quality', 40),
  ('Teamwork and attitude', 'all', 'manual', null, 50);

create function public.save_kpi_definition(p_id uuid, p_name text, p_department text, p_kind text, p_metric text, p_weight numeric, p_target numeric, p_sort int default 100, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can change KPIs'; end if;
  if p_id is null then
    insert into public.kpi_definitions (name, department, kind, metric, weight, target, sort, active)
    values (trim(p_name), p_department, p_kind, p_metric, p_weight, p_target, coalesce(p_sort, 100), coalesce(p_active, true)) returning id into v_id;
  else
    update public.kpi_definitions set name = trim(p_name), department = p_department, kind = p_kind, metric = p_metric, weight = p_weight, target = p_target,
      sort = coalesce(p_sort, sort), active = coalesce(p_active, active) where id = p_id returning id into v_id;
    if not found then raise exception 'KPI not found'; end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'This KPI already exists in that department';
end $$;

create function public.score_kpi(p_user uuid, p_kpi uuid, p_period text, p_score numeric, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can score KPIs'; end if;
  if not exists (select 1 from public.profiles where id = p_user and active and role <> 'owner') then raise exception 'Staff member not found'; end if;
  if not exists (select 1 from public.kpi_definitions where id = p_kpi and active and kind = 'manual') then raise exception 'Only an active manual KPI can be scored by hand'; end if;
  insert into public.kpi_scores (user_id, kpi_id, period, score, note) values (p_user, p_kpi, p_period, p_score, coalesce(trim(p_note), '')) returning id into v_id;
  return v_id;
end $$;

create trigger audit_kpi_definitions after insert or update or delete on public.kpi_definitions for each row execute function public.audit_row();
create trigger audit_kpi_scores after insert or update or delete on public.kpi_scores for each row execute function public.audit_row();

alter table public.kpi_definitions enable row level security;
alter table public.kpi_scores enable row level security;
create policy kpi_definitions_read on public.kpi_definitions for select to authenticated using (true);
create policy kpi_scores_read on public.kpi_scores for select to authenticated using (user_id = auth.uid() or public.is_owner());

revoke all on public.kpi_definitions, public.kpi_scores from public, anon, authenticated;
grant select on public.kpi_definitions, public.kpi_scores to authenticated; -- writes only through the functions
revoke all on function public.save_kpi_definition(uuid, text, text, text, text, numeric, numeric, int, boolean), public.score_kpi(uuid, uuid, text, numeric, text) from public, anon;
grant execute on function public.save_kpi_definition(uuid, text, text, text, text, numeric, numeric, int, boolean), public.score_kpi(uuid, uuid, text, numeric, text) to authenticated;
