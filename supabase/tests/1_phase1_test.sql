-- Phase 1 database tests. Run with supabase/tests/run.sh (plain PostgreSQL + stubs).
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

-- Fixtures (as superuser)
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'owner@t'),
  ('00000000-0000-0000-0000-00000000000b', 'admin@t'),
  ('00000000-0000-0000-0000-00000000000c', 'designer@t'),
  ('00000000-0000-0000-0000-00000000000d', 'prod1@t'),
  ('00000000-0000-0000-0000-00000000000e', 'prod2@t');
insert into public.profiles (id, email, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@t', 'Owner', 'owner'),
  ('00000000-0000-0000-0000-00000000000b', 'admin@t', 'Admin', 'admin'),
  ('00000000-0000-0000-0000-00000000000c', 'designer@t', 'Designer', 'designer'),
  ('00000000-0000-0000-0000-00000000000d', 'prod1@t', 'Prod 1', 'production'),
  ('00000000-0000-0000-0000-00000000000e', 'prod2@t', 'Prod 2', 'production');

\set owner '''00000000-0000-0000-0000-00000000000a'''
\set admin '''00000000-0000-0000-0000-00000000000b'''
\set designer '''00000000-0000-0000-0000-00000000000c'''
\set prod1 '''00000000-0000-0000-0000-00000000000d'''
\set prod2 '''00000000-0000-0000-0000-00000000000e'''

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

set role authenticated;

-- 1. RLS is on for every public table
select pg_temp.check(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 'every public table has RLS enabled');

-- 2. Permissions
select pg_temp.act_as(:prod1);
select pg_temp.check((public.my_permissions() ->> 'pricing') = 'none', 'production pricing = none');
select pg_temp.check((public.my_permissions() ->> 'orders') = 'limited', 'production orders = assigned only');
select pg_temp.check((public.my_permissions() ->> 'calculator') = 'none', 'production calculator = none');
select pg_temp.act_as(:admin);
select pg_temp.check((public.my_permissions() ->> 'material_cost') = 'none', 'admin material cost = none');
select pg_temp.check((public.my_permissions() ->> 'discount') = 'none', 'admin discount = none by default');
select pg_temp.act_as(:owner);
select pg_temp.check((public.my_permissions() ->> 'finance') = 'full', 'owner finance = full');

-- Owner gives Production pricing: hard cap keeps it at none.
insert into public.user_permissions values (:prod1, 'pricing', 'full');
select pg_temp.act_as(:prod1);
select pg_temp.check((public.my_permissions() ->> 'pricing') = 'none', 'production pricing stays none even if owner sets it (confirmed rule)');
select pg_temp.act_as(:owner);
delete from public.user_permissions where user_id = :prod1 and module = 'pricing';
select pg_temp.check((select count(*) from public.audit_log where table_name = 'user_permissions') = 2, 'permission changes are audited');

-- Non-owner cannot change permissions or read audit
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$insert into public.user_permissions values ('00000000-0000-0000-0000-00000000000b', 'discount', 'use')$$, '%row-level security%');
select pg_temp.check((select count(*) from public.audit_log) = 0, 'admin sees no audit log');
select pg_temp.check((select count(*) from public.profiles) = 1, 'admin sees only own profile');
select pg_temp.check((select count(*) from public.list_staff_names()) = 5, 'staff names list visible for assignment');
update public.profiles set role = 'owner' where id = :admin;
select pg_temp.check((select public.my_permissions() ->> 'finance') = 'none', 'admin cannot promote self to owner');

-- Owner cannot deactivate self
select pg_temp.act_as(:owner);
select pg_temp.expect_error($$update public.profiles set active = false where id = '00000000-0000-0000-0000-00000000000a'$$, '%cannot deactivate%');

-- 3. Orders
select pg_temp.act_as(:prod1);
select pg_temp.expect_error($$select public.create_order('{"title":"x","new_customer":{"name":"c"}}')$$, '%cannot create orders%');
select pg_temp.expect_error($$insert into public.orders (order_no, customer_name, title) values ('x','x','x')$$, '%');

