create or replace function public.hub_kpi_verify_existing_workify_batch_v1(p_tenant_id uuid,p_batch_id uuid,p_rows jsonb,p_source_date date)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='120s' as $fn$
declare b record;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.manage') then raise exception 'KPI-administratör krävs' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('workify-file-import:'||p_tenant_id::text,0));
 select * into b from public.kpi_import_batches where tenant_id=p_tenant_id and id=p_batch_id and data_kind='revenue' for update;
 if not found or not (coalesce(b.provenance,'{}') ? 'workify_import_result') then raise exception 'Tidigare Workify-import saknas';end if;
 if b.provenance ? 'verified_workify_result' then return (b.provenance->'verified_workify_result')||jsonb_build_object('insertedRows',0,'retiredRows',0,'verifiedOrders',0,'replay',true);end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>50000 or jsonb_array_length(p_rows)<>coalesce((b.provenance#>>'{workify_import_result,receivedRows}')::int,-1) then raise exception 'Filen matchar inte tidigare mottaget antal rader';end if;
 if exists(select 1 from jsonb_populate_recordset(null::public.kpi_import_rows,p_rows)r
  where r.amount<>0 and not exists(select 1 from private.hub_workify_row_observations o where o.tenant_id=p_tenant_id and o.batch_id=p_batch_id and o.row_number=r.row_number and o.amount=r.amount and o.source_data=r.source_data))
 or (select count(*) from jsonb_populate_recordset(null::public.kpi_import_rows,p_rows)r where r.amount<>0)<>(select count(*) from private.hub_workify_row_observations o where o.tenant_id=p_tenant_id and o.batch_id=p_batch_id)
 then raise exception 'Originalets artikelrader överensstämmer inte med tidigare observationer';end if;
 return private.hub_workify_apply_verified_snapshot_v1(p_tenant_id,p_batch_id,p_rows,p_source_date,'KPI-administratören har bekräftat källdatum och komplett originaluttag; samtliga tidigare observationer överensstämmer.',true);
end $fn$;
revoke all on function public.hub_kpi_verify_existing_workify_batch_v1(uuid,uuid,jsonb,date) from public,anon;
grant execute on function public.hub_kpi_verify_existing_workify_batch_v1(uuid,uuid,jsonb,date) to authenticated;

