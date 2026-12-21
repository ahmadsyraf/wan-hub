-- WAN ADVERTISING HUB, Phase 3: Staff Management and Smart Attendance. Additive only.
--
-- Office attendance: GPS geofence (primary) + optional static office QR. Location is read only when the
-- staff member presses Clock In / Clock Out or a site check-in; nothing tracks staff in the background.
-- The server checks the account, location policy, QR token and attendance state, and stamps its own time.
-- This is NOT fraud-proof: browser location can be spoofed and a QR can be photographed. It is a simple,
-- fair check with retry and manual requests, not a security system.
--
-- Rules confirmed by the Owner (21 Dec 2026, "ok ikut cadangan"):
--   * Late = clock in after start time + 10 minutes grace (Owner can change the grace).
--   * Absent = working day, no clock in, no approved leave, not a public holiday.
--   * GPS radius 50 m; a reading is accepted only when its accuracy is 100 m or better.
--   * Office QR is OFF by default; the Owner turns it on.
--   * GPS coordinates are deleted after 90 days (distance and result are kept). purge_attendance_locations().
--   * Starting or ending the workday at a site: staff send a manual request for the Owner to approve.
--   * Overtime is shown as "extra time" only; nothing is paid or calculated from it.
-- Working hours are the confirmed ones (src/lib/schedule.ts WORK_HOURS): Sun–Thu 9:00–18:00 with a 13:00–14:00
-- break, Saturday 9:00–13:00, Friday closed, public holidays = schedule_settings.closed_dates.
-- Late / absent / worked time are worked out from these records by src/lib/attendance.ts.

-- Fix for Supabase: pgcrypto (digest, gen_random_bytes) is installed in the "extensions" schema there,
-- so functions that use it must also search that schema. Harmless on plain PostgreSQL.
alter function public.create_display_pairing(text, text) set search_path = public, extensions;
alter function public.display_device_for(text) set search_path = public, extensions;
alter function public.pair_display_device(text) set search_path = public, extensions;

create table public.attendance_settings (
  id int primary key default 1 check (id = 1),
  gps_required boolean not null default true,
  office_lat double precision check (office_lat between -90 and 90),
  office_lng double precision check (office_lng between -180 and 180),
  radius_m int not null default 50 check (radius_m between 10 and 1000),
  max_accuracy_m int not null default 100 check (max_accuracy_m between 10 and 1000),
  qr_required boolean not null default false,
  qr_token text, -- opaque random id printed on the office poster; Owner can replace or revoke it
  qr_created_at timestamptz,
  site_checkin_enabled boolean not null default true,
  late_grace_min int not null default 10 check (late_grace_min between 0 and 120),
  location_retention_days int not null default 90 check (location_retention_days between 7 and 730),
  updated_at timestamptz not null default now()
);
insert into public.attendance_settings default values;

create table public.attendance_punches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles,
  work_date date not null,
  kind text not null check (kind in ('in', 'out')),
  at timestamptz not null default now(),
  method text not null check (method in ('gps', 'gps_qr', 'qr', 'none', 'manual', 'correction')),
  lat double precision,
  lng double precision,
  accuracy_m numeric,
  distance_m numeric,
  note text not null default '',
  request_id uuid,
  replaces uuid references public.attendance_punches,
  voided_at timestamptz,
  voided_by uuid references public.profiles,
  void_reason text,
  created_by uuid references public.profiles default auth.uid(),
  created_at timestamptz not null default now()
);
create index attendance_punches_user_day_idx on public.attendance_punches (user_id, work_date);
create index attendance_punches_day_idx on public.attendance_punches (work_date);
-- At most one valid clock-in and one valid clock-out per person per day.
create unique index attendance_punches_one_per_day on public.attendance_punches (user_id, work_date, kind) where voided_at is null;

create table public.attendance_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles default auth.uid(),
  work_date date not null,
  kind text not null check (kind in ('in', 'out')),
  requested_at timestamptz not null,
  reason text not null check (length(trim(reason)) > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid references public.profiles,
  decided_at timestamptz,
  decision_note text not null default '',
  punch_id uuid references public.attendance_punches,
  created_at timestamptz not null default now()
);
create index attendance_requests_status_idx on public.attendance_requests (status, created_at desc);

create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles default auth.uid(),
  leave_type text not null check (leave_type in ('annual', 'medical', 'emergency', 'unpaid')),
  start_date date not null,
  end_date date not null,
  reason text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid references public.profiles,
  decided_at timestamptz,
  decision_note text not null default '',
  created_at timestamptz not null default now(),
  check (end_date >= start_date and end_date - start_date <= 60)
);
create index leave_requests_user_idx on public.leave_requests (user_id, start_date);

