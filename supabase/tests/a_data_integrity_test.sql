-- Data integrity for future performance reviews (migration 0011, audit report section E).
-- Each block re-runs a problem found in the 21 Dec 2026 audit and checks it is now fixed.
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
\set prod1 '''00000000-0000-0000-0000-00000000000d'''
\set prod2 '''00000000-0000-0000-0000-00000000000e'''
create or replace function pg_temp.perf(p_user uuid, p_job text, p_col text) returns int language sql as $$
  select coalesce((select (to_jsonb(r) ->> p_col)::int from public.get_staff_performance(public.kl_today() - 1, public.kl_today() + 1) r
    where r.user_id = p_user and r.job_type = p_job), 0) $$;
create temp table base (k text primary key, v int);
grant all on base to authenticated;
create temp table di (k text primary key, v uuid);
grant all on di to authenticated;
-- Earlier test files deactivate prod1; this file needs everyone active.
update public.profiles set active = true;
set role authenticated;

-- ---------------------------------------------------------------- E7 lists and complexity
select pg_temp.act_as(:admin);
select pg_temp.check((select count(*) from public.lookup_options where list = 'complexity') = 3, 'staff can read the Owner lists');
select pg_temp.expect_error($$select public.save_lookup_option('complexity', null, 'Huge')$$, '%Only the Owner%');
select pg_temp.expect_error($$insert into public.lookup_options (list, key, label) values ('complexity', 'x', 'X')$$, '%permission denied%');
insert into di values ('o', public.create_order(jsonb_build_object('title', 'Integrity job', 'needs_design', false, 'complexity', 'complex',
  'deadline', (now() - interval '1 day')::text, 'new_customer', jsonb_build_object('name', 'Integrity Cust'),
  'items', jsonb_build_array(jsonb_build_object('product', 'Banner', 'quantity', 1)))));
select pg_temp.check((select complexity = 'complex' and original_deadline = deadline from public.orders where id = (select v from di where k = 'o')),
  'complexity stored; original deadline kept on creation');
select pg_temp.expect_error($$select public.create_order('{"title":"x","complexity":"nonsense","new_customer":{"name":"c"}}')$$, '%Unknown complexity%');
select pg_temp.act_as(:owner);
select pg_temp.check(public.save_lookup_option('complexity', null, 'Very complex') = 'very_complex', 'owner adds a list entry (key made from the name)');
select public.save_lookup_option('complexity', 'very_complex', 'Very complex', null, false);
select pg_temp.check(not (select active from public.lookup_options where list = 'complexity' and key = 'very_complex'), 'owner retires an entry instead of deleting it');

-- ---------------------------------------------------------------- E1 deadline history
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$update public.orders set deadline = now() + interval '9 days' where id = (select v from di where k = 'o')$$, '%set_order_deadline%');
select pg_temp.expect_error($$select public.set_order_deadline((select v from di where k = 'o'), now() + interval '3 days')$$, '%Choose a reason%');
select pg_temp.expect_error($$select public.set_order_deadline((select v from di where k = 'o'), now() + interval '3 days', 'other', '')$$, '%explain%');
select public.set_order_deadline((select v from di where k = 'o'), now() + interval '3 days', 'staff_behind', 'printer queue');
select pg_temp.check((select count(*) = 1 and bool_and(reason = 'staff_behind' and changed_by = :admin and old_deadline < new_deadline)
  from public.order_deadline_changes where order_id = (select v from di where k = 'o')), 'deadline change kept with old, new, reason and who');
select pg_temp.check((select original_deadline < deadline from public.orders where id = (select v from di where k = 'o')), 'original deadline unchanged');
reset role;
select pg_temp.check(public.order_fair_deadline((select v from di where k = 'o')) = (select original_deadline from public.orders where id = (select v from di where k = 'o')),
  'a staff-caused extension does not move the deadline used in the work record');
set role authenticated;
select pg_temp.check(exists (select 1 from public.order_events where order_id = (select v from di where k = 'o') and kind = 'update' and note like 'Deadline %Work is behind%'),
  'deadline change shows on the order timeline');

-- ---------------------------------------------------------------- E2 assignment history + E8 self-assignment
select public.set_order_assignees((select v from di where k = 'o'), 'production', array[:prod1, :prod2]::uuid[]);
select public.change_order_status((select v from di where k = 'o'), 'production', '');
select public.set_order_assignees((select v from di where k = 'o'), 'production', array[:prod1]::uuid[]);
select pg_temp.check((select count(*) = 2 and count(*) filter (where removed_at is not null and removed_by = :admin and user_id = :prod2) = 1
  from public.order_assignment_history where order_id = (select v from di where k = 'o')), 'removing someone ends their history row, it is not deleted');
select pg_temp.check((select count(*) from public.order_assignments where order_id = (select v from di where k = 'o')) = 1, 'current assignments still show only active staff');
select public.set_order_assignees((select v from di where k = 'o'), 'production', array[:prod1, :prod2]::uuid[]);
select pg_temp.check((select count(*) from public.order_assignment_history where order_id = (select v from di where k = 'o') and user_id = :prod2) = 2,
  'adding back opens a new history row');
