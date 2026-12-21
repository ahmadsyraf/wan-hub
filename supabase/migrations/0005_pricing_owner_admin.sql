-- Owner decision (21 Dec 2026): only Owner and Admin can see or enter selling price and payment.
-- Designer joins Production as "never", as a hard rule that permission settings cannot override.
create or replace function public.role_cap(p_role text, p_module text) returns int
language sql immutable as $$
  select case
    when p_role = 'owner' then 5
    when p_module in ('material_cost', 'finance') then 0
    when p_module = 'calculator' then 3
    when p_module = 'discount' then case when p_role = 'admin' then 3 else 0 end
    when p_module = 'pricing' then case when p_role = 'admin' then 4 else 0 end
    else 4 end
$$;

update public.role_permissions set level = 'none' where role = 'designer' and module = 'pricing';
