-- Staff Management Stage B (migration 0012): employee profile rules, schedule history, overtime approval.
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
\set prod1 '''00000000-0000-0000-0000-00000000000d'''
\set prod2 '''00000000-0000-0000-0000-00000000000e'''
update public.profiles set active = true;
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;
set role authenticated;

-- ------------------------------------------------------------ employee profile
select pg_temp.act_as(:owner);
insert into public.staff_details (user_id, employee_no, supervisor_id) values (:prod1, 'wan-001', :owner);
select pg_temp.check((select employment_status from public.staff_details where user_id = :prod1) = 'confirmed', 'status defaults to confirmed');
select pg_temp.expect_error($$insert into public.staff_details (user_id, employee_no) values ('00000000-0000-0000-0000-00000000000e', 'WAN-001')$$, '%duplicate key%');
select pg_temp.expect_error($$update public.staff_details set supervisor_id = user_id where user_id = '00000000-0000-0000-0000-00000000000d'$$, '%own supervisor%');
select pg_temp.expect_error($$update public.staff_details set employment_status = 'resigned' where user_id = '00000000-0000-0000-0000-00000000000d'$$, '%last working day%');
update public.staff_details set employment_status = 'resigned', end_date = current_date where user_id = :prod1;
select pg_temp.check((select employment_status from public.staff_details where user_id = :prod1) = 'resigned', 'resigned with a last working day is accepted');
update public.staff_details set employment_status = 'confirmed', end_date = null where user_id = :prod1;
select pg_temp.expect_error($$update public.staff_details set employee_no = 'bad number!' where user_id = '00000000-0000-0000-0000-00000000000d'$$, '%check constraint%');
select pg_temp.act_as(:prod2);
with u as (update public.staff_details set employee_no = 'X1' returning 1)
select pg_temp.check((select count(*) from u) = 0, 'staff cannot edit profile rows (no row changed)');
select pg_temp.check((select count(*) from public.staff_details where user_id = :prod1) = 0, 'staff cannot read another person''s profile row');

-- ------------------------------------------------------------ schedules
select pg_temp.act_as(:owner);
insert into t select 's1', public.set_staff_schedule(:prod1, date '2026-01-01', array[1,2,3,4,6]::smallint[], time '09:00', time '18:00', 'Normal week');
select public.set_staff_schedule(:prod1, date '2026-07-01', array[1,2,3,4]::smallint[], time '08:00', time '17:00', 'Changed');
select pg_temp.check((select count(*) from public.staff_schedules where user_id = :prod1) = 2, 'a schedule change keeps the earlier schedule');
select pg_temp.expect_error($$select public.set_staff_schedule('00000000-0000-0000-0000-00000000000d', date '2026-07-01', array[1]::smallint[], time '09:00', time '18:00')$$, '%already starts%');
select pg_temp.expect_error($$select public.set_staff_schedule('00000000-0000-0000-0000-00000000000d', date '2026-08-01', array[8]::smallint[], time '09:00', time '18:00')$$, '%check constraint%');
select pg_temp.expect_error($$select public.set_staff_schedule('00000000-0000-0000-0000-00000000000d', date '2026-08-01', array[1]::smallint[], time '18:00', time '09:00')$$, '%check constraint%');
select pg_temp.expect_error($$update public.staff_schedules set note = 'x'$$, '%permission denied%');
select pg_temp.expect_error($$delete from public.staff_schedules$$, '%permission denied%');
select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.staff_schedules) = 2, 'staff see their own schedule');
select pg_temp.expect_error($$select public.set_staff_schedule('00000000-0000-0000-0000-00000000000d', date '2027-01-01', array[1]::smallint[], time '09:00', time '18:00')$$, '%Only the Owner%');
select pg_temp.act_as(:prod2);
select pg_temp.check((select count(*) from public.staff_schedules) = 0, 'staff cannot see another person''s schedule');

