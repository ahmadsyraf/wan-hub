-- Staff Management Stage D: career levels (junior to senior).
-- Roles never change; only the level does. Level names and the suggested criteria are set by the Owner (nothing assumed).
-- A level change is always recorded by the Owner with a reason; history is kept and never edited. It does not change salary.

create table public.career_levels (
  id uuid primary key default gen_random_uuid(),
  department text not null check (department in ('admin', 'designer', 'production', 'all')),
  name text not null check (length(trim(name)) between 1 and 100),
  rank int not null check (rank between 1 and 50),
  description text not null default '' check (length(description) <= 1000),
  min_months int check (min_months is null or min_months between 0 and 240),
  min_kpi numeric check (min_kpi is null or min_kpi between 0 and 100),
  min_avg_skill numeric check (min_avg_skill is null or min_avg_skill between 0 and 5),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index career_levels_name_uq on public.career_levels (department, lower(name));

create table public.staff_levels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  level_id uuid not null references public.career_levels (id),
  effective_date date not null,
  reason text not null check (length(trim(reason)) > 0 and length(reason) <= 1000),
  approved_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index staff_levels_user_idx on public.staff_levels (user_id, effective_date desc, created_at desc);

insert into public.career_levels (department, name, rank)
select d, n, r from unnest(array['admin', 'designer', 'production']) d, (values ('Junior', 1), ('Senior', 2)) v (n, r);

create function public.save_career_level(p_id uuid, p_department text, p_name text, p_rank int, p_description text, p_min_months int, p_min_kpi numeric, p_min_avg_skill numeric, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can change career levels'; end if;
  if p_id is null then
    insert into public.career_levels (department, name, rank, description, min_months, min_kpi, min_avg_skill, active)
    values (p_department, trim(p_name), p_rank, coalesce(trim(p_description), ''), p_min_months, p_min_kpi, p_min_avg_skill, coalesce(p_active, true)) returning id into v_id;
  else
    update public.career_levels set department = p_department, name = trim(p_name), rank = p_rank, description = coalesce(trim(p_description), ''),
      min_months = p_min_months, min_kpi = p_min_kpi, min_avg_skill = p_min_avg_skill, active = coalesce(p_active, active)
    where id = p_id returning id into v_id;
    if not found then raise exception 'Level not found'; end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'This level already exists in that department';
end $$;

create function public.set_staff_level(p_user uuid, p_level uuid, p_effective date, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_role text; v_dept text;
begin
  if not public.is_owner() then raise exception 'Only the Owner can change a staff level'; end if;
  select role into v_role from public.profiles where id = p_user and active and role <> 'owner';
  if v_role is null then raise exception 'Staff member not found'; end if;
  select department into v_dept from public.career_levels where id = p_level and active;
  if v_dept is null then raise exception 'Level not found or retired'; end if;
  if v_dept <> 'all' and v_dept <> v_role then raise exception 'This level belongs to a different department'; end if;
  if p_effective is null or p_effective > (now() at time zone 'Asia/Kuala_Lumpur')::date then raise exception 'The effective date cannot be in the future'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Please give a reason'; end if;
  insert into public.staff_levels (user_id, level_id, effective_date, reason) values (p_user, p_level, p_effective, trim(p_reason)) returning id into v_id;
  return v_id;
end $$;

create trigger audit_career_levels after insert or update or delete on public.career_levels for each row execute function public.audit_row();
create trigger audit_staff_levels after insert or update or delete on public.staff_levels for each row execute function public.audit_row();

alter table public.career_levels enable row level security;
alter table public.staff_levels enable row level security;
create policy career_levels_read on public.career_levels for select to authenticated using (true);
create policy staff_levels_read on public.staff_levels for select to authenticated using (user_id = auth.uid() or public.is_owner());

revoke all on public.career_levels, public.staff_levels from public, anon, authenticated;
grant select on public.career_levels, public.staff_levels to authenticated; -- writes only through the functions
revoke all on function public.save_career_level(uuid, text, text, int, text, int, numeric, numeric, boolean), public.set_staff_level(uuid, uuid, date, text) from public, anon;
grant execute on function public.save_career_level(uuid, text, text, int, text, int, numeric, numeric, boolean), public.set_staff_level(uuid, uuid, date, text) to authenticated;
