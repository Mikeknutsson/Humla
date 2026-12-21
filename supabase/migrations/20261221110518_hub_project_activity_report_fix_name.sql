
create or replace function private.hub_project_activity_report_v1(p_tenant uuid,p_number text,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='20s' as $$
declare project_id uuid; v_project_name text; customer text; address text; manager text; center text; result jsonb;
begin
 if auth.uid() is null or public.hub_has_permission(p_tenant,'kpi.manage') is not true then raise exception 'Åtkomst saknas' using errcode='42501';end if;
 if p_number is null or p_number !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,34}$' or (p_from is not null and p_to is not null and p_from>p_to) then raise exception 'Ogiltigt projekt eller period' using errcode='22023';end if;
 select o.id,o.data->>'display_name',o.data->>'customer_name',o.data->>'worksite_address'
 into project_id,v_project_name,customer,address
 from public.hub_identity_keys k join public.hub_objects o on o.tenant_id=k.tenant_id and o.id=public.hub_resolve_canonical_object_v1(k.tenant_id,k.object_id) and o.object_type='Project'
 where k.tenant_id=p_tenant and k.object_type='Project' and k.confidence=1 and k.identity_type='next_project_number' and k.identity_value=p_number;
 if project_id is null then return null;end if;
 select coalesce(nullif(v_project_name,''),r.project_name),r.project_manager,r.cost_center into v_project_name,manager,center
 from public.kpi_next_project_register r where r.tenant_id=p_tenant and r.project_number=p_number;
 with verified as materialized (
 select o.source_data s,o.amount,o.row_number,o.batch_id, true verified
 from private.hub_workify_order_versions_v1 v join private.hub_workify_row_observations o on o.tenant_id=v.tenant_id and o.batch_id=v.batch_id and trim(o.source_data->>'Ordernummer')=v.order_number
 where v.tenant_id=p_tenant and v.active and p_number in (split_part(trim(o.source_data->>'Projekt'),' ',1),split_part(trim(o.source_data->>'Littranummer'),' ',1))
 ), unverified as materialized (
 select private.hub_workify_effective_source_v1(r.id,r.source_data) s,r.amount,r.row_number,r.batch_id,false verified
 from public.kpi_import_rows r join public.kpi_import_batches b on b.tenant_id=r.tenant_id and b.id=r.batch_id
 where r.tenant_id=p_tenant and r.data_kind='revenue' and r.source_system='workify_file' and r.is_valid and b.status in ('completed','needs_review')
 and p_number in (split_part(trim(r.source_data->>'Projekt'),' ',1),split_part(trim(r.source_data->>'Littranummer'),' ',1))
 and not exists(select 1 from private.hub_workify_order_versions_v1 v where v.tenant_id=r.tenant_id and v.order_number=trim(r.source_data->>'Ordernummer') and v.active)
 ), w as materialized (
 select private.hub_kpi_workify_date_v1(s->>'Artikeldatum') date,trim(s->>'Ordernummer') reference,s->>'Rubrik' title,s->>'Artikelnummer' code,s->>'Artikelnamn' article,
 case when replace(trim(s->>'Kvantitet'),',','.') ~ '^-?[0-9]{1,12}(\.[0-9]{1,8})?$' then replace(trim(s->>'Kvantitet'),',','.')::numeric end quantity,
 lower(trim(s->>'Enhet')) unit,amount,coalesce(nullif(s->>'RegNr',''),s->>'Fordon') resource,s->>'Orderstatus' status,verified,
 lower(trim(s->>'Orderstatus')) in ('invoiced','readyforinvoicing','reported','done') performed,batch_id,row_number
 from (select * from verified union all select * from unverified) x
 ), wf as materialized (select * from w where (p_from is null or date>=p_from) and (p_to is null or date<=p_to)),
 nb as materialized (
 select b.id,b.file_name,b.period_start,b.period_end,b.completed_at
 from public.kpi_import_batches b
 where b.tenant_id=p_tenant and b.data_kind='next_articles' and b.status='completed'
 and exists(select 1 from private.hub_next_resource_journal j where j.tenant_id=p_tenant and j.batch_id=b.id and j.project=p_number)
 and b.row_count=(select count(*) from private.hub_next_resource_journal j where j.tenant_id=p_tenant and j.batch_id=b.id)
 order by b.completed_at desc,b.id limit 1
 ), nr as materialized (
 select j.performed_on date,j.work_order reference,j.code,j.article,j.quantity,lower(trim(j.unit)) unit,j.value amount,j.invoiced,j.sheet,j.source_row
 from private.hub_next_resource_journal j join nb on nb.id=j.batch_id
 where j.tenant_id=p_tenant and j.project=p_number and (p_from is null or j.performed_on>=p_from) and (p_to is null or j.performed_on<=p_to)
 ), wt as (select code,article,unit,sum(quantity) quantity,count(*) rows,sum(amount) amount from wf where performed group by 1,2,3),
 nt as (select code,article,unit,sum(quantity) quantity,count(*) rows,sum(amount) amount from nr group by 1,2,3)
 select jsonb_build_object('id',project_id,'number',p_number,'name',coalesce(v_project_name,p_number),'customer',customer,'address',address,'manager',manager,'center',center,
 'workify',jsonb_build_object('count',(select count(*) from wf),'orders',(select count(distinct reference) from wf where performed),'performed',(select count(*) from wf where performed),'unverified',(select count(*) from wf where not verified),'summary',coalesce((select jsonb_agg(to_jsonb(t) order by article,unit) from wt t),'[]'::jsonb),'rows',coalesce((select jsonb_agg(to_jsonb(t) order by date,reference,row_number) from (select * from wf order by date,reference,row_number limit 5000)t),'[]'::jsonb)),
 'next',jsonb_build_object('count',(select count(*) from nr),'snapshot',(select to_jsonb(nb) from nb),'summary',coalesce((select jsonb_agg(to_jsonb(t) order by article,unit) from nt t),'[]'::jsonb),'rows',coalesce((select jsonb_agg(to_jsonb(t) order by date,reference,source_row) from (select * from nr order by date,reference,source_row limit 5000)t),'[]'::jsonb))) into result;
 return result;
end $$;
revoke all on function private.hub_project_activity_report_v1(uuid,text,date,date) from public,anon,authenticated;
grant execute on function private.hub_project_activity_report_v1(uuid,text,date,date) to authenticated;
create or replace function public.hub_project_activity_report_v1(p_tenant uuid,p_number text,p_from date,p_to date)
returns jsonb language sql stable security invoker set search_path='' as $$select private.hub_project_activity_report_v1(p_tenant,p_number,p_from,p_to)$$;
revoke all on function public.hub_project_activity_report_v1(uuid,text,date,date) from public,anon,authenticated;
grant execute on function public.hub_project_activity_report_v1(uuid,text,date,date) to authenticated;
