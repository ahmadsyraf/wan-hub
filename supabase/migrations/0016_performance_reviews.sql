-- Staff Management Stage C3: performance reviews (monthly or quarterly).
-- Only the Owner writes. Every save is a new row (history kept); the newest row for a person and period counts.
-- Staff see only their own newest review of a period, and only if the Owner chose to share it.

create table public.performance_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  period_type text not null check (period_type in ('monthly', 'quarterly')),
  period text not null check (
    (period_type = 'monthly' and period ~ '^\d{4}-(0[1-9]|1[0-2])$') or
    (period_type = 'quarterly' and period ~ '^\d{4}-Q[1-4]$')
  ),
  strengths text not null default '',
  improvements text not null default '',
  goals text not null default '',
  comment text not null default '',
  kpi_total numeric check (kpi_total is null or (kpi_total >= 0 and kpi_total <= 100)), -- the KPI result the Owner saw when writing (a snapshot)
  employee_can_view boolean not null default false,
  reviewed_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (length(strengths) <= 2000 and length(improvements) <= 2000 and length(goals) <= 2000 and length(comment) <= 2000)
);
create index performance_reviews_user_idx on public.performance_reviews (user_id, period_type, period, created_at desc);

create function public.save_review(p_user uuid, p_type text, p_period text, p_strengths text, p_improvements text, p_goals text, p_comment text, p_kpi_total numeric, p_share boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can write reviews'; end if;
  if not exists (select 1 from public.profiles where id = p_user and active and role <> 'owner') then raise exception 'Staff member not found'; end if;
  if coalesce(trim(p_strengths), '') = '' and coalesce(trim(p_improvements), '') = '' and coalesce(trim(p_goals), '') = '' and coalesce(trim(p_comment), '') = '' then
    raise exception 'Please write something in the review';
  end if;
  insert into public.performance_reviews (user_id, period_type, period, strengths, improvements, goals, comment, kpi_total, employee_can_view)
  values (p_user, p_type, p_period, coalesce(trim(p_strengths), ''), coalesce(trim(p_improvements), ''), coalesce(trim(p_goals), ''), coalesce(trim(p_comment), ''), p_kpi_total, coalesce(p_share, false))
  returning id into v_id;
  return v_id;
end $$;

create trigger audit_performance_reviews after insert or update or delete on public.performance_reviews for each row execute function public.audit_row();

alter table public.performance_reviews enable row level security;
create policy performance_reviews_read on public.performance_reviews for select to authenticated using (
  public.is_owner()
  or (user_id = auth.uid() and employee_can_view and not exists (
    select 1 from public.performance_reviews n
    where n.user_id = performance_reviews.user_id and n.period_type = performance_reviews.period_type and n.period = performance_reviews.period and n.created_at > performance_reviews.created_at))
);
revoke all on public.performance_reviews from public, anon, authenticated;
grant select on public.performance_reviews to authenticated; -- writes only through save_review
revoke all on function public.save_review(uuid, text, text, text, text, text, text, numeric, boolean) from public, anon;
grant execute on function public.save_review(uuid, text, text, text, text, text, text, numeric, boolean) to authenticated;
