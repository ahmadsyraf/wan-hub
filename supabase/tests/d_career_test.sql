-- Staff Management Stage D (migration 0017): career levels.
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
\set prod1 '''00000000-0000-0000-0000-00000000000d'''
\set prod2 '''00000000-0000-0000-0000-00000000000e'''
update public.profiles set active = true;
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;
set role authenticated;

select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.career_levels) = 6 and (select count(*) from public.career_levels where min_months is not null or min_kpi is not null or min_avg_skill is not null) = 0, 'everyone reads the starting levels; no criteria are assumed');
select pg_temp.check((select count(*) from public.staff_levels) = 0, 'nobody is placed in a level until the Owner does it');
select pg_temp.expect_error($$select public.save_career_level(null, 'production', 'Hack', 9, '', null, null, null)$$, '%Only the Owner%');
select pg_temp.expect_error($$update public.career_levels set name = 'x'$$, '%permission denied%');

select pg_temp.act_as(:owner);
insert into t select 'pj', id from public.career_levels where department = 'production' and name = 'Junior';
insert into t select 'ps', id from public.career_levels where department = 'production' and name = 'Senior';
insert into t select 'dj', id from public.career_levels where department = 'designer' and name = 'Junior';
select public.save_career_level((select v from t where k = 'ps'), 'production', 'Senior', 2, 'Works alone', 12, 80, 3);
select pg_temp.check((select min_months = 12 and min_kpi = 80 and min_avg_skill = 3 from public.career_levels where id = (select v from t where k = 'ps')), 'the Owner sets suggested criteria');
select pg_temp.expect_error($$select public.save_career_level(null, 'production', 'junior', 3, '', null, null, null)$$, '%already exists%');
select pg_temp.expect_error($$select public.save_career_level(null, 'production', 'Bad kpi', 3, '', null, 101, null)$$, '%check constraint%');
select pg_temp.expect_error($$select public.save_career_level(null, 'production', 'Bad skill', 3, '', null, null, 6)$$, '%check constraint%');
select pg_temp.expect_error($$select public.save_career_level(null, 'production', 'Bad rank', 0, '', null, null, null)$$, '%check constraint%');

select public.set_staff_level(:prod1, (select v from t where k = 'pj'), date '2024-03-01', 'Joined as junior');
select public.set_staff_level(:prod1, (select v from t where k = 'ps'), (now() at time zone 'Asia/Kuala_Lumpur')::date, 'Passed assessment');
select pg_temp.check((select count(*) from public.staff_levels where user_id = :prod1) = 2, 'a level change is added; earlier history is kept');
select pg_temp.expect_error($$select public.set_staff_level('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'dj'), date '2026-01-01', 'x')$$, '%different department%');
select pg_temp.expect_error($$select public.set_staff_level('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'ps'), date '2999-01-01', 'x')$$, '%future%');
select pg_temp.expect_error($$select public.set_staff_level('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'ps'), date '2026-01-01', ' ')$$, '%reason%');
select pg_temp.expect_error($$select public.set_staff_level('00000000-0000-0000-0000-00000000000a', (select v from t where k = 'ps'), date '2026-01-01', 'x')$$, '%not found%');
select public.set_staff_level(:prod2, (select v from t where k = 'pj'), date '2025-01-01', 'Start');
select pg_temp.expect_error($$update public.staff_levels set reason = 'x'$$, '%permission denied%');
select pg_temp.expect_error($$delete from public.staff_levels$$, '%permission denied%');
select public.save_career_level((select v from t where k = 'ps'), 'production', 'Senior', 2, 'Works alone', 12, 80, 3, false);
select pg_temp.expect_error($$select public.set_staff_level('00000000-0000-0000-0000-00000000000e', (select v from t where k = 'ps'), date '2026-01-01', 'x')$$, '%retired%');

select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.staff_levels) = 2 and (select count(*) from public.staff_levels where user_id <> :prod1) = 0, 'staff see only their own level history');
select pg_temp.expect_error($$select public.set_staff_level('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'pj'), date '2026-01-01', 'x')$$, '%Only the Owner%');
select pg_temp.act_as(:admin);
select pg_temp.check((select count(*) from public.staff_levels) = 0, 'Admin cannot read anyone''s level history');
select pg_temp.expect_error($$select public.set_staff_level('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'pj'), date '2026-01-01', 'x')$$, '%Only the Owner%');
reset role;
select pg_temp.check((select count(*) from public.audit_log where table_name = 'staff_levels') >= 3 and (select count(*) from public.audit_log where table_name = 'career_levels') >= 2, 'level changes are written to the audit log');
\echo STAFF MANAGEMENT D TESTS PASSED
