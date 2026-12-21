-- Phase 3: Staff and Smart Attendance.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.act_as(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;
create or replace function pg_temp.expect_error(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_like then raise exception 'Expected error like "%", got "%" for: %', p_like, sqlerrm, p_sql; end if;
    return;
  end;
  raise exception 'Expected an error like "%" for: %', p_like, p_sql;
end $$;
\set owner '''00000000-0000-0000-0000-00000000000a'''
\set admin '''00000000-0000-0000-0000-00000000000b'''
\set designer '''00000000-0000-0000-0000-00000000000c'''
\set prod2 '''00000000-0000-0000-0000-00000000000e'''

create temp table t (k text primary key, v text);
grant all on t to authenticated;
set role authenticated;

-- Defaults match the confirmed rules
select pg_temp.act_as(:admin);
select pg_temp.check((select (s ->> 'radius_m')::int = 50 and (s ->> 'max_accuracy_m')::int = 100 and (s ->> 'late_grace_min')::int = 10
  and (s ->> 'gps_required')::boolean and not (s ->> 'qr_required')::boolean and (s ->> 'location_retention_days')::int = 90
  and not (s ? 'qr_token') from public.get_attendance_settings() s), 'defaults: 50 m, 100 m accuracy, 10 min grace, GPS on, QR off, 90 days; no token for staff');
select pg_temp.check((select count(*) from public.attendance_settings) = 0, 'staff cannot read the settings table (QR token)');
select pg_temp.expect_error($$select public.clock_punch('in', 3.0, 101.0, 10)$$, 'OFFICE_NOT_SET%');
select pg_temp.expect_error($$select public.save_attendance_settings('{"office_lat":3.1,"office_lng":101.6}')$$, '%Only the Owner%');

-- Owner sets the office and QR
select pg_temp.act_as(:owner);
select public.save_attendance_settings('{"office_lat":3.147800,"office_lng":101.695300}');
select pg_temp.expect_error($$select public.save_attendance_settings('{"office_lat":3.1478,"office_lng":101.6953,"qr_required":true}')$$, '%Generate an office QR%');
insert into t values ('qr', public.generate_office_qr());
select pg_temp.check((select v like 'WANHUB-ATT:%' from t where k = 'qr'), 'QR token is an opaque id');

-- Staff clock in: location only from the button press, checked on the server
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$select public.clock_punch('in')$$, 'LOCATION_REQUIRED%');
select pg_temp.expect_error($$select public.clock_punch('in', 3.1478, 101.6953, 250)$$, 'GPS_INACCURATE%');
select pg_temp.expect_error($$select public.clock_punch('in', 3.1490, 101.6953, 10)$$, 'OUTSIDE_GEOFENCE%');  -- ~133 m away
select pg_temp.expect_error($$select public.clock_punch('out', 3.1478, 101.6953, 10)$$, 'NOT_IN%');
select pg_temp.check((select (r ->> 'method') = 'gps' and (r ->> 'distance_m')::numeric < 50 from public.clock_punch('in', 3.14790, 101.69530, 12) r), 'clock in inside 50 m with good accuracy');
select pg_temp.expect_error($$select public.clock_punch('in', 3.1478, 101.6953, 10)$$, 'ALREADY_IN%');
select pg_temp.check((select count(*) from public.attendance_punches) = 1, 'staff see only their own punch');
select pg_temp.expect_error($$insert into public.attendance_punches (user_id, work_date, kind, method) values (auth.uid(), current_date, 'out', 'none')$$, '%permission denied%');
select pg_temp.expect_error($$update public.attendance_punches set at = now() - interval '1 hour'$$, '%permission denied%');

-- QR required: GPS and the current QR
select pg_temp.act_as(:owner);
select public.save_attendance_settings('{"office_lat":3.1478,"office_lng":101.6953,"qr_required":true}');
select pg_temp.act_as(:designer);
select pg_temp.expect_error($$select public.clock_punch('in', 3.1478, 101.6953, 10)$$, 'QR_REQUIRED%');
select pg_temp.expect_error($$select public.clock_punch('in', 3.1478, 101.6953, 10, 'WANHUB-ATT:fake')$$, 'QR_INVALID%');
select pg_temp.check((select (public.clock_punch('in', 3.1478, 101.6953, 10, (select v from t where k = 'qr')) ->> 'method') = 'gps_qr'), 'clock in with GPS + QR');
-- Replaced QR: old poster stops working
select pg_temp.act_as(:owner);
select public.generate_office_qr();
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$select public.clock_punch('out', 3.1478, 101.6953, 10, (select v from t where k = 'qr'))$$, 'QR_INVALID%');
select pg_temp.act_as(:owner);
select public.revoke_office_qr();
select pg_temp.check((select not (s ->> 'qr_required')::boolean and not (s ->> 'qr_active')::boolean from public.get_attendance_settings() s), 'revoking the QR turns the QR step off');
select pg_temp.act_as(:admin);
select public.clock_punch('out', 3.1478, 101.6953, 10);
select pg_temp.expect_error($$select public.clock_punch('out', 3.1478, 101.6953, 10)$$, 'ALREADY_OUT%');

