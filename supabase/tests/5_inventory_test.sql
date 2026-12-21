-- Phase 2: Inventory and Material Cost.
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

-- An order prod2 is assigned to, and one they are not.
create temp table t (k text primary key, v uuid);
insert into t select 'assigned', order_id from public.order_assignments where user_id = :prod2 limit 1;
insert into t select 'other', id from public.orders where id not in (select order_id from public.order_assignments where user_id = :prod2) limit 1;
grant all on t to authenticated;
set role authenticated;

-- Admin (inventory manage) adds a material and records stock
select pg_temp.act_as(:admin);
insert into t values ('acp', public.save_material('{"name":"ACP 3mm","code":"ACP3","category":"boards","unit":"sheet","low_stock_level":3}'));
select public.record_stock_movement((select v from t where k = 'acp'), 'received', 10, null, 'opening');
select pg_temp.check((select on_hand from public.materials where id = (select v from t where k = 'acp')) = 10, 'stock received updates on hand');
select pg_temp.expect_error($$select public.record_stock_movement((select v from t where k = 'acp'), 'adjusted', -1, null, '')$$, '%reason is required%');
select public.record_stock_movement((select v from t where k = 'acp'), 'adjusted', -1, null, 'damaged');
select pg_temp.check((select on_hand from public.materials where id = (select v from t where k = 'acp')) = 9, 'adjustment with reason');
select pg_temp.expect_error($$select public.get_material_cost_overview()$$, '%Only the Owner%');
select pg_temp.expect_error($$select public.add_material_cost((select v from t where k = 'acp'), 'X', 1)$$, '%Only the Owner%');
select pg_temp.check((select count(*) from public.material_costs) = 0, 'admin cannot read material costs');

-- Owner records cost history and a markup rule
select pg_temp.act_as(:owner);
select public.add_material_cost((select v from t where k = 'acp'), 'Supplier A', 90, current_date - 10, '');
select public.add_material_cost((select v from t where k = 'acp'), 'Supplier B', 100, current_date - 1, 'price up');
select public.set_material_price_rule((select v from t where k = 'acp'), 'markup', 50);
select pg_temp.check((select unit_cost = 100 and selling_price = 150 and margin_pct = 33.3 from public.get_material_cost_overview() where material_id = (select v from t where k = 'acp')), 'current cost, markup selling price and margin');
select pg_temp.check((select count(*) from public.material_costs) = 2, 'cost history kept');

-- Production (inventory limited): use stock on an assigned job, never see costs
select pg_temp.act_as(:prod2);
select pg_temp.check((select count(*) from public.materials) = 1, 'production sees materials and quantities');
select public.record_stock_movement((select v from t where k = 'acp'), 'used', 2, (select v from t where k = 'assigned'), '');
select pg_temp.check((select on_hand from public.materials where id = (select v from t where k = 'acp')) = 7, 'usage reduces stock');
select pg_temp.check((select count(*) from public.stock_movements where order_id = (select v from t where k = 'assigned')) = 1, 'usage linked to order');
select pg_temp.expect_error($$select public.record_stock_movement((select v from t where k = 'acp'), 'received', 5)$$, '%Only inventory managers%');
select pg_temp.expect_error($$select public.record_stock_movement((select v from t where k = 'acp'), 'used', 100)$$, '%Not enough stock%');
select pg_temp.expect_error($$select public.record_stock_movement((select v from t where k = 'acp'), 'used', 1, (select v from t where k = 'other'))$$, '%no access%');
select pg_temp.expect_error($$select public.record_stock_movement((select v from t where k = 'acp'), 'used', -1)$$, '%more than zero%');
select pg_temp.check((select count(*) from public.material_costs) = 0, 'production cannot read material costs');
select pg_temp.check((select count(*) from public.stock_movement_costs) = 0, 'production cannot read usage costs');
select pg_temp.check((select count(*) from public.material_price_rules) = 0, 'production cannot read selling rules');
select pg_temp.expect_error($$select public.save_material('{"name":"X","category":"boards"}')$$, '%cannot edit materials%');
select pg_temp.expect_error($$update public.materials set on_hand = 999$$, '%permission denied%');
select pg_temp.expect_error($$insert into public.stock_movements (material_id, kind, qty, balance_after) values ((select v from t where k = 'acp'), 'received', 5, 5)$$, '%permission denied%');

-- Even if the Owner gives Admin "material_cost", the hard rule keeps it Owner only
reset role;
insert into public.user_permissions values (:admin, 'material_cost', 'full') on conflict do nothing;
set role authenticated;
select pg_temp.act_as(:admin);
select pg_temp.check((public.my_permissions() ->> 'material_cost') = 'none', 'material cost stays owner only (confirmed rule)');
select pg_temp.check((select count(*) from public.stock_movement_costs) = 0, 'admin cannot read usage costs');

-- Owner sees the cost snapshot of the usage; it does not change when prices change later
select pg_temp.act_as(:owner);
select pg_temp.check((select amount from public.stock_movement_costs) = 200, 'usage cost snapshot = 2 x RM100');
select public.add_material_cost((select v from t where k = 'acp'), 'Supplier C', 120, current_date, '');
select pg_temp.check((select amount from public.stock_movement_costs) = 200, 'snapshot unchanged after new price');
select pg_temp.check((select count(*) from public.audit_log where table_name in ('materials', 'stock_movements', 'material_costs')) >= 5, 'inventory and cost changes audited');

-- Designer (inventory view) can look but not record
select pg_temp.act_as(:designer);
select pg_temp.check((select count(*) from public.materials) = 1, 'designer can view inventory');
select pg_temp.expect_error($$select public.record_stock_movement((select v from t where k = 'acp'), 'used', 1)$$, '%cannot record%');
reset role;
delete from public.user_permissions where user_id = :admin and module = 'material_cost';
\echo INVENTORY TESTS PASSED
