create index if not exists hub_workify_observation_verified_lookup_v1 on private.hub_workify_row_observations(canonical_row_id,batch_id) where canonical_row_id is not null;
create or replace function private.hub_workify_effective_source_v1(p_row uuid,p_original jsonb)
returns jsonb language plpgsql stable set search_path='' as $fn$
declare effective jsonb;
begin
 -- Most verified lines have direct canonical observation links. Do not rank
 -- old observations at all when an authoritative snapshot is available.
 select o.source_data into effective
 from private.hub_workify_row_observations o
 join private.hub_workify_order_versions_v1 v on v.tenant_id=o.tenant_id and v.batch_id=o.batch_id and v.order_number=trim(p_original->>'Ordernummer') and v.active
 where o.canonical_row_id=p_row order by o.row_number limit 1;
 if found then return effective;end if;
 with evidence as(
  select p_original data,0 priority, '-infinity'::timestamptz observed_at
  union all select derived_source,1,recorded_at from private.hub_workify_reconciliation_audit where row_id=p_row and action='status_update' and derived_source is not null
  union all select source_data,2,observed_at from private.hub_workify_row_observations where canonical_row_id=p_row and (decision<>'blocked' OR EXISTS (
 SELECT 1 FROM public.kpi_import_rows r WHERE r.id=p_row AND r.tenant_id=hub_workify_row_observations.tenant_id
 AND r.amount=hub_workify_row_observations.amount
 AND hub_workify_row_observations.content_key=private.hub_workify_content_key_v2(r.occurred_on,r.amount,r.quantity,r.source_data)
 ))
 ), best as(select data from evidence order by private.hub_workify_status_rank_v1(data->>'Orderstatus') desc,
  (nullif(data->>'ExterntDokumentnummer','') is not null) desc,observed_at desc,priority desc limit 1)
 select coalesce(p_original,'{}')||jsonb_build_object('Orderstatus',data->'Orderstatus',
  'Fakturerad',coalesce(nullif(data->>'Fakturerad',''),p_original->>'Fakturerad'),
  'ExterntDokumentnummer',coalesce(nullif(data->>'ExterntDokumentnummer',''),p_original->>'ExterntDokumentnummer')) into effective from best;
 return effective;
end $fn$;
