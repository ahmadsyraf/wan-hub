-- WAN ADVERTISING HUB: schedule calendar (busy-day colours on date pickers).
-- Additive only. Colours are a warning: nothing here blocks saving a date.
--
-- Counting (per Malaysia calendar day):
--   printing     = open orders due that day with a "printing" step not done yet
--   operating    = open orders due that day with any other step not done yet
--   installation = installations scheduled that day (order not cancelled)
-- A day is yellow from *_yellow jobs and red from *_red jobs. The Owner sets these.

create table public.schedule_settings (
  id int primary key default 1 check (id = 1),
  printing_yellow int not null default 4,
  printing_red int not null default 11,
  operating_yellow int not null default 3,
  operating_red int not null default 5,
  installation_yellow int not null default 2,
  installation_red int not null default 3,
  closed_dates date[] not null default '{}',
  updated_at timestamptz not null default now(),
  check (printing_yellow >= 1 and printing_red > printing_yellow),
  check (operating_yellow >= 1 and operating_red > operating_yellow),
  check (installation_yellow >= 1 and installation_red > installation_yellow)
);
insert into public.schedule_settings default values;

create trigger audit_schedule_settings after insert or update or delete on public.schedule_settings for each row execute function public.audit_row();

alter table public.schedule_settings enable row level security;
create policy schedule_settings_read on public.schedule_settings for select to authenticated using (public.current_profile() is not null);
create policy schedule_settings_owner on public.schedule_settings for update to authenticated using (public.is_owner()) with check (public.is_owner());
revoke all on public.schedule_settings from public, anon, authenticated;
grant select, update on public.schedule_settings to authenticated;

-- Counts only, no order details, so any signed-in staff member may read them.
create function public.get_schedule_load(p_from date, p_to date, p_exclude uuid default null)
returns table (day date, printing int, operating int, installation int)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_profile() is null then raise exception 'Not signed in'; end if;
  if p_to < p_from or p_to - p_from > 62 then raise exception 'Date range must be 0 to 62 days'; end if;
  return query
  with due as (
    select (o.deadline at time zone 'Asia/Kuala_Lumpur')::date as d,
      exists (select 1 from public.order_production_steps s where s.order_id = o.id and s.step = 'printing' and s.done_at is null) as p,
      exists (select 1 from public.order_production_steps s where s.order_id = o.id and s.step <> 'printing' and s.done_at is null) as op
    from public.orders o
    where o.deadline is not null and o.status not in ('completed', 'cancelled')
      and (p_exclude is null or o.id <> p_exclude)
      and (o.deadline at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to
  ), inst as (
    select (i.scheduled_at at time zone 'Asia/Kuala_Lumpur')::date as d
    from public.installation_details i join public.orders o on o.id = i.order_id
    where i.scheduled_at is not null and o.needs_installation and o.status <> 'cancelled'
      and (p_exclude is null or o.id <> p_exclude)
      and (i.scheduled_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to
  )
  select g::date,
    (select count(*) from due where due.d = g::date and due.p)::int,
    (select count(*) from due where due.d = g::date and due.op)::int,
    (select count(*) from inst where inst.d = g::date)::int
  from generate_series(p_from, p_to, interval '1 day') g;
end $$;

revoke all on function public.get_schedule_load(date, date, uuid) from public, anon;
grant execute on function public.get_schedule_load(date, date, uuid) to authenticated;
