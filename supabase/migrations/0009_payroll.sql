-- Payslips (added 21 Dec 2026 at the Owner's request).
-- The Owner types every amount, including KWSP, PERKESO, EIS and PCB (taken from the accountant or the official
-- calculators). The HUB does not calculate statutory contributions and never sends money: the Owner transfers each
-- salary one by one in the company's own online banking, then marks the payslip paid.
-- Owner only. Staff read only their own payslips, and only once marked paid.

-- Bank details for the payment file. Staff read their own (staff_details RLS); only the Owner writes.
alter table public.staff_details
  add column ic_no text not null default '',
  add column bank_name text not null default '',
  add column bank_account_no text not null default '';

create table public.payslips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete restrict,
  period date not null check (extract(day from period) = 1),
  basic numeric(12, 2) not null default 0 check (basic >= 0),
  allowances jsonb not null default '[]' check (jsonb_typeof(allowances) = 'array'),
  overtime numeric(12, 2) not null default 0 check (overtime >= 0),
  deductions jsonb not null default '[]' check (jsonb_typeof(deductions) = 'array'),
  epf_employee numeric(12, 2) not null default 0 check (epf_employee >= 0),
  epf_employer numeric(12, 2) not null default 0 check (epf_employer >= 0),
  socso_employee numeric(12, 2) not null default 0 check (socso_employee >= 0),
  socso_employer numeric(12, 2) not null default 0 check (socso_employer >= 0),
  eis_employee numeric(12, 2) not null default 0 check (eis_employee >= 0),
  eis_employer numeric(12, 2) not null default 0 check (eis_employer >= 0),
  pcb numeric(12, 2) not null default 0 check (pcb >= 0),
  gross numeric(12, 2) not null,
  total_deductions numeric(12, 2) not null,
  net numeric(12, 2) not null check (net >= 0),
  status text not null default 'draft' check (status in ('draft', 'paid')),
  paid_at timestamptz,
  note text not null default '',
  created_by uuid references public.profiles,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, period),
  check ((status = 'paid') = (paid_at is not null))
);

-- Checks a list of {label, amount} lines and returns their total.
create function public.pay_lines_total(p_lines jsonb) returns numeric
language plpgsql immutable set search_path = public as $$
declare
  x jsonb;
  total numeric := 0;
begin
  if p_lines is null then return 0; end if;
  if jsonb_typeof(p_lines) <> 'array' then raise exception 'Pay lines must be a list'; end if;
  for x in select * from jsonb_array_elements(p_lines) loop
    if coalesce(trim(x ->> 'label'), '') = '' then raise exception 'Each allowance or deduction needs a name'; end if;
    if (x ->> 'amount') is null or (x ->> 'amount')::numeric < 0 then raise exception 'Amounts cannot be negative'; end if;
    total := total + (x ->> 'amount')::numeric;
  end loop;
  return round(total, 2);
end $$;

-- Create or update a draft payslip for (user, month). A paid payslip cannot be changed (reopen it first).
create function public.save_payslip(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := (p ->> 'user_id')::uuid;
  v_period date := date_trunc('month', (p ->> 'period')::date)::date;
  v_allow jsonb := coalesce(p -> 'allowances', '[]');
  v_ded jsonb := coalesce(p -> 'deductions', '[]');
  n numeric(12, 2)[];
  v_gross numeric;
  v_total_ded numeric;
  v_id uuid;
  v_status text;
begin
  if not public.is_owner() then raise exception 'Only the Owner can manage payroll'; end if;
  if v_user is null or v_period is null then raise exception 'Choose the staff member and month'; end if;
  if not exists (select 1 from public.profiles where id = v_user) then raise exception 'Staff member not found'; end if;
  n := array[
    coalesce((p ->> 'basic')::numeric, 0), coalesce((p ->> 'overtime')::numeric, 0),
    coalesce((p ->> 'epf_employee')::numeric, 0), coalesce((p ->> 'epf_employer')::numeric, 0),
    coalesce((p ->> 'socso_employee')::numeric, 0), coalesce((p ->> 'socso_employer')::numeric, 0),
    coalesce((p ->> 'eis_employee')::numeric, 0), coalesce((p ->> 'eis_employer')::numeric, 0),
    coalesce((p ->> 'pcb')::numeric, 0)];
  if exists (select 1 from unnest(n) a where a < 0) then raise exception 'Amounts cannot be negative'; end if;
  v_gross := n[1] + public.pay_lines_total(v_allow) + n[2];
  v_total_ded := public.pay_lines_total(v_ded) + n[3] + n[5] + n[7] + n[9];
  if v_gross - v_total_ded < 0 then raise exception 'Deductions are more than the gross pay'; end if;

  select id, status into v_id, v_status from public.payslips where user_id = v_user and period = v_period for update;
  if v_status = 'paid' then raise exception 'This payslip is already paid. Reopen it first to change it'; end if;
  if v_id is null then
    insert into public.payslips (user_id, period, basic, allowances, overtime, deductions, epf_employee, epf_employer,
      socso_employee, socso_employer, eis_employee, eis_employer, pcb, gross, total_deductions, net, note, created_by)
    values (v_user, v_period, n[1], v_allow, n[2], v_ded, n[3], n[4], n[5], n[6], n[7], n[8], n[9],
      v_gross, v_total_ded, v_gross - v_total_ded, coalesce(trim(p ->> 'note'), ''), auth.uid())
    returning id into v_id;
  else
    update public.payslips set basic = n[1], allowances = v_allow, overtime = n[2], deductions = v_ded,
      epf_employee = n[3], epf_employer = n[4], socso_employee = n[5], socso_employer = n[6],
      eis_employee = n[7], eis_employer = n[8], pcb = n[9], gross = v_gross, total_deductions = v_total_ded,
      net = v_gross - v_total_ded, note = coalesce(trim(p ->> 'note'), ''), updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end $$;

create function public.delete_payslip(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the Owner can manage payroll'; end if;
  delete from public.payslips where id = p_id and status = 'draft';
  if not found then raise exception 'Only a draft payslip can be deleted'; end if;
end $$;

-- After paying in online banking, the Owner marks the payslips paid. Staff can then see them.
create function public.mark_payslips_paid(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_n int;
begin
  if not public.is_owner() then raise exception 'Only the Owner can manage payroll'; end if;
  update public.payslips set status = 'paid', paid_at = now(), updated_at = now()
  where id = any(p_ids) and status = 'draft';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Undo "paid" to fix a mistake. Staff stop seeing the payslip until it is marked paid again.
create function public.reopen_payslip(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the Owner can manage payroll'; end if;
  update public.payslips set status = 'draft', paid_at = null, updated_at = now() where id = p_id and status = 'paid';
  if not found then raise exception 'Payslip not found or not paid'; end if;
end $$;

create trigger audit_payslips after insert or update or delete on public.payslips for each row execute function public.audit_row();

alter table public.payslips enable row level security;
create policy payslips_read on public.payslips for select to authenticated
  using (public.is_owner() or (user_id = auth.uid() and status = 'paid'));

revoke all on public.payslips from public, anon, authenticated;
grant select on public.payslips to authenticated; -- writes via functions

revoke all on function public.pay_lines_total(jsonb), public.save_payslip(jsonb), public.delete_payslip(uuid),
  public.mark_payslips_paid(uuid[]), public.reopen_payslip(uuid) from public, anon;
grant execute on function public.save_payslip(jsonb), public.delete_payslip(uuid), public.mark_payslips_paid(uuid[]),
  public.reopen_payslip(uuid) to authenticated;
grant execute on function public.pay_lines_total(jsonb) to authenticated;