select pg_temp.act_as(:admin);
insert into ids select 'o1', public.create_order(jsonb_build_object(
  'title', 'Signboard', 'needs_design', true, 'needs_installation', true,
  'new_customer', jsonb_build_object('name', 'Cust A', 'phone', '012-345 6789'),
  'items', jsonb_build_array(jsonb_build_object('product', 'Signboard', 'quantity', 2))));
insert into ids select 'o2', public.create_order(jsonb_build_object(
  'title', 'Stickers', 'needs_design', false, 'needs_installation', false,
  'customer_id', (select id from public.customers limit 1),
  'items', jsonb_build_array(jsonb_build_object('product', 'Sticker', 'quantity', 10))));
select pg_temp.check((select order_no from public.orders where id = (select v from ids where k = 'o1'))
  ~ '^WAN-[0-9]{4}-0001$', 'order number format WAN-YYMM-0001');
select pg_temp.check((select order_no from public.orders where id = (select v from ids where k = 'o2')) ~ '-0002$', 'second order number increments');
select pg_temp.check((select count(*) from public.order_ids_by_phone('3456789')) = 2, 'search orders by customer phone');

-- Direct status change is blocked
select pg_temp.expect_error($$update public.orders set status = 'completed' where id = (select v from ids where k = 'o1')$$, '%change_order_status%');

-- Pricing by admin; discount blocked for admin
select public.save_order_pricing((select v from ids where k = 'o1'),
  (select jsonb_agg(jsonb_build_object('item_id', id, 'unit_price', 500)) from public.order_items where order_id = (select v from ids where k = 'o1')), 0);
select pg_temp.check((select total from public.order_pricing where order_id = (select v from ids where k = 'o1')) = 1000, 'total computed on server (2 x 500)');
select pg_temp.expect_error($$select public.save_order_pricing((select v from ids where k = 'o1'), '[]', 50)$$, '%discount%');
select pg_temp.expect_error($$insert into public.order_pricing (order_id) values ((select v from ids where k = 'o2'))$$, '%permission denied%');

-- Owner allows Admin discount; then it works
select pg_temp.act_as(:owner);
insert into public.user_permissions values (:admin, 'discount', 'use');
select pg_temp.act_as(:admin);
select public.save_order_pricing((select v from ids where k = 'o1'),
  (select jsonb_agg(jsonb_build_object('item_id', id, 'unit_price', 500)) from public.order_items where order_id = (select v from ids where k = 'o1')), 100);
select pg_temp.check((select total from public.order_pricing where order_id = (select v from ids where k = 'o1')) = 900, 'admin discount works after owner allows it');

-- Wrong transition: o1 needs design so cannot go straight to production
select pg_temp.expect_error($$select public.change_order_status((select v from ids where k = 'o1'), 'production', '')$$, '%not allowed%');
select public.change_order_status((select v from ids where k = 'o1'), 'design', '');

-- Production cannot see unassigned orders
select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.orders) = 0, 'production sees no unassigned orders');

-- Designer sees design-related order o1 but not o2
select pg_temp.act_as(:designer);
select pg_temp.check((select count(*) from public.orders) = 1, 'designer sees only design-related orders');
select public.change_order_status((select v from ids where k = 'o1'), 'awaiting_approval', '');
select pg_temp.expect_error($$select public.change_order_status((select v from ids where k = 'o1'), 'approved', '')$$, '%note is required%');
insert into public.order_files (order_id, kind, name, storage_path) values ((select v from ids where k = 'o1'), 'artwork', 'a.pdf', 'p/a.pdf');
insert into public.order_files (order_id, kind, name, storage_path) values ((select v from ids where k = 'o1'), 'approval', 'proof.png', 'p/proof.png');
select public.change_order_status((select v from ids where k = 'o1'), 'approved', 'Customer approved on WhatsApp');
select pg_temp.check((select approved_at is not null from public.order_files where storage_path = 'p/a.pdf'), 'artwork marked approved on approval');

