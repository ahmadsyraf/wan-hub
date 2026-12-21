-- Overtime rules decided by the Owner (21 Dec 2026):
--   * Only Production & Installation and Designer staff can have overtime requests (night installations happen at the customer's site,
--     so the hours come from the approved request, not from the office GPS clock-in).
--   * Staff ask for themselves. The Owner (and only the Owner) can also record a request for a staff member who forgot.
--   * The Owner still approves every request. Payroll only receives a suggestion that the Owner can change.
-- The old three-argument request_overtime is replaced by one with an optional staff member.

drop function public.request_overtime(date, int, text);

create function public.request_overtime(p_date date, p_minutes int, p_reason text, p_user uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_target uuid := coalesce(p_user, auth.uid());
  v_role text;
begin
  if public.current_profile() is null then raise exception 'Not signed in'; end if;
  if v_target <> auth.uid() and not public.is_owner() then
    raise exception 'Only the Owner can record overtime for someone else';
  end if;
  select role into v_role from public.profiles where id = v_target and active;
  if v_role is null or v_role not in ('production', 'designer') then
    raise exception 'Overtime is only for Production & Installation and Designer staff';
  end if;
  if p_date > public.kl_today() then raise exception 'Overtime can only be requested for today or an earlier day'; end if;
  -- Staff have 31 days; the Owner can record an older day.
  if p_date < public.kl_today() - 31 and not public.is_owner() then raise exception 'Too long ago. Ask the Owner to record it'; end if;
  insert into public.overtime_requests (user_id, work_date, requested_min, reason)
  values (v_target, p_date, p_minutes, coalesce(trim(p_reason), '')) returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'There is already an overtime request for this day';
end $$;

revoke all on function public.request_overtime(date, int, text, uuid) from public, anon;
grant execute on function public.request_overtime(date, int, text, uuid) to authenticated;

