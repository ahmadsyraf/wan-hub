-- Selling price and payment: Owner and Admin only.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function pg_temp.act_as(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;
\set admin '''00000000-0000-0000-0000-00000000000b'''
\set designer '''00000000-0000-0000-0000-00000000000c'''
insert into public.user_permissions values (:designer, 'pricing', 'full') on conflict do nothing;
set role authenticated;
select pg_temp.act_as(:designer);
select pg_temp.check((public.my_permissions() ->> 'pricing') = 'none', 'designer pricing = none even if owner sets it');
select pg_temp.check((select count(*) from public.order_pricing) = 0, 'designer cannot read any selling price or payment');
select pg_temp.act_as(:admin);
select pg_temp.check((public.my_permissions() ->> 'pricing') = 'manage', 'admin can still enter prices and payment');
select pg_temp.check((select count(*) from public.order_pricing) > 0, 'admin can read selling prices');
reset role;
\echo PRICING TESTS PASSED