reset role;
insert into public.user_permissions values (:designer, 'design', 'manage') on conflict do nothing;
set role authenticated;
select pg_temp.act_as(:admin);
insert into di values ('d', public.create_order(jsonb_build_object('title', 'Logo', 'needs_design', true, 'new_customer', jsonb_build_object('name', 'Logo Cust'))));
select pg_temp.act_as(:designer);
select pg_temp.expect_error($$select public.set_order_assignees((select v from di where k = 'd'), 'design', array['00000000-0000-0000-0000-00000000000c']::uuid[])$$, '%Only the Owner or an Admin%');
select pg_temp.expect_error($$select public.touch_order((select v from di where k = 'd'))$$, '%permission denied%');

-- ---------------------------------------------------------------- E5 step history
select pg_temp.act_as(:admin);
select public.set_order_steps((select v from di where k = 'o'), array['printing', 'cutting']);
select pg_temp.act_as(:prod1);
select public.start_step((select v from di where k = 'o'), 'printing');
select pg_temp.expect_error($$select public.start_step((select v from di where k = 'o'), 'printing')$$, '%already started%');
select public.set_step_done((select v from di where k = 'o'), 'printing', true);
select public.set_step_done((select v from di where k = 'o'), 'printing', false);
select pg_temp.act_as(:prod2);
select public.set_step_done((select v from di where k = 'o'), 'printing', true);
select pg_temp.check((select string_agg(action || ':' || case actor_id when :prod1 then 'p1' else 'p2' end, ',' order by at)
  from public.order_step_events where order_id = (select v from di where k = 'o')) = 'started:p1,done:p1,undone:p1,done:p2',
  'every start, done and undo is kept with who did it (rework visible)');
select pg_temp.check((select started_by = :prod1 and done_by = :prod2 from public.order_production_steps where order_id = (select v from di where k = 'o') and step = 'printing'),
  'step keeps its start time and person');
select pg_temp.expect_error($$select public.set_step_done((select v from di where k = 'o'), 'printing', true)$$, '%already done%');

-- ---------------------------------------------------------------- E3 delays
select pg_temp.expect_error($$select public.record_order_delay((select v from di where k = 'o'), 'not_a_cause', 'x')$$, '%cause%');
insert into di values ('dl1', public.record_order_delay((select v from di where k = 'o'), 'customer_approval', 'customer slow (self-reported)'));
select pg_temp.check((select status = 'pending' and stage = 'production' and logged_by = :prod2 from public.order_delays where id = (select v from di where k = 'dl1')),
  'a delay reported by staff waits for confirmation; stage taken from the order');
select pg_temp.expect_error($$select public.decide_order_delay((select v from di where k = 'dl1'), true)$$, '%Owner or an Admin%');
select public.end_order_delay((select v from di where k = 'dl1'));
select pg_temp.check((select ended_at is not null from public.order_delays where id = (select v from di where k = 'dl1')), 'reporter records when the delay ended');

-- ---------------------------------------------------------------- E6 work issues
select pg_temp.expect_error($$select public.record_work_issue(jsonb_build_object('order_id', (select v from di where k = 'o'), 'issue_type', 'wastage', 'description', 'cut wrong'))$$, '%material and quantity%');
insert into di values ('w1', public.record_work_issue(jsonb_build_object('order_id', (select v from di where k = 'o'), 'issue_type', 'rework',
  'description', 'Banner reprinted: colour off', 'responsible_user_id', :prod1)));
select pg_temp.act_as(:prod1);
select pg_temp.check((select count(*) from public.work_issues where id = (select v from di where k = 'w1')) = 0, 'person named does not see an unconfirmed issue');
select pg_temp.expect_error($$select public.decide_work_issue((select v from di where k = 'w1'), true)$$, '%Owner or an Admin%');
select pg_temp.act_as(:admin);
select public.decide_work_issue((select v from di where k = 'w1'), true, 'checked the print');
select pg_temp.act_as(:prod1);
select pg_temp.check((select status = 'confirmed' from public.work_issues where id = (select v from di where k = 'w1')), 'person named sees it once confirmed');
select pg_temp.check(exists (select 1 from public.order_events where order_id = (select v from di where k = 'o') and kind = 'issue' and note not like '%Prod%'),
  'timeline shows the issue type without naming anyone');

-- ---------------------------------------------------------------- Work record: the audit's failing cases
select pg_temp.act_as(:owner);
insert into base values
  ('p1_completed', pg_temp.perf(:prod1, 'production', 'completed')), ('p1_late_other', pg_temp.perf(:prod1, 'production', 'late_other')),
  ('p1_late_customer', pg_temp.perf(:prod1, 'production', 'late_customer')), ('p1_issues', pg_temp.perf(:prod1, 'production', 'issues_confirmed')),
  ('p2_completed', pg_temp.perf(:prod2, 'production', 'completed')), ('p2_moved', pg_temp.perf(:prod2, 'production', 'moved_off'));
