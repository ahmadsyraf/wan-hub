-- Staff Management Stage C1 (migration 0014): skill matrix 0-5, employee documents, server-side attendance summary.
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
update public.profiles set active = true, created_at = timestamptz '2026-01-01 00:00+08';
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;

-- Test data for the summary (inserted as the database owner): 1 Mar 2026 is a Sunday.
--   Sun 1: in 09:05 out 18:00 by GPS (present, 475 min)    Mon 2: in 09:30 out 19:00 manual (late, 510 min, 30 extra)
--   Tue 3: nothing (absent)    Wed 4: approved annual leave    Thu 5: public holiday    Fri 6: closed
update public.schedule_settings set closed_dates = array[date '2026-03-05'];
insert into public.attendance_punches (user_id, work_date, kind, at, method) values
  (:prod1, '2026-03-01', 'in',  timestamptz '2026-03-01 09:05+08', 'gps'),
  (:prod1, '2026-03-01', 'out', timestamptz '2026-03-01 18:00+08', 'gps'),
  (:prod1, '2026-03-02', 'in',  timestamptz '2026-03-02 09:30+08', 'manual'),
  (:prod1, '2026-03-02', 'out', timestamptz '2026-03-02 19:00+08', 'manual');
insert into public.leave_requests (user_id, leave_type, start_date, end_date, status) values (:prod1, 'annual', '2026-03-04', '2026-03-04', 'approved');
set role authenticated;

-- ------------------------------------------------------------ attendance summary
select pg_temp.act_as(:owner);
select pg_temp.check((select working_days = 4 and present = 2 and late = 1 and absent = 1 and on_leave = 1 and worked_min = 985 and extra_min = 30 and unverified = 1
  from public.get_attendance_summary('2026-03-01', '2026-03-06') where user_id = :prod1), 'summary counts present, late, absent, leave, hours, extra time and unverified punches');
select pg_temp.check((select count(*) from public.get_attendance_summary('2026-03-01', '2026-03-06') where user_id = :owner) = 0, 'the Owner is not a tracked person');
select pg_temp.check((select absent = 4 and working_days = 4 from public.get_attendance_summary('2026-03-01', '2026-03-06') where user_id = :prod2), 'someone with no punches is absent on each working day');
select pg_temp.expect_error($$select * from public.get_attendance_summary(date '2026-03-06', date '2026-03-01')$$, '%Invalid date range%');
select pg_temp.expect_error($$select * from public.get_attendance_summary(date '2025-01-01', date '2026-12-31')$$, '%Invalid date range%');
select pg_temp.check((select count(*) from public.get_attendance_summary('2999-01-01', '2999-01-02')) = 0, 'days after today are never counted');
select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.get_attendance_summary('2026-03-01', '2026-03-06')) = 1 and (select user_id = :prod1 from public.get_attendance_summary('2026-03-01', '2026-03-06')), 'staff see only their own summary');

