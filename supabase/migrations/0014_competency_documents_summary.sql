-- Staff Management Stage C1 (21 Dec 2026).
--   1. Monthly attendance summary worked out on the server (one source of truth for reviews and reports).
--   2. Skill Matrix 0-5: skills the Owner can add, rename and retire; every assessment is kept as history.
--   3. Employee documents in a private bucket (Owner uploads; the employee sees only what the Owner allows).
-- Owner decisions: manual assessments are made by the Owner only; staff can see their own skill matrix.
-- Nothing here is a company policy: the skill lists below are editable starting points, not rules.

-- ---------------------------------------------------------------------------
-- 1. Attendance summary (same day rules as src/lib/attendance.ts dayRow() and summarise())
--    Hours: Sun-Thu 09:00-18:00, Sat 09:00-13:00, Friday closed, break 13:00-14:00, public holidays closed.
--    Owner: every tracked person (active, not Owner). Everyone else: themselves only.
--    Today is counted only after closing time; days after today are not counted.
-- ---------------------------------------------------------------------------
create function public.get_attendance_summary(p_from date, p_to date) returns table (
  user_id uuid, working_days int, present int, late int, absent int, on_leave int, worked_min int, extra_min int, unverified int)
language plpgsql stable security definer set search_path = public as $$
declare
  v_grace int;
  v_closed date[];
  v_today date := public.kl_today();
  v_now_min int := (extract(hour from (now() at time zone 'Asia/Kuala_Lumpur')) * 60 + extract(minute from (now() at time zone 'Asia/Kuala_Lumpur')))::int;
begin
  if public.current_profile() is null then raise exception 'Not signed in'; end if;
  if p_to < p_from or p_to - p_from > 400 then raise exception 'Invalid date range'; end if;
  select s.late_grace_min into v_grace from public.attendance_settings s where s.id = 1;
  select c.closed_dates into v_closed from public.schedule_settings c where c.id = 1;
  return query
  with people as (
    select p.id as pid, (p.created_at at time zone 'Asia/Kuala_Lumpur')::date as first_day
    from public.profiles p
    where p.active and p.role <> 'owner' and (public.is_owner() or p.id = auth.uid())
  ),
  days as (
    select pe.pid, d::date as day
    from people pe, generate_series(greatest(p_from, pe.first_day)::timestamp, least(p_to, v_today)::timestamp, interval '1 day') d
  ),
  sched as (
    select dy.pid, dy.day,
      case when dy.day = any(v_closed) then null when extract(dow from dy.day) in (0, 1, 2, 3, 4, 6) then 540 end as s_min,
      case when dy.day = any(v_closed) then null when extract(dow from dy.day) in (0, 1, 2, 3, 4) then 1080 when extract(dow from dy.day) = 6 then 780 end as e_min
    from days dy
  ),
  base as (
    select sc.pid, sc.day, sc.s_min, sc.e_min,
      (select extract(hour from (x.at at time zone 'Asia/Kuala_Lumpur')) * 60 + extract(minute from (x.at at time zone 'Asia/Kuala_Lumpur'))
         from public.attendance_punches x where x.user_id = sc.pid and x.work_date = sc.day and x.kind = 'in' and x.voided_at is null limit 1)::int as in_min,
      (select extract(hour from (x.at at time zone 'Asia/Kuala_Lumpur')) * 60 + extract(minute from (x.at at time zone 'Asia/Kuala_Lumpur'))
         from public.attendance_punches x where x.user_id = sc.pid and x.work_date = sc.day and x.kind = 'out' and x.voided_at is null limit 1)::int as out_min,
      (select x.method from public.attendance_punches x where x.user_id = sc.pid and x.work_date = sc.day and x.kind = 'in' and x.voided_at is null limit 1) as in_method,
      (select x.method from public.attendance_punches x where x.user_id = sc.pid and x.work_date = sc.day and x.kind = 'out' and x.voided_at is null limit 1) as out_method,
      exists (select 1 from public.leave_requests l where l.user_id = sc.pid and l.status = 'approved' and l.start_date <= sc.day and l.end_date >= sc.day) as on_lv
    from sched sc
  ),
  calc as (
    select b.*,
      case when b.in_min is not null and b.out_min is not null and b.out_min > b.in_min
        then (b.out_min - b.in_min) - greatest(0, least(b.out_min, 840) - greatest(b.in_min, 780)) end as worked,
      case when b.s_min is not null then (b.e_min - b.s_min) - greatest(0, least(b.e_min, 840) - greatest(b.s_min, 780)) else 0 end as sched_min,
      case
        when b.in_min is not null then case when b.s_min is null then 'worked_off_day' when b.in_min - b.s_min > v_grace then 'late' else 'present' end
        when b.on_lv then 'on_leave'
        when b.s_min is null then 'off'
        when b.day = v_today and v_now_min < b.e_min then 'not_in_yet'
        else 'absent'
      end as status
    from base b
  )
  select c.pid,
    count(*) filter (where c.s_min is not null)::int,
    count(*) filter (where c.status in ('present', 'late', 'worked_off_day'))::int,
    count(*) filter (where c.status = 'late')::int,
    count(*) filter (where c.status = 'absent')::int,
    count(*) filter (where c.status = 'on_leave')::int,
    coalesce(sum(c.worked), 0)::int,
    coalesce(sum(greatest(0, c.worked - c.sched_min)), 0)::int,
    count(*) filter (where c.in_min is not null and (c.in_method not in ('gps', 'gps_qr', 'qr') or (c.out_min is not null and c.out_method not in ('gps', 'gps_qr', 'qr'))))::int
  from calc c
  group by c.pid;
