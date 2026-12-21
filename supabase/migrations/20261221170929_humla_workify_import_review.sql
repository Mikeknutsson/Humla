-- Explain held Workify rows using existing observations and earlier source rows.
create or replace function public.hub_workify_import_review_v1(
 p_tenant uuid,p_batch uuid,p_group text default 'differences',p_page integer default 0
) returns jsonb language plpgsql stable security definer set search_path=''
set statement_timeout='25s' set jit=off as $$
declare b public.kpi_import_batches; result jsonb;
begin
 if auth.uid() is null or public.hub_has_permission(p_tenant,'kpi.read') is not true then
  raise exception 'KPI access required' using errcode='42501';
 end if;
 if p_group is null or p_group not in ('differences','exact','same_values','order_review','all')
  or p_page is null or p_page not between 0 and 1000 then
  raise exception 'Invalid Workify review filter' using errcode='22023';
 end if;
 select * into b from public.kpi_import_batches where id=p_batch and tenant_id=p_tenant and data_kind='revenue';
 if not found or not (coalesce(b.provenance,'{}') ? 'workify_import_result') then return null; end if;
 with held as materialized (
  select o.row_number,o.amount,o.source_data,o.content_key,o.canonical_row_id,
   nullif(btrim(o.source_data->>'Ordernummer'),'') order_no
  from private.hub_workify_row_observations o where o.tenant_id=p_tenant and o.batch_id=p_batch and o.decision='blocked'
 ), linked as materialized (
  select h.*,
   c.id is not null and private.hub_workify_content_key_v2(c.occurred_on,c.amount,c.quantity,c.source_data)=h.content_key as exact_match,
   c.is_valid canonical_valid,
   (select max(v.source_date) from private.hub_workify_order_versions_v1 v
    where v.tenant_id=p_tenant and v.order_number=h.order_no and v.verified_at<=b.created_at and v.batch_id<>p_batch) as verified_date
  from held h left join public.kpi_import_rows c
   on c.id=h.canonical_row_id and c.tenant_id=p_tenant and c.batch_id<>p_batch and c.created_at<=b.created_at
 ), compared as materialized (
  select l.*,coalesce(p.same_values,false) same_values,coalesce(p.previous_amounts,'[]') previous_amounts
  from linked l left join lateral (
   select bool_or(
    (r.source_data->>'Kvantitet') is not distinct from (l.source_data->>'Kvantitet')
    and (r.source_data->>'Artikeldatum') is not distinct from (l.source_data->>'Artikeldatum')
    and (r.source_data->>'RegNr') is not distinct from (l.source_data->>'RegNr')
    and (r.source_data->>'Littranummer') is not distinct from (l.source_data->>'Littranummer')
   ) filter (where r.amount=l.amount) as same_values,
   jsonb_agg(distinct r.amount order by r.amount) filter(where r.amount is not null) as previous_amounts
   from public.kpi_import_rows r
   where not l.exact_match and r.tenant_id=p_tenant and r.data_kind='revenue'
    and r.batch_id<>p_batch and r.created_at<=b.created_at
    and btrim(r.source_data->>'Ordernummer')=l.order_no
    and (r.source_data->>'Artikelnummer') is not distinct from (l.source_data->>'Artikelnummer')
  ) p on not l.exact_match
 ), classified as materialized (
  select *,case when exact_match then 'exact' when verified_date is null then 'order_review'
   when same_values then 'same_values' else 'differences' end as category
  from compared
 ), totals as (
  select category,count(*) rows,count(*) filter(where category='exact' and not canonical_valid) earlier_invalid
  from classified group by category
 ), page as (
  select category,row_number,order_no,amount,verified_date,previous_amounts,
   source_data->>'Artikeldatum' as source_date,source_data->>'Artikelnummer' as article,
   source_data->>'Orderstatus' as source_status,source_data->>'RegNr' as registration,
   source_data->>'Littranummer' as project,source_data->>'Kvantitet' as quantity
  from classified where p_group='all' or category=p_group order by order_no,row_number limit 50 offset p_page*50
 )
 select jsonb_build_object('file_name',b.file_name,'imported_at',b.created_at,'status',b.status,
  'verified_export',b.provenance->>'verified_workify_source_date',
  'received',(b.provenance#>>'{workify_import_result,receivedRows}')::integer,
  'inserted',(b.provenance#>>'{workify_import_result,insertedRows}')::integer,
  'ignored',(b.provenance#>>'{workify_import_result,ignoredZeroRows}')::integer,
  'duplicates',(b.provenance#>>'{workify_import_result,duplicateRowsSkipped}')::integer,
  'totals',coalesce((select jsonb_agg(to_jsonb(t)) from totals t),'[]'),
  'selected_rows',(select count(*) from classified where p_group='all' or category=p_group),
  'rows',coalesce((select jsonb_agg(to_jsonb(p) order by p.order_no,p.row_number) from page p),'[]')
 ) into result;
 return result;
end $$;
revoke all on function public.hub_workify_import_review_v1(uuid,uuid,text,integer) from public,anon;
grant execute on function public.hub_workify_import_review_v1(uuid,uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
