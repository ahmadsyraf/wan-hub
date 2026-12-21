-- Profile photos (Owner request, 21 Dec 2026). Each person can set or remove their own photo; the Owner can
-- for anyone. The photo is resized on the phone to a small square JPEG (about 20 KB) and stored as a data URL,
-- so no storage bucket is needed. Kept out of `profiles` so the audit log does not copy the image data.

create table public.profile_photos (
  user_id uuid primary key references public.profiles on delete cascade,
  data text not null check (data like 'data:image/jpeg;base64,%' and length(data) <= 300000),
  updated_at timestamptz not null default now()
);

alter table public.profile_photos enable row level security;
-- Same visibility as profiles: your own, or everyone's for the Owner.
create policy profile_photos_read on public.profile_photos for select to authenticated
  using (user_id = auth.uid() or public.is_owner());

create function public.set_profile_photo(p_user uuid, p_data text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.current_profile() is null then raise exception 'Not signed in'; end if;
  if p_user <> auth.uid() and not public.is_owner() then raise exception 'You can only change your own photo'; end if;
  if p_data is null then
    delete from public.profile_photos where user_id = p_user;
  else
    if p_data not like 'data:image/jpeg;base64,%' or length(p_data) > 300000 then raise exception 'Photo is not valid or too large'; end if;
    insert into public.profile_photos (user_id, data) values (p_user, p_data)
    on conflict (user_id) do update set data = excluded.data, updated_at = now();
  end if;
  insert into public.audit_log (actor_id, action, table_name, record_id) values (auth.uid(), case when p_data is null then 'DELETE' else 'UPDATE' end, 'profile_photos', p_user::text);
end $$;

revoke all on public.profile_photos from public, anon, authenticated;
grant select on public.profile_photos to authenticated; -- writes via set_profile_photo()
revoke all on function public.set_profile_photo(uuid, text) from public, anon;
grant execute on function public.set_profile_photo(uuid, text) to authenticated;
