create policy fill_analysis_orphan_delete on storage.objects for delete to authenticated using (
 bucket_id='fill-analyses' and exists(select 1 from public.hub_fill_sites s
 where s.tenant_id::text=(storage.foldername(name))[1] and s.id::text=(storage.foldername(name))[2] and public.hub_has_permission(s.tenant_id,'kpi.manage'))
 and not exists(select 1 from public.hub_fill_analyses a where a.storage_path=name)
);