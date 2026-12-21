-- Schedule calendar database tests. Runs after the earlier tests (reuses their staff fixtures).
\set ON_ERROR_STOP on
\set QUIET on

create or replace function pg_temp.act_as(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false);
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
create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;

create temp table kv (k text primary key, v text);
grant all on kv to authenticated, anon;
\set owner '''00000000-0000-0000-0000-00000000000a'''
\set admin '''00000000-0000-0000-0000-00000000000b'''
\set prod1 '''00000000-0000-0000-0000-00000000000d'''

set role authenticated;
select pg_temp.act_as(:admin);
insert into kv select 'o', public.create_order(jsonb_build_object(
  'title', 'Load job', 'needs_design', false, 'needs_installation', true, 'priority', 'normal',
  'new_customer', jsonb_build_object('name', 'Load Cust'),
  'items', jsonb_build_array(jsonb_build_object('product', 'Banner', 'quantity', 1))))::text;
reset role;
-- 4 Jan 2027, 11pm Malaysia = 3pm UTC: must count on 4 Jan, not 3 Jan.
select set_config('wan.via_rpc', 'on', false); -- fixture only: deadlines normally change through set_order_deadline()
update public.orders set deadline = '2027-01-04 15:00+00' where id = (select v::uuid from kv where k = 'o');
select set_config('wan.via_rpc', 'off', false);
set role authenticated;
select pg_temp.act_as(:admin);
select public.set_order_steps((select v::uuid from kv where k = 'o'), array['printing', 'cutting']);
insert into public.installation_details (order_id, site_name, site_address, contact_name, contact_phone, scheduled_at)
values ((select v::uuid from kv where k = 'o'), 'Site', '', '', '', '2027-01-05 01:00+00');

-- Any signed-in staff can read counts
select pg_temp.act_as(:prod1);
select pg_temp.check((select printing = 1 and operating = 1 and installation = 0 from public.get_schedule_load('2027-01-04', '2027-01-05') where day = '2027-01-04'), 'deadline counted on its Malaysia day as printing and operating');
select pg_temp.check((select installation = 1 from public.get_schedule_load('2027-01-04', '2027-01-05') where day = '2027-01-05'), 'installation counted on its day');
select pg_temp.check((select printing = 0 and operating = 0 from public.get_schedule_load('2027-01-04', '2027-01-04', (select v::uuid from kv where k = 'o'))), 'excluded order not counted');
select pg_temp.check((select count(*) = 31 from public.get_schedule_load('2027-01-01', '2027-01-31')), 'one row per day');
select pg_temp.expect_error($$select * from public.get_schedule_load('2027-01-01', '2027-06-01')$$, '%0 to 62 days%');

-- Done steps stop counting
select pg_temp.act_as(:admin);
select public.change_order_status((select v::uuid from kv where k = 'o'), 'production', '');
select public.set_order_assignees((select v::uuid from kv where k = 'o'), 'production', array[:prod1]::uuid[]);
select pg_temp.act_as(:prod1);
select public.set_step_done((select v::uuid from kv where k = 'o'), 'printing', true);
select pg_temp.check((select printing = 0 and operating = 1 from public.get_schedule_load('2027-01-04', '2027-01-04')), 'printing done no longer counts');

select pg_temp.act_as(:prod1);
-- Settings: staff read, only owner changes, thresholds checked, audited
select pg_temp.check((select operating_red = 5 and installation_red = 3 and printing_yellow = 4 from public.schedule_settings), 'staff can read settings with owner thresholds');
update public.schedule_settings set closed_dates = '{2027-01-01}';
select pg_temp.check((select closed_dates = '{}' from public.schedule_settings), 'non-owner update has no effect');
select pg_temp.act_as(:owner);
update public.schedule_settings set closed_dates = '{2027-01-01}';
select pg_temp.check((select closed_dates = '{2027-01-01}' from public.schedule_settings), 'owner adds a holiday');
select pg_temp.expect_error($$update public.schedule_settings set printing_red = 2$$, '%check%');
select pg_temp.check((select count(*) from public.audit_log where table_name = 'schedule_settings') >= 1, 'settings changes audited');
reset role;
set role anon;
select pg_temp.expect_error($$select * from public.get_schedule_load('2027-01-01', '2027-01-02')$$, '%permission denied%');
reset role;
\echo SCHEDULE TESTS PASSED