end $$;

revoke all on function public.get_attendance_summary(date, date) from public, anon;
grant execute on function public.get_attendance_summary(date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Skill Matrix 0-5
--    0 Not trained, 1 Basic knowledge, 2 Requires supervision, 3 Independent, 4 Advanced, 5 Expert / can train others.
-- ---------------------------------------------------------------------------
create table public.skill_definitions (
  id uuid primary key default gen_random_uuid(),
  department text not null check (department in ('admin', 'designer', 'production', 'all')),
  name text not null check (length(trim(name)) between 1 and 100),
  sort int not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index skill_definitions_name_idx on public.skill_definitions (department, lower(name));

-- Every assessment is a new row; nothing is edited or deleted, so the history stays complete.
create table public.skill_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete restrict,
  skill_id uuid not null references public.skill_definitions on delete restrict,
  level smallint not null check (level between 0 and 5),
  target_level smallint check (target_level between 0 and 5),
  assessed_on date not null default public.kl_today(),
  assessed_by uuid references public.profiles default auth.uid(),
  evidence text not null default '',
  training_needed text not null default '',
  source text not null default 'assessment' check (source in ('assessment', 'migrated')),
  created_at timestamptz not null default now()
);
create index skill_assessments_user_idx on public.skill_assessments (user_id, skill_id, assessed_on desc, created_at desc);

-- Starting skills (editable by the Owner; not company policy).
insert into public.skill_definitions (department, name, sort) values
  ('admin', 'Customer communication', 10), ('admin', 'Order management', 20), ('admin', 'Quotation preparation', 30),
  ('admin', 'Product knowledge', 40), ('admin', 'Material knowledge', 50), ('admin', 'Documentation', 60),
  ('admin', 'Scheduling', 70), ('admin', 'Complaint handling', 80), ('admin', 'Problem-solving', 90),
  ('designer', 'Adobe Illustrator', 10), ('designer', 'Adobe Photoshop', 20), ('designer', 'Graphic design', 30),
  ('designer', 'Large-format artwork preparation', 40), ('designer', 'Colour management', 50), ('designer', 'Typography', 60),
  ('designer', 'Print-ready file preparation', 70), ('designer', 'Signboard design', 80), ('designer', 'Technical drawing', 90),
  ('designer', 'Mockup preparation', 100), ('designer', 'Material and finishing knowledge', 110),
  ('production', 'Large-format printer operation', 10), ('production', 'UV printing', 20), ('production', 'Sticker cutting', 30),
  ('production', 'Plotting sticker application', 40), ('production', 'Lamination', 50), ('production', 'Board cutting', 60),
  ('production', 'Material handling', 70), ('production', 'Signboard fabrication', 80), ('production', 'Steel frame fabrication', 90),
  ('production', 'Welding', 100), ('production', 'LED installation', 110), ('production', 'Electrical troubleshooting', 120),
  ('production', 'Wall-mounted signboard installation', 130), ('production', 'Pole-mounted signboard installation', 140),
  ('production', 'Quality control', 150), ('production', 'Machine maintenance', 160), ('production', 'Workplace safety', 170);

-- Skills recorded before this migration (3 levels) keep their history: Learning = 1, Can do = 3, Can teach = 5.
-- A skill that matches a starting skill by name uses it; any other becomes a skill for "all" departments.
insert into public.skill_definitions (department, name, sort)
select 'all', min(s.skill), 900 from public.staff_skills s
where not exists (select 1 from public.skill_definitions d where lower(d.name) = lower(s.skill))
group by lower(s.skill);

insert into public.skill_assessments (user_id, skill_id, level, assessed_on, evidence, source, assessed_by)
select s.user_id,
  (select d.id from public.skill_definitions d where lower(d.name) = lower(s.skill) order by (d.department = 'all'), d.sort limit 1),
  case s.level when 'learning' then 1 when 'can_do' then 3 else 5 end,
  (s.updated_at at time zone 'Asia/Kuala_Lumpur')::date, s.note, 'migrated', null
from public.staff_skills s;

-- The old table stays as history, read only, so two skill lists never drift apart.
revoke insert, update, delete on public.staff_skills from authenticated;

create function public.save_skill_definition(p_id uuid, p_department text, p_name text, p_sort int default 100, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can change the skill list'; end if;
  if p_id is null then
    insert into public.skill_definitions (department, name, sort, active) values (p_department, trim(p_name), coalesce(p_sort, 100), coalesce(p_active, true)) returning id into v_id;
  else
    update public.skill_definitions set department = p_department, name = trim(p_name), sort = coalesce(p_sort, sort), active = coalesce(p_active, active) where id = p_id returning id into v_id;
    if not found then raise exception 'Skill not found'; end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'This skill already exists in that department';
end $$;

create function public.assess_skill(p_user uuid, p_skill uuid, p_level int, p_target int default null, p_evidence text default '', p_training text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can assess skills'; end if;
  if not exists (select 1 from public.profiles where id = p_user and active) then raise exception 'Staff member not found'; end if;
  if not exists (select 1 from public.skill_definitions where id = p_skill and active) then raise exception 'Skill not found or retired'; end if;
  insert into public.skill_assessments (user_id, skill_id, level, target_level, evidence, training_needed)
  values (p_user, p_skill, p_level, p_target, coalesce(trim(p_evidence), ''), coalesce(trim(p_training), '')) returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Employee documents (private bucket; files are never deleted, only withdrawn with a reason)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('staff-documents', 'staff-documents', false) on conflict (id) do nothing;

create table public.staff_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete restrict,
  category text not null check (category in ('contract', 'identity', 'certificate', 'training', 'medical', 'warning', 'other')),
  title text not null check (length(trim(title)) between 1 and 200),
  file_name text not null,
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes int not null check (size_bytes between 1 and 10485760),
  storage_path text not null unique,
  employee_can_view boolean not null default false,
  uploaded_by uuid references public.profiles default auth.uid(),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references public.profiles,
  void_reason text,
  check ((voided_at is null) = (void_reason is null))
);
create index staff_documents_user_idx on public.staff_documents (user_id, created_at desc);

create function public.add_staff_document(p_user uuid, p_category text, p_title text, p_file_name text, p_mime text, p_size int, p_path text, p_employee_can_view boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_owner() then raise exception 'Only the Owner can add employee documents'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'Staff member not found'; end if;
  if split_part(p_path, '/', 1) <> p_user::text then raise exception 'The file must be stored in this person''s folder'; end if;
  insert into public.staff_documents (user_id, category, title, file_name, mime_type, size_bytes, storage_path, employee_can_view)
  values (p_user, p_category, trim(p_title), p_file_name, p_mime, p_size, p_path, coalesce(p_employee_can_view, false)) returning id into v_id;
  return v_id;
end $$;

create function public.set_staff_document_visibility(p_id uuid, p_employee_can_view boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the Owner can change who sees a document'; end if;
  update public.staff_documents set employee_can_view = p_employee_can_view where id = p_id;
  if not found then raise exception 'Document not found'; end if;
end $$;

create function public.void_staff_document(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the Owner can withdraw a document'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Please give a reason'; end if;
  update public.staff_documents set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason), employee_can_view = false
  where id = p_id and voided_at is null;
  if not found then raise exception 'Document not found or already withdrawn'; end if;
end $$;

create policy staff_documents_upload on storage.objects for insert to authenticated with check (bucket_id = 'staff-documents' and public.is_owner());
create policy staff_documents_read on storage.objects for select to authenticated using (
  bucket_id = 'staff-documents'
  and exists (select 1 from public.staff_documents d where d.storage_path = storage.objects.name) -- staff_documents RLS applies
);

-- ---------------------------------------------------------------------------
-- Audit, RLS, grants
-- ---------------------------------------------------------------------------
create trigger audit_skill_definitions after insert or update or delete on public.skill_definitions for each row execute function public.audit_row();
create trigger audit_skill_assessments after insert or update or delete on public.skill_assessments for each row execute function public.audit_row();
create trigger audit_staff_documents after insert or update or delete on public.staff_documents for each row execute function public.audit_row();

alter table public.skill_definitions enable row level security;
alter table public.skill_assessments enable row level security;
alter table public.staff_documents enable row level security;
create policy skill_definitions_read on public.skill_definitions for select to authenticated using (public.current_profile() is not null);
create policy skill_assessments_read on public.skill_assessments for select to authenticated using (user_id = auth.uid() or public.is_owner());
create policy staff_documents_read on public.staff_documents for select to authenticated using (
  public.is_owner() or (user_id = auth.uid() and employee_can_view and voided_at is null));

revoke all on public.skill_definitions, public.skill_assessments, public.staff_documents from public, anon, authenticated;
grant select on public.skill_definitions, public.skill_assessments, public.staff_documents to authenticated; -- writes only through the functions

revoke all on function public.save_skill_definition(uuid, text, text, int, boolean), public.assess_skill(uuid, uuid, int, int, text, text),
  public.add_staff_document(uuid, text, text, text, text, int, text, boolean), public.set_staff_document_visibility(uuid, boolean),
  public.void_staff_document(uuid, text) from public, anon;
grant execute on function public.save_skill_definition(uuid, text, text, int, boolean), public.assess_skill(uuid, uuid, int, int, text, text),
  public.add_staff_document(uuid, text, text, text, text, int, text, boolean), public.set_staff_document_visibility(uuid, boolean),
  public.void_staff_document(uuid, text) to authenticated;
