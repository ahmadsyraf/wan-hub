-- Staff Management, Stage B (21 Dec 2026). Additions only; nothing existing is dropped or renamed.
--   1. Employee profile fields on staff_details: employee number, employment status, end date, supervisor.
--   2. Working schedules per person, kept as history (a change is a new row with an effective date).
--   3. Overtime requests: staff ask, the Owner approves. Nothing here changes payroll or lateness rules.
-- Salary, KPI and career data come in later stages.

-- ---------------------------------------------------------------------------
-- 1. Employee profile
-- ---------------------------------------------------------------------------
alter table public.staff_details
  add column employee_no text not null default '' check (employee_no = '' or employee_no ~ '^[A-Za-z0-9-]{1,20}$'),
  add column employment_status text not null default 'confirmed' check (employment_status in ('probation', 'confirmed', 'resigned', 'terminated')),
  add column end_date date,
  add column supervisor_id uuid references public.profiles on delete restrict;

create unique index staff_details_employee_no_key on public.staff_details (upper(employee_no)) where employee_no <> '';

create function public.staff_details_guard() returns trigger
language plpgsql as $$
begin
  if new.supervisor_id = new.user_id then raise exception 'A person cannot be their own supervisor'; end if;
  if new.employment_status in ('resigned', 'terminated') and new.end_date is null then
    raise exception 'Set the last working day before marking someone as resigned or terminated';
  end if;
  if new.end_date is not null and new.start_date is not null and new.end_date < new.start_date then
    raise exception 'The last working day cannot be before the start date';
  end if;
  return new;
end $$;
create trigger staff_details_guard before insert or update on public.staff_details for each row execute function public.staff_details_guard();

-- ---------------------------------------------------------------------------
-- 2. Working schedule (history)
-- ---------------------------------------------------------------------------
create table public.staff_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete restrict,
  effective_from date not null,
  work_days smallint[] not null check (cardinality(work_days) between 1 and 7 and work_days <@ array[1,2,3,4,5,6,7]::smallint[]), -- ISO: 1 = Monday ... 7 = Sunday
  start_time time not null,
  end_time time not null,
  note text not null default '',
  created_by uuid references public.profiles default auth.uid(),
  created_at timestamptz not null default now(),
  check (end_time > start_time),
  unique (user_id, effective_from)
);
create index staff_schedules_user_idx on public.staff_schedules (user_id, effective_from desc);

create function public.set_staff_schedule(p_user uuid, p_from date, p_days smallint[], p_start time, p_end time, p_note text default '')
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can set a working schedule'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'Staff not found'; end if;
  if exists (select 1 from public.staff_schedules where user_id = p_user and effective_from = p_from) then
    raise exception 'A schedule already starts on this date. Choose a later date; earlier schedules are kept as history';
  end if;
  insert into public.staff_schedules (user_id, effective_from, work_days, start_time, end_time, note)
  values (p_user, p_from, p_days, p_start, p_end, coalesce(trim(p_note), '')) returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Overtime requests
-- ---------------------------------------------------------------------------
create table public.overtime_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete restrict default auth.uid(),
  work_date date not null,
  requested_min int not null check (requested_min between 15 and 720),
  reason text not null check (length(trim(reason)) > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  approved_min int check (approved_min between 0 and 720),
  decided_by uuid references public.profiles,
  decided_at timestamptz,
  decision_note text not null default '',
  created_at timestamptz not null default now(),
  check ((status = 'approved') = (approved_min is not null))
);
create index overtime_requests_user_idx on public.overtime_requests (user_id, work_date desc);
create index overtime_requests_status_idx on public.overtime_requests (status, created_at desc);
create unique index overtime_one_open_per_day on public.overtime_requests (user_id, work_date) where status in ('pending', 'approved');

create function public.request_overtime(p_date date, p_minutes int, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if public.current_profile() is null then raise exception 'Not signed in'; end if;
  if p_date > public.kl_today() then raise exception 'Overtime can only be requested for today or an earlier day'; end if;
  if p_date < public.kl_today() - 31 then raise exception 'Too long ago. Ask the Owner to record it'; end if;
  insert into public.overtime_requests (user_id, work_date, requested_min, reason)
  values (auth.uid(), p_date, p_minutes, coalesce(trim(p_reason), '')) returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'You already have an overtime request for this day';
end $$;

create function public.cancel_overtime(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.overtime_requests set status = 'cancelled' where id = p_id and user_id = auth.uid() and status = 'pending';
  if not found then raise exception 'Only your own pending request can be cancelled'; end if;
end $$;

create function public.decide_overtime(p_id uuid, p_approve boolean, p_minutes int default null, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare r public.overtime_requests;
begin
  if not public.is_owner() then raise exception 'Only the Owner can approve overtime'; end if;
  select * into r from public.overtime_requests where id = p_id and status = 'pending' for update;
  if not found then raise exception 'Request not found or already decided'; end if;
  update public.overtime_requests set
    status = case when p_approve then 'approved' else 'rejected' end,
    approved_min = case when p_approve then coalesce(p_minutes, r.requested_min) else null end,
    decided_by = auth.uid(), decided_at = now(), decision_note = coalesce(trim(p_note), '')
  where id = p_id;
end $$;

-- ---------------------------------------------------------------------------
-- Audit, RLS, grants
-- ---------------------------------------------------------------------------
create trigger audit_staff_schedules after insert or update or delete on public.staff_schedules for each row execute function public.audit_row();
create trigger audit_overtime_requests after insert or update or delete on public.overtime_requests for each row execute function public.audit_row();

alter table public.staff_schedules enable row level security;
alter table public.overtime_requests enable row level security;
create policy staff_schedules_read on public.staff_schedules for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy overtime_read on public.overtime_requests for select to authenticated using (user_id = auth.uid() or public.is_owner());

revoke all on public.staff_schedules, public.overtime_requests from public, anon, authenticated;
grant select on public.staff_schedules, public.overtime_requests to authenticated; -- writes only through the functions

revoke all on function public.set_staff_schedule(uuid, date, smallint[], time, time, text), public.request_overtime(date, int, text),
  public.cancel_overtime(uuid), public.decide_overtime(uuid, boolean, int, text) from public, anon;
grant execute on function public.set_staff_schedule(uuid, date, smallint[], time, time, text), public.request_overtime(date, int, text),
  public.cancel_overtime(uuid), public.decide_overtime(uuid, boolean, int, text) to authenticated;