-- Manual request (GPS failed) and Owner approval
select pg_temp.act_as(:prod2);
select pg_temp.expect_error($$select public.request_attendance('in', public.kl_today(), now(), '  ')$$, '%reason%');
insert into t values ('req', public.request_attendance('in', public.kl_today(), (public.kl_today() + time '09:05') at time zone 'Asia/Kuala_Lumpur', 'Started at site (Mock Klinik)'));
select pg_temp.expect_error($$select public.decide_attendance_request((select v::uuid from t where k = 'req'), true)$$, '%Only the Owner%');
select pg_temp.act_as(:owner);
select pg_temp.check((select count(*) from public.attendance_requests where status = 'pending') = 1, 'owner sees pending requests');
select public.decide_attendance_request((select v::uuid from t where k = 'req'), true, 'ok');
select pg_temp.check((select method = 'manual' and to_char(at at time zone 'Asia/Kuala_Lumpur', 'HH24:MI') = '09:05' from public.attendance_punches
  where user_id = :prod2 and voided_at is null and kind = 'in'), 'approved request becomes a manual punch at the requested time');

-- Owner correction keeps the original
select public.correct_attendance(:admin, public.kl_today(), 'in', (public.kl_today() + time '09:00') at time zone 'Asia/Kuala_Lumpur', 'Was at office, phone GPS failed');
select pg_temp.check((select count(*) from public.attendance_punches where user_id = :admin and kind = 'in') = 2
  and (select count(*) from public.attendance_punches where user_id = :admin and kind = 'in' and voided_at is not null and void_reason like 'Was at office%') = 1,
  'correction voids the original (kept) and adds a corrected punch');
select pg_temp.expect_error($$select public.correct_attendance('00000000-0000-0000-0000-00000000000b', public.kl_today(), 'in', now(), '')$$, '%reason%');
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$select public.correct_attendance('00000000-0000-0000-0000-00000000000b', public.kl_today(), 'in', now(), 'x')$$, '%Only the Owner%');

-- Leave
select pg_temp.act_as(:designer);
insert into t values ('leave', public.request_leave('annual', public.kl_today() + 7, public.kl_today() + 8, 'Family'));
select pg_temp.expect_error($$select public.request_leave('annual', public.kl_today() + 8, public.kl_today() + 9, '')$$, '%already have leave%');
select pg_temp.expect_error($$select public.decide_leave((select v::uuid from t where k = 'leave'), true)$$, '%Only the Owner%');
select pg_temp.act_as(:admin);
select pg_temp.check((select count(*) from public.leave_requests) = 0, 'staff cannot see other staff leave');
select pg_temp.act_as(:owner);
select public.decide_leave((select v::uuid from t where k = 'leave'), true, '');
select pg_temp.check((select status from public.leave_requests where id = (select v::uuid from t where k = 'leave')) = 'approved', 'owner approves leave');

-- Site check-in: assigned installation staff, inside the site radius
reset role;
insert into t select 'inst', order_id::text from public.order_assignments where user_id = :prod2 and job_type = 'installation' limit 1;
insert into t select 'inst', o.id::text from public.orders o where not exists (select 1 from t where k = 'inst') and o.needs_installation limit 1;
insert into public.order_assignments values ((select v::uuid from t where k = 'inst'), :prod2, 'installation') on conflict do nothing;
insert into public.installation_details (order_id) values ((select v::uuid from t where k = 'inst')) on conflict do nothing;
set role authenticated;
select pg_temp.act_as(:prod2);
select pg_temp.expect_error($$select public.site_check((select v::uuid from t where k = 'inst'), 'in', 3.2, 101.6, 10)$$, 'SITE_NOT_SET%');
select pg_temp.act_as(:owner);
update public.installation_details set site_lat = 3.2000, site_lng = 101.6000 where order_id = (select v::uuid from t where k = 'inst');
select pg_temp.act_as(:prod2);
select pg_temp.expect_error($$select public.site_check((select v::uuid from t where k = 'inst'), 'in', 3.2100, 101.6000, 10)$$, 'OUTSIDE_GEOFENCE%');
select public.site_check((select v::uuid from t where k = 'inst'), 'in', 3.20010, 101.60010, 10);
select pg_temp.expect_error($$select public.site_check((select v::uuid from t where k = 'inst'), 'in', 3.2, 101.6, 10)$$, 'ALREADY_IN%');
select public.site_check((select v::uuid from t where k = 'inst'), 'out', 3.2, 101.6, 10);
select pg_temp.check((select count(*) from public.site_checkins) = 2, 'site check-in and out recorded');
select pg_temp.check((select count(*) from public.attendance_punches where user_id = :prod2 and voided_at is null) = 1, 'site check-ins do not create work attendance');
select pg_temp.act_as(:designer);
select pg_temp.expect_error($$select public.site_check((select v::uuid from t where k = 'inst'), 'in', 3.2, 101.6, 10)$$, '%not assigned%');
select pg_temp.check((select count(*) from public.site_checkins) = 0, 'other staff cannot see site check-ins');

-- Location retention (A8)
reset role;
update public.attendance_punches set at = now() - interval '100 days' where user_id = :admin and voided_at is not null;
set role authenticated;
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$select public.purge_attendance_locations()$$, '%Only the Owner%');
select pg_temp.act_as(:owner);
select pg_temp.check(public.purge_attendance_locations() = 1, 'coordinates older than 90 days removed');
select pg_temp.check((select lat is null and distance_m is not null from public.attendance_punches where user_id = :admin and voided_at is not null), 'distance kept after coordinates removed');
select pg_temp.check(not exists (select 1 from public.audit_log where table_name = 'attendance_punches'), 'no GPS copies in the audit log');

-- Anonymous gets nothing
reset role;
set role anon;
select pg_temp.expect_error($$select count(*) from public.attendance_punches$$, '%permission denied%');
select pg_temp.expect_error($$select public.clock_punch('in', 3.1, 101.6, 10)$$, '%permission denied%');
reset role;
\echo ATTENDANCE TESTS PASSED
