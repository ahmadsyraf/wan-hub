-- Digital Job Board database tests. Runs after 1_phase1_test.sql (reuses its staff fixtures).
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

update public.profiles set active = true;
create temp table kv (k text primary key, v text);
grant all on kv to authenticated, anon;

\set owner '''00000000-0000-0000-0000-00000000000a'''
\set admin '''00000000-0000-0000-0000-00000000000b'''
\set designer '''00000000-0000-0000-0000-00000000000c'''
\set prod1 '''00000000-0000-0000-0000-00000000000d'''
\set prod2 '''00000000-0000-0000-0000-00000000000e'''

set role authenticated;

-- Admin creates an order with size and material; prices and contacts that must never reach a TV.
select pg_temp.act_as(:admin);
insert into kv select 'o', public.create_order(jsonb_build_object(
  'title', 'Shop signboard', 'needs_design', true, 'needs_installation', true, 'priority', 'urgent',
  'new_customer', jsonb_build_object('name', 'Secret Customer', 'phone', '012-999 8888'),
  'items', jsonb_build_array(jsonb_build_object('product', 'Signboard', 'quantity', 1, 'width', 10, 'height', 3, 'size_unit', 'ft', 'material', 'ACP 3mm'))))::text;
select pg_temp.check((select material = 'ACP 3mm' and width = 10 and size_unit = 'ft' from public.order_items where order_id = (select v::uuid from kv where k = 'o')), 'create_order stores size and material');
select public.save_order_pricing((select v::uuid from kv where k = 'o'),
  (select jsonb_agg(jsonb_build_object('item_id', id, 'unit_price', 4321)) from public.order_items where order_id = (select v::uuid from kv where k = 'o')), 0);
insert into public.installation_details (order_id, site_name, site_address, contact_name, contact_phone, scheduled_at)
values ((select v::uuid from kv where k = 'o'), 'Kedai A', 'Jalan 1', 'Site Boss', '019-777 6666', now() + interval '1 day');
select public.set_order_steps((select v::uuid from kv where k = 'o'), array['printing', 'cutting']);
select pg_temp.check((select count(*) from public.order_production_steps where order_id = (select v::uuid from kv where k = 'o')) = 2, 'admin chooses production steps');
select pg_temp.expect_error($$select public.set_order_steps((select v::uuid from kv where k = 'o'), array['nope'])$$, '%Unknown production step%');

-- Designer cannot choose steps
select pg_temp.act_as(:designer);
select pg_temp.expect_error($$select public.set_order_steps((select v::uuid from kv where k = 'o'), array['printing'])$$, '%cannot choose%');

-- Owner preview and pairing
select pg_temp.act_as(:owner);
select pg_temp.check((public.get_display_feed_preview('office') -> 'orders') @> jsonb_build_array(jsonb_build_object('title', 'Shop signboard')), 'office preview shows new order');
insert into kv select 'wcode', public.create_display_pairing('workshop', 'Workshop TV');
insert into kv select 'ocode', public.create_display_pairing('office', 'Office TV');
select pg_temp.check((select v from kv where k = 'wcode') ~ '^[0-9]{6}$', 'pairing code is 6 digits');
select pg_temp.expect_error($$select pairing_code_hash from public.display_devices$$, '%permission denied%');
reset role;
select pg_temp.check((select pairing_code_hash <> (select v from kv where k = 'wcode') from public.display_devices where name = 'Workshop TV'), 'pairing code stored only as hash, hash not readable through the API');
set role authenticated;

-- Admin cannot see devices or change display settings, and cannot preview
select pg_temp.act_as(:admin);
select pg_temp.check((select count(*) from public.display_devices) = 0, 'admin cannot see display devices');
update public.display_settings set enabled = false;
select pg_temp.expect_error($$select public.get_display_feed_preview('office')$$, '%Only the Owner%');
select pg_temp.expect_error($$select public.create_display_pairing('office', 'x')$$, '%Only the Owner%');

-- The TV, as an anonymous visitor
reset role;
set role anon;
select pg_temp.act_as(null);
select pg_temp.expect_error($$select public.pair_display_device('000000x')$$, '%Invalid or expired%');
insert into kv select 'wtoken', public.pair_display_device((select v from kv where k = 'wcode')) ->> 'token';
insert into kv select 'otoken', public.pair_display_device((select v from kv where k = 'ocode')) ->> 'token';
select pg_temp.expect_error($$select public.pair_display_device((select v from kv where k = 'wcode'))$$, '%Invalid or expired%');
select pg_temp.check(length((select v from kv where k = 'wtoken')) = 64, 'device token issued once per code');

insert into kv select 'wfeed', public.get_display_feed((select v from kv where k = 'wtoken'))::text;
insert into kv select 'ofeed', public.get_display_feed((select v from kv where k = 'otoken'))::text;
select pg_temp.check((select v::jsonb ->> 'display' from kv where k = 'wfeed') = 'workshop', 'workshop token gets the workshop feed only');
select pg_temp.check((select v not like '%4321%' and v not like '%unit_price%' and v not like '%amount_paid%' and v not like '%payment%' from kv where k in ('wfeed', 'ofeed') limit 1)
  and (select bool_and(v not like '%4321%' and v not like '%payment%' and v not like '%total%') from kv where k in ('wfeed', 'ofeed')), 'no price or payment in any feed');
