-- Persist source observations and resolve their postings in the same transaction.
create or replace function public.hub_kpi_complete_workify_import_v1(p_tenant_id uuid,p_batch_id uuid,p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
set statement_timeout = '75s' set jit = off
as $$
declare
  ingested jsonb;
  resolved jsonb;
  already_ingested boolean;
begin
  if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.manage') then
    raise exception 'KPI-administratör krävs' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('workify-file-import:'||p_tenant_id::text,0));
  select provenance ? 'workify_import_result' into already_ingested
  from public.kpi_import_batches
  where tenant_id = p_tenant_id and id = p_batch_id and data_kind = 'revenue'
  for update;
  ingested := public.hub_kpi_ingest_workify_file_v1(p_tenant_id,p_batch_id,p_rows);
  if already_ingested is not true and ingested->>'status' <> 'blocked_changes'
    and coalesce((ingested->>'insertedRows')::integer,0) > 0 then
    resolved := public.hub_kpi_resolve_workify_import_v1(p_tenant_id,p_batch_id);
    ingested := ingested || resolved;
    update public.kpi_import_batches
    set provenance = jsonb_set(provenance,'{workify_import_result}',ingested)
    where tenant_id = p_tenant_id and id = p_batch_id;
  end if;
  return ingested;
end;
$$;
revoke all on function public.hub_kpi_complete_workify_import_v1(uuid,uuid,jsonb) from public,anon;
grant execute on function public.hub_kpi_complete_workify_import_v1(uuid,uuid,jsonb) to authenticated;
notify pgrst, 'reload schema';
