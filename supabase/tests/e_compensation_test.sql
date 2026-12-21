-- Staff Management Stage E (migration 0018): salary bands, salary history, bonuses.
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
select pg_temp.check((select count(*) from public.salary_bands) = 0 and (select count(*) from public.salary_changes) = 0 and (select count(*) from public.bonuses) = 0, 'nothing is assumed: no bands, salaries or bonuses exist');
select pg_temp.expect_error($$select public.record_salary_change('00000000-0000-0000-0000-00000000000d', date '2026-01-01', 9999, 'increment', null, 'x')$$, '%Only the Owner%');
select pg_temp.expect_error($$select public.record_bonus('00000000-0000-0000-0000-00000000000d', date '2026-01-01', 9999, 'x')$$, '%Only the Owner%');
select pg_temp.expect_error($$select public.save_salary_band(gen_random_uuid(), 1, 2)$$, '%Only the Owner%');
select pg_temp.expect_error($$insert into public.salary_changes (user_id, effective_date, new_amount, kind, reason) values ('00000000-0000-0000-0000-00000000000d', date '2026-01-01', 9999, 'increment', 'x')$$, '%permission denied%');

select pg_temp.act_as(:owner);
insert into t select 'lvl', id from public.career_levels where department = 'production' and name = 'Junior';
select public.save_salary_band((select v from t where k = 'lvl'), 2000, 3000);
select public.save_salary_band((select v from t where k = 'lvl'), 2100, 3200);
select pg_temp.check((select count(*) = 1 and min(min_salary) = 2100 and min(max_salary) = 3200 from public.salary_bands), 'a band is updated in place (one per level)');
select pg_temp.expect_error($$select public.save_salary_band((select v from t where k = 'lvl'), 3000, 2000)$$, '%highest%');
select pg_temp.expect_error($$select public.save_salary_band(gen_random_uuid(), 1, 2)$$, '%Level not found%');

select public.record_salary_change(:prod1, date '2024-03-01', 2000, 'initial', null, 'Starting pay');
select public.record_salary_change(:prod1, date '2026-06-01', 2600, 'promotion', (select v from t where k = 'lvl'), 'Promoted');
select pg_temp.check((select old_amount = 2000 from public.salary_changes where user_id = :prod1 and new_amount = 2600), 'the old amount is worked out from the history');
select pg_temp.check((select old_amount is null from public.salary_changes where user_id = :prod1 and new_amount = 2000), 'the first record has no old amount');
select pg_temp.expect_error($$select public.record_salary_change('00000000-0000-0000-0000-00000000000d', date '2026-01-01', 0, 'increment', null, 'x')$$, '%above zero%');
select pg_temp.expect_error($$select public.record_salary_change('00000000-0000-0000-0000-00000000000d', date '2026-01-01', 2000, 'increment', null, ' ')$$, '%reason%');
select pg_temp.expect_error($$select public.record_salary_change('00000000-0000-0000-0000-00000000000d', date '2999-01-01', 2000, 'increment', null, 'x')$$, '%Invalid effective date%');
select pg_temp.expect_error($$select public.record_salary_change('00000000-0000-0000-0000-00000000000d', date '2026-01-01', 2000, 'bonus', null, 'x')$$, '%check constraint%');
select pg_temp.expect_error($$select public.record_salary_change('00000000-0000-0000-0000-00000000000a', date '2026-01-01', 2000, 'increment', null, 'x')$$, '%not found%');
select pg_temp.expect_error($$select public.record_salary_change('00000000-0000-0000-0000-00000000000d', date '2026-01-01', 2000, 'increment', gen_random_uuid(), 'x')$$, '%Level not found%');
select public.record_salary_change(:prod2, date '2025-01-01', 3000, 'initial', null, 'Start');

select public.record_bonus(:prod1, (now() at time zone 'Asia/Kuala_Lumpur')::date, 300, 'Big install');
select public.record_bonus(:prod2, (now() at time zone 'Asia/Kuala_Lumpur')::date, 500, 'Other');
select pg_temp.expect_error($$select public.record_bonus('00000000-0000-0000-0000-00000000000d', date '2999-01-01', 100, 'x')$$, '%future%');
select pg_temp.expect_error($$select public.record_bonus('00000000-0000-0000-0000-00000000000d', date '2026-01-01', 0, 'x')$$, '%above zero%');
select pg_temp.expect_error($$select public.record_bonus('00000000-0000-0000-0000-00000000000d', date '2026-01-01', 100, '')$$, '%reason%');
select pg_temp.expect_error($$update public.salary_changes set new_amount = 1$$, '%permission denied%');
select pg_temp.expect_error($$delete from public.bonuses$$, '%permission denied%');

select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.salary_changes) = 2 and (select count(*) from public.salary_changes where user_id <> :prod1) = 0, 'staff see only their own salary history');
select pg_temp.check((select count(*) from public.bonuses) = 1 and (select count(*) from public.bonuses where user_id <> :prod1) = 0, 'staff see only their own bonuses');
select pg_temp.check((select count(*) from public.salary_bands) = 0, 'salary bands are Owner only');
select pg_temp.act_as(:admin);
select pg_temp.check((select count(*) from public.salary_changes) = 0 and (select count(*) from public.bonuses) = 0 and (select count(*) from public.salary_bands) = 0, 'Admin sees no pay records');
select pg_temp.expect_error($$select public.record_bonus('00000000-0000-0000-0000-00000000000d', date '2026-01-01', 100, 'x')$$, '%Only the Owner%');
reset role;
select pg_temp.check((select count(*) from public.audit_log where table_name = 'salary_changes') >= 3 and (select count(*) from public.audit_log where table_name = 'bonuses') >= 2 and (select count(*) from public.audit_log where table_name = 'salary_bands') >= 1, 'pay records are written to the audit log');
\echo STAFF MANAGEMENT E TESTS PASSED
