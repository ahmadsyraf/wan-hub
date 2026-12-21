-- Phase 4: Finance (Owner only) and advanced HR.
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

-- Fixture: two jobs completed this month (as superuser). Job A on time, job B late because of the customer.
create temp table t (k text primary key, v uuid);
insert into t values ('a', gen_random_uuid()), ('b', gen_random_uuid()), ('m', (select id from public.materials limit 1));
insert into public.orders (id, order_no, customer_name, title, status, deadline, created_by) values
  ((select v from t where k = 'a'), 'x', 'Cust A', 'Job A', 'completed', now() + interval '1 day', :owner),
  ((select v from t where k = 'b'), 'x', 'Cust B', 'Job B', 'completed', now() - interval '2 days', :owner);
insert into public.order_pricing (order_id, total, amount_paid) values ((select v from t where k = 'a'), 1000, 1000), ((select v from t where k = 'b'), 500, 200);
insert into public.order_events (order_id, kind, to_status, actor_id) values
  ((select v from t where k = 'a'), 'status', 'completed', :owner), ((select v from t where k = 'b'), 'status', 'completed', :owner);
insert into public.order_events (order_id, kind, delay_reason, note, actor_id) values ((select v from t where k = 'b'), 'delay', 'customer_approval', 'late approval', :owner);
insert into public.order_assignments values ((select v from t where k = 'a'), :prod2, 'production'), ((select v from t where k = 'b'), :prod2, 'production');
-- Since migration 0011 the work record reads the assignment history and only CONFIRMED delays.
insert into public.order_assignment_history (order_id, user_id, job_type) values ((select v from t where k = 'a'), :prod2, 'production'), ((select v from t where k = 'b'), :prod2, 'production');
insert into public.order_delays (order_id, stage, cause, note, logged_by, status, decided_by, decided_at)
  values ((select v from t where k = 'b'), 'customer_approval', 'customer_approval', 'late approval', :owner, 'confirmed', :owner, now());
insert into public.stock_movements (id, material_id, kind, qty, balance_after, order_id, created_by)
  values ('00000000-0000-0000-0000-0000000000f1', (select v from t where k = 'm'), 'used', -2, 0, (select v from t where k = 'a'), :prod2);
insert into public.stock_movement_costs values ('00000000-0000-0000-0000-0000000000f1', 100, 200);
grant all on t to authenticated;
set role authenticated;

-- Non-owners get nothing
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$select * from public.get_finance_summary(current_date, current_date)$$, '%Only the Owner%');
select pg_temp.expect_error($$select * from public.get_job_profitability(current_date, current_date)$$, '%Only the Owner%');
select pg_temp.expect_error($$select public.save_expense('{"expense_date":"2026-12-01","category":"rent","description":"x","amount":1}')$$, '%Only the Owner%');
select pg_temp.expect_error($$select public.add_order_cost((select v from t where k = 'a'), 'x', 1)$$, '%Only the Owner%');
select pg_temp.check((select count(*) from public.expenses) = 0 and (select count(*) from public.order_costs) = 0, 'admin cannot read expenses or job costs');
reset role;
insert into public.user_permissions values (:admin, 'finance', 'full') on conflict do nothing;
set role authenticated;
select pg_temp.check((public.my_permissions() ->> 'finance') = 'none', 'finance stays owner only even if set (confirmed rule)');

-- Owner: job costs, expenses, monthly summary
select pg_temp.act_as(:owner);
select public.add_order_cost((select v from t where k = 'a'), 'Crane rental', 150);
select public.save_expense(jsonb_build_object('expense_date', public.kl_today(), 'category', 'rent', 'description', 'Shop rent', 'amount', 400));
select pg_temp.check((select revenue = 1000 and material_cost = 200 and other_cost = 150 and profit = 650 and margin_pct = 65.0
  from public.get_job_profitability(public.kl_today() - 1, public.kl_today() + 1) where order_id = (select v from t where k = 'a')), 'job A: revenue - materials at cost - other costs');
-- Earlier test files also complete orders this month, so compare with the job list rather than fixed totals.
select pg_temp.check((select s.revenue = j.rev and s.material_cost = j.mat and s.gross_profit = j.rev - j.mat - j.oth
    and s.expenses = 400 and s.net_profit = s.gross_profit - 400 and s.jobs = j.n and j.rev >= 1500
  from public.get_finance_summary(public.kl_today(), public.kl_today()) s,
    (select sum(revenue) rev, sum(material_cost) mat, sum(other_cost) oth, count(*) n
     from public.get_job_profitability(date_trunc('month', public.kl_today())::date, (date_trunc('month', public.kl_today()) + interval '1 month - 1 day')::date)) j),
  'monthly summary = sum of jobs completed that month, minus expenses');
select pg_temp.check((select balance from public.get_outstanding() where order_id = (select v from t where k = 'b')) = 300, 'outstanding balance');
select pg_temp.expect_error($$select public.save_expense('{"expense_date":"2026-12-01","category":"rent","description":"x","amount":0}')$$, '%check%');

-- Performance: customer-caused delay is not counted against the staff member
select pg_temp.act_as(:prod2);
select pg_temp.check((select completed = 2 and on_time = 1 and late_customer = 1 and late_other = 0
  from public.get_staff_performance(public.kl_today() - 1, public.kl_today() + 1) where user_id = :prod2 and job_type = 'production'), 'performance: on time 1, late (customer) 1, late (other) 0');
select pg_temp.act_as(:designer);
select pg_temp.check((select count(*) from public.get_staff_performance(public.kl_today() - 1, public.kl_today() + 1) where user_id <> :designer) = 0, 'staff see only their own performance');

-- HR records: owner writes, staff read own only
select pg_temp.act_as(:owner);
insert into public.leave_entitlements values (:designer, 2026, 'annual', 12), (:prod2, 2026, 'annual', 10);
insert into public.staff_skills values (:prod2, 'Welding', 'can_do', '', now());
insert into public.staff_details (user_id, start_date, employment_type) values (:prod2, '2024-01-15', 'full_time');
select pg_temp.act_as(:designer);
select pg_temp.check((select count(*) from public.leave_entitlements) = 1, 'staff see only their own entitlement');
select pg_temp.check((select count(*) from public.staff_skills) = 0, 'staff cannot see other staff skills');
select pg_temp.expect_error($$insert into public.leave_entitlements values ('00000000-0000-0000-0000-00000000000c', 2026, 'annual', 99)$$, '%row-level security%');
update public.leave_entitlements set days = 99;
reset role;
select pg_temp.check((select days from public.leave_entitlements where user_id = :designer) = 12, 'staff cannot raise their own entitlement');
delete from public.user_permissions where user_id = :admin and module = 'finance';
\echo FINANCE AND HR TESTS PASSED