-- Assign production to prod1 (admin)
select pg_temp.act_as(:admin);
select public.set_order_assignees((select v from ids where k = 'o1'), 'production', array[:prod1]::uuid[]);
select public.set_order_assignees((select v from ids where k = 'o1'), 'installation', array[:prod1, :prod2]::uuid[]);
select pg_temp.check((select count(*) from public.order_assignments where order_id = (select v from ids where k = 'o1')) = 3, 'multiple assignees by job type');

-- Production: sees assigned order, no price, only approved artwork
select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.orders) = 1, 'production sees assigned order');
select pg_temp.check((select count(*) from public.order_pricing) = 0, 'production cannot read order_pricing');
select pg_temp.check((select count(*) from public.customers) = 0, 'production cannot read customer contacts');
insert into public.order_files (order_id, kind, name, storage_path, approved_at) values ((select v from ids where k = 'o1'), 'photo', 'done.jpg', 'p/done.jpg', null);
select pg_temp.expect_error($$insert into public.order_files (order_id, kind, name, storage_path) values ((select v from ids where k = 'o1'), 'artwork', 'x.pdf', 'p/x.pdf')$$, '%row-level security%');
select pg_temp.check((select count(*) from public.order_files) = 2 and (select count(*) from public.order_files where kind = 'approval') = 0, 'production sees approved artwork and photos, not approval proof; cannot upload artwork');
select pg_temp.expect_error($$select public.save_order_pricing((select v from ids where k = 'o1'), '[]', 0)$$, '%cannot set prices%');
select public.change_order_status((select v from ids where k = 'o1'), 'production', '');
select public.record_order_delay((select v from ids where k = 'o1'), 'material', 'Waiting for material');
select pg_temp.expect_error($$select public.change_order_status((select v from ids where k = 'o1'), 'ready_for_collection', '')$$, '%not allowed%');
select public.change_order_status((select v from ids where k = 'o1'), 'installation', '');

-- prod2 is only on installation, not production; can complete installation
select pg_temp.act_as(:prod2);
select public.change_order_status((select v from ids where k = 'o1'), 'completed', '');
select pg_temp.check((select status from public.orders where id = (select v from ids where k = 'o1')) = 'completed', 'installation completed by assigned installer');

-- Hold / resume / cancel by admin only
select pg_temp.act_as(:prod1);
select pg_temp.expect_error($$select public.change_order_status((select v from ids where k = 'o2'), 'on_hold', 'x')$$, '%no access%');
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$select public.change_order_status((select v from ids where k = 'o2'), 'on_hold', '')$$, '%note is required%');
select public.change_order_status((select v from ids where k = 'o2'), 'on_hold', 'Customer travelling');
select public.change_order_status((select v from ids where k = 'o2'), 'new', '');
select pg_temp.check((select status from public.orders where id = (select v from ids where k = 'o2')) = 'new', 'resume returns to previous status');
select public.change_order_status((select v from ids where k = 'o2'), 'production', '');

-- Timeline and audit
select pg_temp.check((select count(*) from public.order_events where order_id = (select v from ids where k = 'o1') and kind = 'delay' and delay_reason = 'material') = 1, 'delay recorded with reason');
select pg_temp.act_as(:owner);
select pg_temp.check((select count(*) from public.audit_log where table_name = 'orders' and action = 'UPDATE' and actor_id = :prod2) >= 1, 'status change audited with actor');
select pg_temp.check((select count(*) from public.audit_log where table_name = 'order_pricing') >= 2, 'pricing changes audited');

-- Deactivated user sees nothing
reset role;
update public.profiles set active = false where id = :prod1;
set role authenticated;
select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.orders) = 0, 'deactivated user sees no orders');
select pg_temp.check((public.my_permissions() ->> 'orders') = 'none', 'deactivated user has no permissions');

-- Anonymous gets nothing
reset role;
set role anon;
select pg_temp.expect_error($$select count(*) from public.orders$$, '%permission denied%');
reset role;
\echo ALL TESTS PASSED