select pg_temp.act_as(:prod1);
select public.change_order_status((select v from di where k = 'o'), 'ready_for_collection', '');
select pg_temp.act_as(:admin);
select public.change_order_status((select v from di where k = 'o'), 'completed', '');
select pg_temp.act_as(:owner);
select pg_temp.check(pg_temp.perf(:prod1, 'production', 'completed') = (select v from base where k = 'p1_completed') + 1
  and pg_temp.perf(:prod1, 'production', 'late_other') = (select v from base where k = 'p1_late_other') + 1
  and pg_temp.perf(:prod1, 'production', 'late_customer') = (select v from base where k = 'p1_late_customer'),
  'a self-reported, unconfirmed customer delay does not excuse lateness');
select pg_temp.check(pg_temp.perf(:prod1, 'production', 'issues_confirmed') >= 1,
  'confirmed work issues show in the record of the person named');
select pg_temp.act_as(:admin);
select pg_temp.expect_error($$select public.set_order_deadline((select v from di where k = 'o'), now() + interval '30 days', 'customer_request')$$, '%closed%');
select pg_temp.expect_error($$select public.set_order_assignees((select v from di where k = 'o'), 'production', array['00000000-0000-0000-0000-00000000000d']::uuid[])$$, '%closed%');
-- After the Owner/Admin confirms the customer delay, the job moves to "late (customer)".
select public.decide_order_delay((select v from di where k = 'dl1'), true, 'checked WhatsApp');
select pg_temp.act_as(:owner);
select pg_temp.check(pg_temp.perf(:prod1, 'production', 'late_customer') = (select v from base where k = 'p1_late_customer') + 1
  and pg_temp.perf(:prod1, 'production', 'late_other') = (select v from base where k = 'p1_late_other'),
  'a confirmed customer delay is shown apart');
select pg_temp.check(pg_temp.perf(:prod2, 'production', 'completed') = (select v from base where k = 'p2_completed') + 1
  and pg_temp.perf(:prod2, 'production', 'moved_off') = (select v from base where k = 'p2_moved'), 'staff removed and re-added keep their credit');

-- ---------------------------------------------------------------- E4 revision and cancel reasons
select pg_temp.act_as(:admin);
select public.set_order_assignees((select v from di where k = 'd'), 'design', array[:designer]::uuid[]);
select public.change_order_status((select v from di where k = 'd'), 'design', '');
select public.change_order_status((select v from di where k = 'd'), 'awaiting_approval', '');
select pg_temp.expect_error($$select public.change_order_status((select v from di where k = 'd'), 'design', 'logo too small')$$, '%Choose a reason%');
select public.change_order_status((select v from di where k = 'd'), 'design', 'logo spelled wrong', 'designer_error');
select pg_temp.check((select reason_code = 'designer_error' and responsible_user_id = :designer from public.order_events
  where order_id = (select v from di where k = 'd') and to_status = 'design' and from_status = 'awaiting_approval'),
  'designer error recorded and attributed to the one designer on the job');
select public.change_order_status((select v from di where k = 'd'), 'awaiting_approval', '');
select public.change_order_status((select v from di where k = 'd'), 'design', 'customer wants blue', 'customer_change');
select pg_temp.check((select responsible_user_id is null from public.order_events
  where order_id = (select v from di where k = 'd') and reason_code = 'customer_change'), 'customer change is not attributed to the designer');
select pg_temp.expect_error($$select public.change_order_status((select v from di where k = 'd'), 'cancelled', 'customer gone')$$, '%Choose a reason%');
select public.change_order_status((select v from di where k = 'd'), 'cancelled', 'customer gone', 'customer_no_response');
select pg_temp.check((select reason_list = 'cancel_reason' from public.order_events where order_id = (select v from di where k = 'd') and to_status = 'cancelled'),
  'cancellation reason category stored');
select pg_temp.act_as(:owner);

-- ---------------------------------------------------------------- E8 history is protected
select pg_temp.act_as(:owner);
select pg_temp.expect_error($$delete from public.order_assignment_history$$, '%permission denied%');
select pg_temp.expect_error($$update public.order_delays set status = 'confirmed'$$, '%permission denied%');
select pg_temp.expect_error($$delete from public.work_issues$$, '%permission denied%');
reset role;
select pg_temp.expect_error($$update public.audit_log set action = 'X'$$, '%permanent%');
select pg_temp.expect_error($$delete from public.audit_log$$, '%permanent%');
select pg_temp.expect_error($$truncate public.audit_log$$, '%permanent%');
insert into public.staff_skills (user_id, skill, level) values (:prod2, 'Integrity test skill', 'can_do');
select pg_temp.expect_error($$delete from public.profiles where id = '00000000-0000-0000-0000-00000000000e'$$, '%foreign key%');
select pg_temp.check((select count(*) from public.audit_log where table_name in ('order_deadline_changes', 'order_assignment_history', 'order_delays', 'work_issues', 'order_step_events')) > 0,
  'new history tables are also in the audit log');

\echo DATA INTEGRITY TESTS PASSED
