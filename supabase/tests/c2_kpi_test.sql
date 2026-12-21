-- Staff Management Stage C2 (migration 0015): configurable KPIs.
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
select pg_temp.check((select count(*) from public.kpi_definitions) = 7 and (select count(*) from public.kpi_definitions where weight <> 0) = 0, 'everyone reads the starting list; no weights are assumed');
select pg_temp.expect_error($$select public.save_kpi_definition(null, 'Hack', 'all', 'manual', null, 5, 100)$$, '%Only the Owner%');
select pg_temp.expect_error($$update public.kpi_definitions set weight = 99$$, '%permission denied%');

select pg_temp.act_as(:owner);
insert into t select 'att', id from public.kpi_definitions where metric = 'attendance';
insert into t select 'man', id from public.kpi_definitions where kind = 'manual';
select public.save_kpi_definition((select v from t where k = 'att'), 'Attendance', 'all', 'auto', 'attendance', 20, 95, 10, true);
select pg_temp.check((select weight = 20 and target = 95 from public.kpi_definitions where id = (select v from t where k = 'att')), 'the Owner sets weight and target');
select pg_temp.expect_error($$select public.save_kpi_definition(null, 'attendance', 'all', 'auto', 'attendance', 1, 100)$$, '%already exists%');
select pg_temp.expect_error($$select public.save_kpi_definition(null, 'Bad weight', 'all', 'manual', null, -1, 100)$$, '%check constraint%');
select pg_temp.expect_error($$select public.save_kpi_definition(null, 'Bad target', 'all', 'manual', null, 1, 0)$$, '%check constraint%');
select pg_temp.expect_error($$select public.save_kpi_definition(null, 'Mismatch', 'all', 'manual', 'quality', 1, 100)$$, '%check constraint%');
select pg_temp.expect_error($$select public.save_kpi_definition(null, 'No measure', 'all', 'auto', null, 1, 100)$$, '%check constraint%');

select public.score_kpi(:prod1, (select v from t where k = 'man'), '2026-12', 70, 'Good attitude');
select public.score_kpi(:prod1, (select v from t where k = 'man'), '2026-12', 85, 'Improved');
select pg_temp.check((select count(*) from public.kpi_scores where user_id = :prod1) = 2, 'a new score is added; the earlier one is kept');
select public.score_kpi(:prod2, (select v from t where k = 'man'), '2026-12', 50);
select pg_temp.expect_error($$select public.score_kpi('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'man'), '2026-12', 101)$$, '%check constraint%');
select pg_temp.expect_error($$select public.score_kpi('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'man'), '2026-13', 50)$$, '%check constraint%');
select pg_temp.expect_error($$select public.score_kpi('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'att'), '2026-12', 50)$$, '%manual KPI%');
select pg_temp.expect_error($$select public.score_kpi('00000000-0000-0000-0000-00000000000a', (select v from t where k = 'man'), '2026-12', 50)$$, '%not found%');
select pg_temp.expect_error($$update public.kpi_scores set score = 100$$, '%permission denied%');
select pg_temp.expect_error($$delete from public.kpi_scores$$, '%permission denied%');

select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.kpi_scores) = 2 and (select count(*) from public.kpi_scores where user_id <> :prod1) = 0, 'staff see only their own scores');
select pg_temp.expect_error($$select public.score_kpi('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'man'), '2026-12', 100)$$, '%Only the Owner%');
select pg_temp.act_as(:admin);
select pg_temp.check((select count(*) from public.kpi_scores) = 0, 'Admin cannot read anyone''s scores');
select pg_temp.expect_error($$select public.score_kpi('00000000-0000-0000-0000-00000000000d', (select v from t where k = 'man'), '2026-12', 100)$$, '%Only the Owner%');
reset role;
select pg_temp.check((select count(*) from public.audit_log where table_name = 'kpi_scores') >= 3 and (select count(*) from public.audit_log where table_name = 'kpi_definitions') >= 1, 'KPI changes are written to the audit log');
\echo STAFF MANAGEMENT C2 TESTS PASSED
