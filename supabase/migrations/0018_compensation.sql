-- Staff Management Stage E: compensation records (salary bands, salary history, bonuses).
-- Nothing here is automatic and nothing is assumed: band ranges, increments and bonuses are typed in by the Owner.
-- Recording a salary change or a bonus IS the Owner's approval. It does not change payslips: payroll still uses the basic
-- pay the Owner enters on each payslip (the current salary here is shown as a reference).
-- Staff see only their OWN salary history and bonuses. Admin sees nothing. History is never edited or deleted.

create table public.salary_bands (
  id uuid primary key default gen_random_uuid(),
  level_id uuid not null unique references public.career_levels (id),
  min_salary numeric(12, 2) not null check (min_salary >= 0),
  max_salary numeric(12, 2) not null,
  updated_at timestamptz not null default now(),
  check (max_salary >= min_salary and max_salary <= 1000000)
);

create table public.salary_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  effective_date date not null,
  old_amount numeric(12, 2) check (old_amount is null or old_amount >= 0),
  new_amount numeric(12, 2) not null check (new_amount > 0 and new_amount <= 1000000),
  kind text not null check (kind in ('initial', 'increment', 'promotion', 'adjustment')),
  level_id uuid references public.career_levels (id), -- the level involved in a promotion, if any
  reason text not null check (length(trim(reason)) > 0 and length(reason) <= 1000),
  approved_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index salary_changes_user_idx on public.salary_changes (user_id, effective_date desc, created_at desc);

create table public.bonuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  awarded_on date not null,
  amount numeric(12, 2) not null check (amount > 0 and amount <= 1000000),
  reason text not null check (length(trim(reason)) > 0 and length(reason) <= 1000),
  approved_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index bonuses_user_idx on public.bonuses (user_id, awarded_on desc);

create function public.save_salary_band(p_level uuid, p_min numeric, p_max numeric) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can set salary bands'; end if;
  if not exists (select 1 from public.career_levels where id = p_level) then raise exception 'Level not found'; end if;
  if p_min is null or p_max is null or p_min < 0 or p_max < p_min then raise exception 'The highest salary must not be below the lowest'; end if;
  insert into public.salary_bands (level_id, min_salary, max_salary) values (p_level, p_min, p_max)
  on conflict (level_id) do update set min_salary = excluded.min_salary, max_salary = excluded.max_salary, updated_at = now()
  returning id into v_id;
  return v_id;
end $$;

create function public.record_salary_change(p_user uuid, p_effective date, p_new numeric, p_kind text, p_level uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_old numeric;
begin
  if not public.is_owner() then raise exception 'Only the Owner can record a salary change'; end if;
  if not exists (select 1 from public.profiles where id = p_user and active and role <> 'owner') then raise exception 'Staff member not found'; end if;
  if p_new is null or p_new <= 0 then raise exception 'The new salary must be above zero'; end if;
  if p_effective is null or p_effective > (now() at time zone 'Asia/Kuala_Lumpur')::date + 366 then raise exception 'Invalid effective date'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Please give a reason'; end if;
  if p_level is not null and not exists (select 1 from public.career_levels where id = p_level) then raise exception 'Level not found'; end if;
  select new_amount into v_old from public.salary_changes where user_id = p_user and effective_date <= p_effective order by effective_date desc, created_at desc limit 1;
  insert into public.salary_changes (user_id, effective_date, old_amount, new_amount, kind, level_id, reason)
  values (p_user, p_effective, v_old, p_new, p_kind, p_level, trim(p_reason)) returning id into v_id;
  return v_id;
end $$;

create function public.record_bonus(p_user uuid, p_awarded_on date, p_amount numeric, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can record a bonus'; end if;
  if not exists (select 1 from public.profiles where id = p_user and active and role <> 'owner') then raise exception 'Staff member not found'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'The bonus must be above zero'; end if;
  if p_awarded_on is null or p_awarded_on > (now() at time zone 'Asia/Kuala_Lumpur')::date then raise exception 'The date cannot be in the future'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Please give a reason'; end if;
  insert into public.bonuses (user_id, awarded_on, amount, reason) values (p_user, p_awarded_on, p_amount, trim(p_reason)) returning id into v_id;
  return v_id;
end $$;

create trigger audit_salary_bands after insert or update or delete on public.salary_bands for each row execute function public.audit_row();
create trigger audit_salary_changes after insert or update or delete on public.salary_changes for each row execute function public.audit_row();
create trigger audit_bonuses after insert or update or delete on public.bonuses for each row execute function public.audit_row();

alter table public.salary_bands enable row level security;
alter table public.salary_changes enable row level security;
alter table public.bonuses enable row level security;
create policy salary_bands_read on public.salary_bands for select to authenticated using (public.is_owner()); -- bands reveal pay ranges: Owner only
create policy salary_changes_read on public.salary_changes for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy bonuses_read on public.bonuses for select to authenticated using (user_id = auth.uid() or public.is_owner());

revoke all on public.salary_bands, public.salary_changes, public.bonuses from public, anon, authenticated;
grant select on public.salary_bands, public.salary_changes, public.bonuses to authenticated; -- writes only through the functions
revoke all on function public.save_salary_band(uuid, numeric, numeric), public.record_salary_change(uuid, date, numeric, text, uuid, text), public.record_bonus(uuid, date, numeric, text) from public, anon;
grant execute on function public.save_salary_band(uuid, numeric, numeric), public.record_salary_change(uuid, date, numeric, text, uuid, text), public.record_bonus(uuid, date, numeric, text) to authenticated;
