alter table public.hub_fill_analyses
  alter column site_id drop not null,
  drop constraint hub_fill_analyses_check,
  add constraint hub_fill_analyses_storage_path_check check (
    storage_path = tenant_id::text || '/' || coalesce(site_id::text, 'general') || '/' || id::text || '.pdf'
  );

create index hub_fill_analyses_general_listing_idx
  on public.hub_fill_analyses (tenant_id, created_at desc, id)
  where site_id is null;

-- The general library uses the existing private PDF bucket and the same tenant permission.
create policy general_lab_file_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'fill-analyses' and storage.extension(name) = 'pdf'
  and cardinality(storage.foldername(name)) = 2
  and (storage.foldername(name))[2] = 'general'
  and case when (storage.foldername(name))[1] ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    then public.hub_has_permission(((storage.foldername(name))[1])::uuid, 'kpi.manage')
    else false end
);

create policy general_lab_file_read on storage.objects for select to authenticated
using (
  bucket_id = 'fill-analyses' and cardinality(storage.foldername(name)) = 2
  and (storage.foldername(name))[2] = 'general'
  and case when (storage.foldername(name))[1] ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    then public.hub_has_permission(((storage.foldername(name))[1])::uuid, 'kpi.manage')
    else false end
);

create policy general_lab_file_orphan_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'fill-analyses' and cardinality(storage.foldername(name)) = 2
  and (storage.foldername(name))[2] = 'general'
  and case when (storage.foldername(name))[1] ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    then public.hub_has_permission(((storage.foldername(name))[1])::uuid, 'kpi.manage')
    else false end
  and not exists (select 1 from public.hub_fill_analyses a where a.storage_path = objects.name)
);
