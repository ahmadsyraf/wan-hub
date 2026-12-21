-- Private storage for artwork, approval proofs and job photos.
-- Path format: <order_id>/<random>-<file name>. Files are served only through
-- short-lived signed URLs, and only if the matching order_files row is visible.

insert into storage.buckets (id, name, public)
values ('order-files', 'order-files', false)
on conflict (id) do nothing;

create policy order_files_read on storage.objects for select to authenticated using (
  bucket_id = 'order-files'
  and exists (select 1 from public.order_files f where f.storage_path = storage.objects.name) -- order_files RLS applies
);

create policy order_files_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'order-files'
  and public.can_see_order(((storage.foldername(name))[1])::uuid)
);
