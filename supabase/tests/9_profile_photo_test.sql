-- Profile photos: own or Owner only.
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
\set prod2 '''00000000-0000-0000-0000-00000000000e'''
set role authenticated;

select pg_temp.act_as(:prod2);
select public.set_profile_photo(:prod2, 'data:image/jpeg;base64,AAAA');
select pg_temp.check((select count(*) from public.profile_photos) = 1, 'staff set their own photo');
select pg_temp.expect_error($$select public.set_profile_photo('00000000-0000-0000-0000-00000000000b', 'data:image/jpeg;base64,AAAA')$$, '%only change your own%');
select pg_temp.expect_error($$select public.set_profile_photo('00000000-0000-0000-0000-00000000000e', 'data:text/html;base64,AAAA')$$, '%not valid%');
select pg_temp.expect_error($$insert into public.profile_photos values ('00000000-0000-0000-0000-00000000000e', 'data:image/jpeg;base64,BB')$$, '%denied%');

select pg_temp.act_as(:admin);
select pg_temp.check((select count(*) from public.profile_photos) = 0, 'others cannot see someone else''s photo');

select pg_temp.act_as(:owner);
select pg_temp.check((select count(*) from public.profile_photos) = 1, 'owner sees all photos');
select public.set_profile_photo(:prod2, null);
select pg_temp.check((select count(*) from public.profile_photos) = 0, 'owner can remove a photo');
reset role;
select pg_temp.check((select count(*) from public.audit_log where table_name = 'profile_photos' and after is null) >= 2, 'photo changes are audited without the image data');
\echo PROFILE PHOTO TESTS PASSED