-- ------------------------------------------------------------ overtime
select pg_temp.act_as(:prod1);
insert into t select 'ot1', public.request_overtime(public.kl_today(), 90, 'Finish the signboard for tomorrow');
select pg_temp.expect_error($$select public.request_overtime(public.kl_today(), 30, 'again')$$, '%already an overtime%');
select pg_temp.expect_error($$select public.request_overtime(public.kl_today() - 3, 30, 'for a colleague', '00000000-0000-0000-0000-00000000000e')$$, '%Only the Owner can record%');
select pg_temp.expect_error($$select public.request_overtime(public.kl_today() + 1, 30, 'future')$$, '%today or an earlier%');
select pg_temp.expect_error($$select public.request_overtime(public.kl_today() - 1, 30, '  ')$$, '%check constraint%');
select pg_temp.expect_error($$select public.request_overtime(public.kl_today() - 1, 5, 'too short')$$, '%check constraint%');
select pg_temp.expect_error($$select public.decide_overtime((select v from t where k = 'ot1'), true)$$, '%Only the Owner%');
select pg_temp.expect_error($$update public.overtime_requests set status = 'approved', approved_min = 90$$, '%permission denied%');
select pg_temp.act_as(:prod2);
select pg_temp.check((select count(*) from public.overtime_requests) = 0, 'staff cannot see another person''s overtime request');
select pg_temp.expect_error($$select public.cancel_overtime((select v from t where k = 'ot1'))$$, '%own pending%');
select pg_temp.act_as(:owner);
select public.decide_overtime((select v from t where k = 'ot1'), true, 60, 'One hour only');
select pg_temp.check((select status = 'approved' and approved_min = 60 and decided_by = :owner from public.overtime_requests where id = (select v from t where k = 'ot1')), 'Owner approves a different number of minutes');
select pg_temp.expect_error($$select public.decide_overtime((select v from t where k = 'ot1'), false)$$, '%already decided%');
select pg_temp.act_as(:prod1);
select pg_temp.expect_error($$select public.cancel_overtime((select v from t where k = 'ot1'))$$, '%own pending%');
insert into t select 'ot2', public.request_overtime(public.kl_today() - 2, 45, 'Install');
select public.cancel_overtime((select v from t where k = 'ot2'));
select pg_temp.check((select status from public.overtime_requests where id = (select v from t where k = 'ot2')) = 'cancelled', 'staff can cancel their own pending request');
insert into t select 'ot3', public.request_overtime(public.kl_today() - 2, 45, 'Install again');
select pg_temp.check((select v is not null from t where k = 'ot3'), 'a cancelled day can be requested again');
select pg_temp.act_as(:owner);
select public.decide_overtime((select v from t where k = 'ot3'), false, null, 'Not needed');
select pg_temp.check((select status = 'rejected' and approved_min is null from public.overtime_requests where id = (select v from t where k = 'ot3')), 'Owner rejects a request');
-- Migration 0013: Production & Installation only; the Owner can record for staff who forgot.
select pg_temp.act_as(:designer);
insert into t select 'ot5', public.request_overtime(public.kl_today(), 60, 'late proof');
select pg_temp.check((select v is not null from t where k = 'ot5'), 'a Designer can ask for overtime');
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$select public.request_overtime(public.kl_today(), 60, 'x')$$, '%Production & Installation and Designer%');
select pg_temp.expect_error($$select public.request_overtime(public.kl_today(), 60, 'x', '00000000-0000-0000-0000-00000000000d')$$, '%Only the Owner can record%');
select pg_temp.act_as(:owner);
select pg_temp.expect_error($$select public.request_overtime(public.kl_today(), 60, 'x')$$, '%Production & Installation and Designer%');
select pg_temp.expect_error($$select public.request_overtime(public.kl_today(), 60, 'x', '00000000-0000-0000-0000-00000000000b')$$, '%Production & Installation and Designer%');
insert into t select 'ot4', public.request_overtime(public.kl_today() - 60, 120, 'Staff forgot: night installation', :prod2);
select pg_temp.check((select user_id = :prod2 and status = 'pending' from public.overtime_requests where id = (select v from t where k = 'ot4')), 'Owner records an old request for staff; it still needs approval');
reset role;
select pg_temp.check((select count(*) from public.audit_log where table_name = 'overtime_requests') >= 4 and (select count(*) from public.audit_log where table_name = 'staff_schedules') = 2, 'new tables are written to the audit log');
\echo STAFF MANAGEMENT B TESTS PASSED