select pg_temp.check((select bool_and(v not like '%999 8888%' and v not like '%777 6666%' and v not like '%Site Boss%') from kv where k in ('wfeed', 'ofeed')), 'no customer phone or site contact in any feed');
select pg_temp.check((select v not like '%Secret Customer%' from kv where k = 'wfeed'), 'workshop feed hides customer name (D3)');
select pg_temp.check((select v like '%Secret Customer%' from kv where k = 'ofeed'), 'office feed shows customer name');
select pg_temp.check((select v like '%ACP 3mm%' and v like '%Kedai A%' from kv where k = 'wfeed'), 'workshop feed has material and site name');
select pg_temp.check((select v not like '%@t%' from kv where k = 'ofeed'), 'no staff email in feed');

-- A display token cannot do anything else
select pg_temp.expect_error($$select public.build_display_feed('office')$$, '%permission denied%');
select pg_temp.expect_error($$select public.get_display_feed_preview('office')$$, '%permission denied%');
select pg_temp.expect_error($$select public.create_order('{}')$$, '%permission denied%');
select pg_temp.expect_error($$select public.set_step_done(gen_random_uuid(), 'printing', true)$$, '%permission denied%');
select pg_temp.expect_error($$select public.change_order_status(gen_random_uuid(), 'completed', '')$$, '%permission denied%');
select pg_temp.expect_error($$select * from public.orders$$, '%permission denied%');
select pg_temp.expect_error($$select * from public.display_devices$$, '%permission denied%');
select pg_temp.expect_error($$select public.get_display_feed('short')$$, '%DISPLAY_NOT_AUTHORISED%');
select pg_temp.expect_error($$select public.get_display_feed(repeat('a', 64))$$, '%DISPLAY_NOT_AUTHORISED%');

reset role;
insert into kv select 'v1', public.display_feed_version((select v from kv where k = 'wtoken'))::text;
set role authenticated;

-- Workflow drives the boards; steps never change status
select pg_temp.act_as(:admin);
select public.change_order_status((select v::uuid from kv where k = 'o'), 'design', '');
select pg_temp.act_as(:designer);
select public.start_design((select v::uuid from kv where k = 'o'));
select pg_temp.check(exists (select 1 from public.order_events where order_id = (select v::uuid from kv where k = 'o') and kind = 'design_started'), 'designer records design started (D1)');
select public.change_order_status((select v::uuid from kv where k = 'o'), 'awaiting_approval', '');
select pg_temp.expect_error($$select public.start_design((select v::uuid from kv where k = 'o'))$$, '%not in Design%');
select public.change_order_status((select v::uuid from kv where k = 'o'), 'approved', 'OK on WhatsApp');
select pg_temp.act_as(:admin);
select public.set_order_assignees((select v::uuid from kv where k = 'o'), 'production', array[:prod1]::uuid[]);
select pg_temp.act_as(:prod1);
select pg_temp.expect_error($$select public.set_step_done((select v::uuid from kv where k = 'o'), 'printing', true)$$, '%Start production first%');
select public.change_order_status((select v::uuid from kv where k = 'o'), 'production', '');
select public.set_step_done((select v::uuid from kv where k = 'o'), 'printing', true);
select pg_temp.expect_error($$select public.set_step_done((select v::uuid from kv where k = 'o'), 'fabrication', true)$$, '%not part of the job%');
select pg_temp.check((select status from public.orders where id = (select v::uuid from kv where k = 'o')) = 'production', 'step done does not change status (D2)');
select pg_temp.act_as(:prod2);
select pg_temp.expect_error($$select public.set_step_done((select v::uuid from kv where k = 'o'), 'cutting', true)$$, '%no access%');

reset role;
select pg_temp.check(public.display_feed_version((select v from kv where k = 'wtoken')) > (select v::bigint from kv where k = 'v1'), 'feed version changes when orders change');
select pg_temp.check((public.get_display_feed((select v from kv where k = 'wtoken')) -> 'orders') @> jsonb_build_array(jsonb_build_object('status', 'production',
  'steps', jsonb_build_array(jsonb_build_object('key', 'printing')))), 'workshop feed shows production job with steps');
set role authenticated;

-- Owner revokes the workshop TV and disables the office display
select pg_temp.act_as(:owner);
select public.revoke_display_device((select id from public.display_devices where name = 'Workshop TV'));
update public.display_settings set enabled = false where display = 'office';
select pg_temp.check((select count(*) from public.audit_log where table_name = 'display_devices') >= 3, 'device changes audited');
reset role;
set role anon;
select pg_temp.expect_error($$select public.get_display_feed((select v from kv where k = 'wtoken'))$$, '%DISPLAY_REVOKED%');
select pg_temp.expect_error($$select public.display_feed_version((select v from kv where k = 'otoken'))$$, '%DISPLAY_DISABLED%');
reset role;
update public.display_settings set enabled = true where display = 'office';
set role anon;
select pg_temp.check((public.get_display_feed((select v from kv where k = 'otoken')) ->> 'display') = 'office', 'office display works again when re-enabled');
reset role;
\echo JOB BOARD TESTS PASSED