-- Installation site check-in/out, linked to an assigned order. Kept apart from daily attendance
-- so hours are never counted twice.
alter table public.installation_details
  add column site_lat double precision check (site_lat between -90 and 90),
  add column site_lng double precision check (site_lng between -180 and 180),
  add column site_radius_m int not null default 50 check (site_radius_m between 10 and 1000);

create table public.site_checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles default auth.uid(),
  order_id uuid not null references public.orders on delete cascade,
  work_date date not null,
  kind text not null check (kind in ('in', 'out')),
  at timestamptz not null default now(),
  lat double precision,
  lng double precision,
  accuracy_m numeric,
  distance_m numeric,
  created_at timestamptz not null default now()
);
create index site_checkins_order_idx on public.site_checkins (order_id, at);
create index site_checkins_user_idx on public.site_checkins (user_id, work_date);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function public.kl_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kuala_Lumpur')::date $$;

-- Great-circle distance in metres (mirrors distanceM() in src/lib/attendance.ts).
create function public.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

-- Settings for every signed-in user, without the QR token.
create function public.get_attendance_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s public.attendance_settings;
begin
  if public.current_profile() is null then raise exception 'Not signed in'; end if;
  select * into s from public.attendance_settings where id = 1;
  return jsonb_build_object(
    'gps_required', s.gps_required, 'office_lat', s.office_lat, 'office_lng', s.office_lng,
    'radius_m', s.radius_m, 'max_accuracy_m', s.max_accuracy_m, 'qr_required', s.qr_required,
    'qr_active', s.qr_token is not null, 'qr_created_at', s.qr_created_at,
    'site_checkin_enabled', s.site_checkin_enabled, 'late_grace_min', s.late_grace_min,
    'location_retention_days', s.location_retention_days);
end $$;

create function public.save_attendance_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the Owner can change attendance settings'; end if;
  update public.attendance_settings set
    gps_required = coalesce((p ->> 'gps_required')::boolean, gps_required),
    office_lat = (p ->> 'office_lat')::double precision,
    office_lng = (p ->> 'office_lng')::double precision,
    radius_m = coalesce((p ->> 'radius_m')::int, radius_m),
    max_accuracy_m = coalesce((p ->> 'max_accuracy_m')::int, max_accuracy_m),
    qr_required = coalesce((p ->> 'qr_required')::boolean, qr_required),
    site_checkin_enabled = coalesce((p ->> 'site_checkin_enabled')::boolean, site_checkin_enabled),
    late_grace_min = coalesce((p ->> 'late_grace_min')::int, late_grace_min),
    location_retention_days = coalesce((p ->> 'location_retention_days')::int, location_retention_days),
    updated_at = now()
  where id = 1;
  if exists (select 1 from public.attendance_settings where id = 1 and qr_required and qr_token is null) then
    raise exception 'Generate an office QR code before making it required';
  end if;
end $$;

-- Owner: make (or replace) the office QR. Old posters stop working at once.
create function public.generate_office_qr() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  t text := 'WANHUB-ATT:' || encode(gen_random_bytes(18), 'hex');
begin
  if not public.is_owner() then raise exception 'Only the Owner can manage the office QR'; end if;
  update public.attendance_settings set qr_token = t, qr_created_at = now(), updated_at = now() where id = 1;
  return t;
end $$;

create function public.get_office_qr() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the Owner can manage the office QR'; end if;
  return (select qr_token from public.attendance_settings where id = 1);
end $$;

create function public.revoke_office_qr() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the Owner can manage the office QR'; end if;
  update public.attendance_settings set qr_token = null, qr_created_at = null, qr_required = false, updated_at = now() where id = 1;
end $$;