-- ------------------------------------------------------------ skill matrix
select pg_temp.act_as(:prod2);
select pg_temp.check((select count(*) from public.skill_definitions where department = 'production') >= 17, 'everyone can read the skill list');
select pg_temp.check((select count(*) from public.skill_assessments) = 0, 'no assessments for staff who were never assessed');
select pg_temp.expect_error($$select public.save_skill_definition(null, 'production', 'Hacked skill')$$, '%Only the Owner%');
select pg_temp.expect_error($$insert into public.skill_definitions (department, name) values ('production', 'Direct insert')$$, '%permission denied%');
select pg_temp.act_as(:owner);
insert into t select 'cnc', public.save_skill_definition(null, 'production', 'CNC router');
select pg_temp.expect_error($$select public.save_skill_definition(null, 'production', 'cnc ROUTER')$$, '%already exists%');
select pg_temp.expect_error($$select public.save_skill_definition(null, 'office', 'Bad department')$$, '%check constraint%');
insert into t select 'uv', id from public.skill_definitions where name = 'UV printing';
select public.assess_skill(:prod1, (select v from t where k = 'uv'), 2, 4, 'Ran two jobs with supervision', 'UV safety');
select public.assess_skill(:prod1, (select v from t where k = 'uv'), 3, 4, 'Independent on three jobs', '');
select pg_temp.check((select count(*) from public.skill_assessments where user_id = :prod1 and skill_id = (select v from t where k = 'uv')) = 2, 'a new assessment is added; the earlier one is kept');
select pg_temp.expect_error($$select public.assess_skill('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'uv'), 6)$$, '%check constraint%');
select pg_temp.expect_error($$select public.assess_skill('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'uv'), 3, 7)$$, '%check constraint%');
select pg_temp.expect_error($$update public.skill_assessments set level = 5$$, '%permission denied%');
select pg_temp.expect_error($$delete from public.skill_assessments$$, '%permission denied%');
select public.save_skill_definition((select v from t where k = 'cnc'), 'production', 'CNC router', 100, false);
select pg_temp.expect_error($$select public.assess_skill('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'cnc'), 1)$$, '%retired%');
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$select public.assess_skill('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'uv'), 5)$$, '%Only the Owner%');
select pg_temp.check((select count(*) from public.skill_assessments) = 0, 'Admin cannot read anyone''s assessments');
select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.skill_assessments) = 2 and (select count(*) from public.skill_assessments where user_id <> :prod1) = 0, 'staff see only their own assessments');
select pg_temp.expect_error($$select public.assess_skill('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'uv'), 5)$$, '%Only the Owner%');

-- ------------------------------------------------------------ employee documents
select pg_temp.act_as(:prod1);
select pg_temp.expect_error($$select public.add_staff_document('00000000-0000-0000-0000-00000000000d', 'contract', 'Mine', 'a.pdf', 'application/pdf', 100, '00000000-0000-0000-0000-00000000000d/a.pdf', true)$$, '%Only the Owner%');
select pg_temp.act_as(:owner);
insert into t select 'd1', public.add_staff_document(:prod1, 'contract', 'Employment contract', 'contract.pdf', 'application/pdf', 1000, '00000000-0000-0000-0000-00000000000d/1-contract.pdf', false);
insert into t select 'd2', public.add_staff_document(:prod1, 'certificate', 'Welding certificate', 'cert.pdf', 'application/pdf', 2000, '00000000-0000-0000-0000-00000000000d/2-cert.pdf', true);
select pg_temp.expect_error($$select public.add_staff_document('00000000-0000-0000-0000-00000000000d', 'contract', 'Wrong folder', 'a.pdf', 'application/pdf', 100, '00000000-0000-0000-0000-00000000000e/a.pdf')$$, '%this person''s folder%');
select pg_temp.expect_error($$select public.add_staff_document('00000000-0000-0000-0000-00000000000d', 'contract', 'Zip', 'a.zip', 'application/zip', 100, '00000000-0000-0000-0000-00000000000d/a.zip')$$, '%check constraint%');
select pg_temp.expect_error($$select public.add_staff_document('00000000-0000-0000-0000-00000000000d', 'contract', 'Too big', 'a.pdf', 'application/pdf', 20000000, '00000000-0000-0000-0000-00000000000d/big.pdf')$$, '%check constraint%');
select pg_temp.check((select count(*) from public.staff_documents) = 2, 'the Owner sees every document');
select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.staff_documents) = 1 and (select title = 'Welding certificate' from public.staff_documents), 'staff see only their own documents that the Owner allowed');
select pg_temp.act_as(:prod2);
select pg_temp.check((select count(*) from public.staff_documents) = 0, 'staff cannot see another person''s documents');
select pg_temp.act_as(:owner);
select pg_temp.expect_error($$select public.void_staff_document((select v from t where k = 'd2'), '  ')$$, '%reason%');
select public.void_staff_document((select v from t where k = 'd2'), 'Replaced by a newer certificate');
select pg_temp.expect_error($$select public.void_staff_document((select v from t where k = 'd2'), 'again')$$, '%already withdrawn%');
select pg_temp.check((select voided_at is not null and employee_can_view = false from public.staff_documents where id = (select v from t where k = 'd2')), 'a withdrawn document is kept, with its reason, and hidden from the employee');
select pg_temp.expect_error($$delete from public.staff_documents$$, '%permission denied%');
select public.set_staff_document_visibility((select v from t where k = 'd1'), true);
select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.staff_documents) = 1 and (select title = 'Employment contract' from public.staff_documents), 'the Owner can allow an employee to see a document');
reset role;
select pg_temp.check((select count(*) from public.audit_log where table_name = 'skill_assessments') >= 2 and (select count(*) from public.audit_log where table_name = 'staff_documents') >= 3, 'new tables are written to the audit log');
\echo STAFF MANAGEMENT C1 TESTS PASSED
