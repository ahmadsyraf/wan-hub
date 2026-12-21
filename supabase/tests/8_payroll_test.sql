-- Payslips (Owner only; staff see their own once paid).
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
create temp table s (k text primary key, v uuid);
grant all on s to authenticated;
set role authenticated;

-- Only the Owner writes
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$select public.save_payslip('{"user_id":"00000000-0000-0000-0000-00000000000e","period":"2026-11-01","basic":1}')$$, '%Only the Owner%');

select pg_temp.act_as(:owner);
insert into s values ('p', public.save_payslip(jsonb_build_object('user_id', :prod2, 'period', '2026-11-15', 'basic', 2000,
  'allowances', '[{"label":"Transport","amount":150}]'::jsonb, 'overtime', 100, 'deductions', '[{"label":"Advance","amount":200}]'::jsonb,
  'epf_employee', 247.50, 'epf_employer', 292.50, 'socso_employee', 11.25, 'socso_employer', 39.35,
  'eis_employee', 4.50, 'eis_employer', 4.50, 'pcb', 0)));
select pg_temp.check((select period = '2026-11-01' and gross = 2250 and total_deductions = 463.25 and net = 1786.75 and status = 'draft'
  from public.payslips where id = (select v from s where k = 'p')), 'gross, deductions and net worked out on the server');
select pg_temp.expect_error($$select public.save_payslip(jsonb_build_object('user_id', '00000000-0000-0000-0000-00000000000e', 'period', '2026-11-01', 'basic', 100, 'pcb', 200))$$, '%more than the gross%');
select pg_temp.expect_error($$select public.save_payslip(jsonb_build_object('user_id', '00000000-0000-0000-0000-00000000000e', 'period', '2026-11-01', 'basic', -1))$$, '%negative%');
select pg_temp.expect_error($$select public.save_payslip(jsonb_build_object('user_id', '00000000-0000-0000-0000-00000000000e', 'period', '2026-11-01', 'allowances', '[{"label":"","amount":5}]'::jsonb))$$, '%needs a name%');
-- Saving the same month again updates the same draft
select pg_temp.check(public.save_payslip(jsonb_build_object('user_id', :prod2, 'period', '2026-11-01', 'basic', 2100)) = (select v from s where k = 'p'), 'one payslip per person per month');

-- Staff cannot see a draft
select pg_temp.act_as(:prod2);
select pg_temp.check((select count(*) from public.payslips) = 0, 'staff do not see a draft payslip');
select pg_temp.expect_error($$select public.mark_payslips_paid(array[(select v from s where k = 'p')])$$, '%Only the Owner%');

-- Paid: visible to the staff member, locked for edits, not deletable
select pg_temp.act_as(:owner);
select pg_temp.check(public.mark_payslips_paid(array[(select v from s where k = 'p')]) = 1, 'owner marks paid');
select pg_temp.expect_error($$select public.save_payslip(jsonb_build_object('user_id', '00000000-0000-0000-0000-00000000000e', 'period', '2026-11-01', 'basic', 1))$$, '%already paid%');
select pg_temp.expect_error($$select public.delete_payslip((select v from s where k = 'p'))$$, '%Only a draft%');
select pg_temp.act_as(:prod2);
select pg_temp.check((select count(*) from public.payslips) = 1, 'staff see their own paid payslip');
select pg_temp.act_as(:admin);
select pg_temp.check((select count(*) from public.payslips) = 0, 'admin cannot see anyone''s payslip');

-- Reopen hides it again
select pg_temp.act_as(:owner);
select public.reopen_payslip((select v from s where k = 'p'));
select pg_temp.act_as(:prod2);
select pg_temp.check((select count(*) from public.payslips) = 0, 'reopened payslip is hidden from staff');
update public.staff_details set bank_account_no = '999' where user_id = auth.uid();
select pg_temp.check((select bank_account_no from public.staff_details where user_id = auth.uid()) = '', 'staff cannot change their own bank details');

reset role;
select pg_temp.check((select count(*) from public.audit_log where table_name = 'payslips') >= 3, 'payslip changes are audited');
\echo PAYROLL TESTS PASSED