-- ---------------------------------------------------------------------------
-- Clock in / out (the only way staff create their own attendance)
-- Errors start with a code the app turns into a friendly message with Retry / Manual request:
--   LOCATION_REQUIRED, OFFICE_NOT_SET, GPS_INACCURATE, OUTSIDE_GEOFENCE, QR_REQUIRED, QR_INVALID,
--   ALREADY_IN, NOT_IN, ALREADY_OUT
-- ---------------------------------------------------------------------------
create function public.clock_punch(p_kind text, p_lat double precision default null, p_lng double precision default null,
  p_accuracy numeric default null, p_qr text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles := public.current_profile();
  s public.attendance_settings;
  d date := public.kl_today();
  dist double precision;
  qr_ok boolean := false;
  m text;
  p_id uuid;
  p_at timestamptz;
begin
  if me.id is null then raise exception 'Not signed in'; end if;
  if p_kind not in ('in', 'out') then raise exception 'Unknown punch type'; end if;
  select * into s from public.attendance_settings where id = 1;

  -- State first, so a double tap never needs a second location check.
  perform pg_advisory_xact_lock(hashtext(me.id::text || d::text));
  if p_kind = 'in' and exists (select 1 from public.attendance_punches where user_id = me.id and work_date = d and kind = 'in' and voided_at is null) then
    raise exception 'ALREADY_IN: You have already clocked in today';
  end if;
  if p_kind = 'out' then
    if not exists (select 1 from public.attendance_punches where user_id = me.id and work_date = d and kind = 'in' and voided_at is null) then
      raise exception 'NOT_IN: Clock in first (or send a manual request if you forgot)';
    end if;
    if exists (select 1 from public.attendance_punches where user_id = me.id and work_date = d and kind = 'out' and voided_at is null) then
      raise exception 'ALREADY_OUT: You have already clocked out today';
    end if;
  end if;

  if s.gps_required then
    if p_lat is null or p_lng is null or p_accuracy is null then raise exception 'LOCATION_REQUIRED: Location is needed to clock in or out'; end if;
    if s.office_lat is null or s.office_lng is null then raise exception 'OFFICE_NOT_SET: The Owner has not set the office location yet'; end if;
    if p_accuracy > s.max_accuracy_m then
      raise exception 'GPS_INACCURATE: Location accuracy is % m (needs % m or better)', round(p_accuracy), s.max_accuracy_m;
    end if;
    dist := public.distance_m(p_lat, p_lng, s.office_lat, s.office_lng);
    if dist > s.radius_m then
      raise exception 'OUTSIDE_GEOFENCE: You are about % m from the office (allowed % m)', round(dist), s.radius_m;
    end if;
  end if;

  if s.qr_required then
    if coalesce(p_qr, '') = '' then raise exception 'QR_REQUIRED: Scan the office QR code'; end if;
    if s.qr_token is null or p_qr <> s.qr_token then raise exception 'QR_INVALID: This is not the current office QR code'; end if;
    qr_ok := true;
  end if;

  m := case when s.gps_required and qr_ok then 'gps_qr' when s.gps_required then 'gps' when qr_ok then 'qr' else 'none' end;
  insert into public.attendance_punches (user_id, work_date, kind, method, lat, lng, accuracy_m, distance_m)
  values (me.id, d, p_kind, m, p_lat, p_lng, p_accuracy, round(dist::numeric, 1))
  returning id, at into p_id, p_at;
  return jsonb_build_object('id', p_id, 'at', p_at, 'method', m, 'distance_m', round(dist::numeric, 1));
end $$;

-- ---------------------------------------------------------------------------
-- Manual requests (forgot, GPS failed, started/ended at a site) and Owner decisions
-- ---------------------------------------------------------------------------
create function public.request_attendance(p_kind text, p_date date, p_at timestamptz, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles := public.current_profile();
  r_id uuid;
begin
  if me.id is null then raise exception 'Not signed in'; end if;
  if p_kind not in ('in', 'out') then raise exception 'Unknown punch type'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Please give a reason'; end if;
  if p_date > public.kl_today() or p_date < public.kl_today() - 31 then raise exception 'Requests are for today or the last 31 days'; end if;
  if (p_at at time zone 'Asia/Kuala_Lumpur')::date <> p_date then raise exception 'The time must be on the same day'; end if;
  if exists (select 1 from public.attendance_requests where user_id = me.id and work_date = p_date and kind = p_kind and status = 'pending') then
    raise exception 'You already have a pending request for this';
  end if;
  insert into public.attendance_requests (user_id, work_date, kind, requested_at, reason)
  values (me.id, p_date, p_kind, p_at, trim(p_reason)) returning id into r_id;
  return r_id;
end $$;

create function public.cancel_attendance_request(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.attendance_requests set status = 'cancelled' where id = p_id and user_id = auth.uid() and status = 'pending';
  if not found then raise exception 'Request not found or already decided'; end if;
end $$;

create function public.decide_attendance_request(p_id uuid, p_approve boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare
  r public.attendance_requests;
  p_new uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can approve attendance requests'; end if;
  select * into r from public.attendance_requests where id = p_id for update;
  if r.id is null or r.status <> 'pending' then raise exception 'Request not found or already decided'; end if;
  if p_approve then
    -- An approved request replaces an existing punch of the same kind (the original is kept, voided).
    update public.attendance_punches set voided_at = now(), voided_by = auth.uid(), void_reason = 'Replaced by approved request'
      where user_id = r.user_id and work_date = r.work_date and kind = r.kind and voided_at is null;
    insert into public.attendance_punches (user_id, work_date, kind, at, method, note, request_id)
    values (r.user_id, r.work_date, r.kind, r.requested_at, 'manual', r.reason, r.id) returning id into p_new;
  end if;
  update public.attendance_requests set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = coalesce(trim(p_note), ''), punch_id = p_new
  where id = p_id;
end $$;

-- Owner-only correction. The original record is kept (voided) with the reason.
create function public.correct_attendance(p_user uuid, p_date date, p_kind text, p_at timestamptz, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  old_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can correct attendance'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required for a correction'; end if;
  if p_kind not in ('in', 'out') then raise exception 'Unknown punch type'; end if;
  if p_at is not null and (p_at at time zone 'Asia/Kuala_Lumpur')::date <> p_date then raise exception 'The time must be on the same day'; end if;
  update public.attendance_punches set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
    where user_id = p_user and work_date = p_date and kind = p_kind and voided_at is null
    returning id into old_id;
  if p_at is not null then -- null time = remove the punch only
    insert into public.attendance_punches (user_id, work_date, kind, at, method, note, replaces)
    values (p_user, p_date, p_kind, p_at, 'correction', trim(p_reason), old_id);
  elsif old_id is null then
    raise exception 'Nothing to remove';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Leave
-- ---------------------------------------------------------------------------
create function public.request_leave(p_type text, p_start date, p_end date, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles := public.current_profile();
  l_id uuid;
begin
  if me.id is null then raise exception 'Not signed in'; end if;
  if p_end < p_start then raise exception 'End date is before start date'; end if;
  if exists (select 1 from public.leave_requests where user_id = me.id and status in ('pending', 'approved')
      and daterange(start_date, end_date, '[]') && daterange(p_start, p_end, '[]')) then
    raise exception 'You already have leave on some of these days';
  end if;
  insert into public.leave_requests (user_id, leave_type, start_date, end_date, reason)
  values (me.id, p_type, p_start, p_end, coalesce(trim(p_reason), '')) returning id into l_id;
  return l_id;
end $$;

create function public.cancel_leave(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.leave_requests set status = 'cancelled'
  where id = p_id and user_id = auth.uid() and (status = 'pending' or (status = 'approved' and start_date > public.kl_today()));
  if not found then raise exception 'This leave cannot be cancelled'; end if;
end $$;

create function public.decide_leave(p_id uuid, p_approve boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the Owner can approve leave'; end if;
  update public.leave_requests set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = coalesce(trim(p_note), '')
  where id = p_id and status = 'pending';
  if not found then raise exception 'Leave request not found or already decided'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Installation site check-in / out (assigned installation staff only)
-- ---------------------------------------------------------------------------
create function public.site_check(p_order uuid, p_kind text, p_lat double precision, p_lng double precision, p_accuracy numeric)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles := public.current_profile();
  s public.attendance_settings;
  i public.installation_details;
  d date := public.kl_today();
  dist double precision;
  last_kind text;
  c_id uuid;
begin
  if me.id is null then raise exception 'Not signed in'; end if;
  select * into s from public.attendance_settings where id = 1;
  if not s.site_checkin_enabled then raise exception 'Site check-in is turned off'; end if;
  if not public.is_assigned(p_order, 'installation') then raise exception 'You are not assigned to this installation'; end if;
  select * into i from public.installation_details where order_id = p_order;
  if i.site_lat is null or i.site_lng is null then raise exception 'SITE_NOT_SET: The site location has not been set for this job'; end if;
  if p_lat is null or p_lng is null or p_accuracy is null then raise exception 'LOCATION_REQUIRED: Location is needed for a site check-in'; end if;
  if p_accuracy > s.max_accuracy_m then
    raise exception 'GPS_INACCURATE: Location accuracy is % m (needs % m or better)', round(p_accuracy), s.max_accuracy_m;
  end if;
  dist := public.distance_m(p_lat, p_lng, i.site_lat, i.site_lng);
  if dist > i.site_radius_m then
    raise exception 'OUTSIDE_GEOFENCE: You are about % m from the site (allowed % m)', round(dist), i.site_radius_m;
  end if;
  select kind into last_kind from public.site_checkins where user_id = me.id and order_id = p_order and work_date = d order by at desc limit 1;
  if p_kind = 'in' and last_kind = 'in' then raise exception 'ALREADY_IN: Already checked in at this site'; end if;
  if p_kind = 'out' and coalesce(last_kind, 'out') = 'out' then raise exception 'NOT_IN: Check in at the site first'; end if;
  insert into public.site_checkins (user_id, order_id, work_date, kind, lat, lng, accuracy_m, distance_m)
  values (me.id, p_order, d, p_kind, p_lat, p_lng, p_accuracy, round(dist::numeric, 1)) returning id into c_id;
  insert into public.order_events (order_id, kind, note)
  values (p_order, 'update', case when p_kind = 'in' then 'Checked in at site' else 'Checked out from site' end);
  perform public.touch_order(p_order);
  return jsonb_build_object('id', c_id, 'distance_m', round(dist::numeric, 1));
end $$;

-- A8 (confirmed): remove coordinates older than the retention period; distance and result stay.
-- Schedule daily (pg_cron) on Supabase: select cron.schedule('purge-locations', '0 3 * * *', 'select public.purge_attendance_locations()');
create function public.purge_attendance_locations() returns int
language plpgsql security definer set search_path = public as $$
declare
  days int := (select location_retention_days from public.attendance_settings where id = 1);
  n int;
  n2 int;
begin
  if auth.uid() is not null and not public.is_owner() then raise exception 'Only the Owner can do this'; end if;
  update public.attendance_punches set lat = null, lng = null where at < now() - make_interval(days => days) and lat is not null;
  get diagnostics n = row_count;
  update public.site_checkins set lat = null, lng = null where at < now() - make_interval(days => days) and lat is not null;
  get diagnostics n2 = row_count;
  return n + n2;
end $$;

-- ---------------------------------------------------------------------------
-- Audit, RLS, grants
-- ---------------------------------------------------------------------------
create trigger audit_attendance_settings after update on public.attendance_settings for each row execute function public.audit_row();
-- Punches are not copied into audit_log (it would keep GPS coordinates past the retention period).
-- The punch table is its own trail: rows are never deleted, corrections void the original and record who and why.
create trigger audit_attendance_requests after insert or update on public.attendance_requests for each row execute function public.audit_row();
create trigger audit_leave_requests after insert or update on public.leave_requests for each row execute function public.audit_row();

alter table public.attendance_settings enable row level security;
alter table public.attendance_punches enable row level security;
alter table public.attendance_requests enable row level security;
alter table public.leave_requests enable row level security;
alter table public.site_checkins enable row level security;

-- Staff see their own records; the Owner sees everyone's. Nobody writes these tables directly.
create policy attendance_settings_owner on public.attendance_settings for select to authenticated using (public.is_owner());
create policy punches_read on public.attendance_punches for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy att_requests_read on public.attendance_requests for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy leave_read on public.leave_requests for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy site_checkins_read on public.site_checkins for select to authenticated using (
  user_id = auth.uid() or public.is_owner() or (public.has_perm('installation', 'manage') and public.can_see_order(order_id)));

revoke all on public.attendance_settings, public.attendance_punches, public.attendance_requests, public.leave_requests,
  public.site_checkins from public, anon, authenticated;
grant select on public.attendance_settings, public.attendance_punches, public.attendance_requests, public.leave_requests,
  public.site_checkins to authenticated;

revoke all on function public.get_attendance_settings(), public.save_attendance_settings(jsonb), public.generate_office_qr(),
  public.get_office_qr(), public.revoke_office_qr(), public.clock_punch(text, double precision, double precision, numeric, text),
  public.request_attendance(text, date, timestamptz, text), public.cancel_attendance_request(uuid),
  public.decide_attendance_request(uuid, boolean, text), public.correct_attendance(uuid, date, text, timestamptz, text),
  public.request_leave(text, date, date, text), public.cancel_leave(uuid), public.decide_leave(uuid, boolean, text),
  public.site_check(uuid, text, double precision, double precision, numeric), public.purge_attendance_locations()
  from public, anon;
grant execute on function public.get_attendance_settings(), public.save_attendance_settings(jsonb), public.generate_office_qr(),
  public.get_office_qr(), public.revoke_office_qr(), public.clock_punch(text, double precision, double precision, numeric, text),
  public.request_attendance(text, date, timestamptz, text), public.cancel_attendance_request(uuid),
  public.decide_attendance_request(uuid, boolean, text), public.correct_attendance(uuid, date, text, timestamptz, text),
  public.request_leave(text, date, date, text), public.cancel_leave(uuid), public.decide_leave(uuid, boolean, text),
  public.site_check(uuid, text, double precision, double precision, numeric), public.purge_attendance_locations()
  to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.attendance_punches, public.attendance_requests, public.leave_requests;
  end if;
end $$;
