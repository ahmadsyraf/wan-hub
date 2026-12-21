-- Staff Management Stage C3 (migration 0016): performance reviews.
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
set role authenticated;

select pg_temp.act_as(:owner);
select public.save_review(:prod1, 'monthly', '2026-12', 'Reliable', '', '', '', 82.5, true);
select public.save_review(:prod1, 'monthly', '2026-11', 'Private note', '', '', '', null, false);
select public.save_review(:prod2, 'monthly', '2026-12', 'Other person', '', '', '', null, true);
select pg_temp.check((select count(*) from public.performance_reviews) = 3, 'the Owner sees every review');
select pg_temp.expect_error($$select public.save_review('00000000-0000-0000-0000-00000000000d', 'monthly', '2026-12', '', ' ', '', '', null, false)$$, '%write something%');
select pg_temp.expect_error($$select public.save_review('00000000-0000-0000-0000-00000000000d', 'monthly', '2026-13', 'x', '', '', '', null, false)$$, '%check constraint%');
select pg_temp.expect_error($$select public.save_review('00000000-0000-0000-0000-00000000000d', 'quarterly', '2026-12', 'x', '', '', '', null, false)$$, '%check constraint%');
select pg_temp.expect_error($$select public.save_review('00000000-0000-0000-0000-00000000000d', 'monthly', '2026-12', 'x', '', '', '', 101, false)$$, '%check constraint%');
select pg_temp.expect_error($$select public.save_review('00000000-0000-0000-0000-00000000000a', 'monthly', '2026-12', 'x', '', '', '', null, false)$$, '%not found%');
select public.save_review(:prod1, 'quarterly', '2026-Q4', 'Quarter', '', '', '', null, true);
select pg_temp.expect_error($$update public.performance_reviews set strengths = 'changed'$$, '%permission denied%');
select pg_temp.expect_error($$delete from public.performance_reviews$$, '%permission denied%');

select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.performance_reviews) = 2 and (select count(*) from public.performance_reviews where user_id <> :prod1 or not employee_can_view) = 0, 'staff see only their own shared reviews');
select pg_temp.expect_error($$select public.save_review('00000000-0000-0000-0000-00000000000d', 'monthly', '2026-12', 'x', '', '', '', null, true)$$, '%Only the Owner%');
select pg_temp.act_as(:admin);
select pg_temp.check((select count(*) from public.performance_reviews) = 0, 'Admin cannot read reviews');
select pg_temp.expect_error($$select public.save_review('00000000-0000-0000-0000-00000000000d', 'monthly', '2026-12', 'x', '', '', '', null, true)$$, '%Only the Owner%');

select pg_temp.act_as(:owner);
select public.save_review(:prod1, 'monthly', '2026-12', 'Second version, not shared', '', '', '', null, false);
select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.performance_reviews where period = '2026-12' and period_type = 'monthly') = 0, 'a newer unshared version hides the older shared one from the employee');
select pg_temp.act_as(:owner);
select pg_temp.check((select count(*) from public.performance_reviews where user_id = :prod1 and period = '2026-12' and period_type = 'monthly') = 2, 'the Owner still sees both versions');
reset role;
select pg_temp.check((select count(*) from public.audit_log where table_name = 'performance_reviews') >= 5, 'reviews are written to the audit log');
\echo STAFF MANAGEMENT C3 TESTS PASSED
