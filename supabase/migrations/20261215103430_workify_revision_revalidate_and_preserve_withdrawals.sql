CREATE OR REPLACE FUNCTION private.hub_workify_apply_verified_snapshot_v1(p_tenant uuid, p_batch uuid, p_rows jsonb, p_source_date date, p_evidence text, p_replay boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
 SET statement_timeout TO '120s'
 SET jit TO 'off'
 SET work_mem TO '64MB'
AS $function$
declare result jsonb; received integer; ignored integer; inserted integer; valid integer; retired integer; accepted integer; skipped integer; unchanged integer; stale integer; batch record;
begin
 if p_source_date is null or p_source_date> (now() at time zone 'Europe/Stockholm')::date or length(trim(coalesce(p_evidence,'')))<10 then raise exception 'Verifierat källdatum och komplett orderunderlag krävs';end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>50000 then raise exception 'Ogiltig Workify-leverans';end if;
 perform pg_advisory_xact_lock(hashtextextended('workify-file-import:'||p_tenant::text,0));
 select * into batch from public.kpi_import_batches where tenant_id=p_tenant and id=p_batch and data_kind='revenue' for update;
 if not found then raise exception 'Intäktsimporten saknas';end if;
 if not p_replay and batch.provenance ? 'verified_workify_result' then return batch.provenance->'verified_workify_result';end if;
 if p_source_date>(batch.created_at at time zone 'Europe/Stockholm')::date then raise exception 'Källdatum kan inte ligga efter uppladdningen';end if;
 if exists(select 1 from jsonb_populate_recordset(null::public.kpi_import_rows,p_rows) r
   where r.row_number is null or (r.amount<>0 and nullif(trim(r.source_data->>'Ordernummer'),'') is null)
   or r.amount is null or r.amount::text in ('NaN','Infinity','-Infinity')
   or (r.amount<>0 and r.occurred_on is null)
   or (r.vehicle_object_id is not null and not exists(select 1 from public.hub_objects o where o.id=r.vehicle_object_id and o.tenant_id=p_tenant))
   or (r.employee_object_id is not null and not exists(select 1 from public.hub_objects o where o.id=r.employee_object_id and o.tenant_id=p_tenant)))
 then raise exception 'Komplett orderversion innehåller ogiltig orderidentitet, datum, belopp eller objekt';end if;
 if (select count(distinct (r->>'row_number')::int) from jsonb_array_elements(p_rows)r)<>jsonb_array_length(p_rows) then raise exception 'Dubblett av filradnummer';end if;
 -- Temporary working tables only; authoritative transactions remain in kpi_import_rows.
 drop table if exists pg_temp.wfv_input,pg_temp.wfv_orders,pg_temp.wfv_old,pg_temp.wfv_match;
 create temporary table wfv_input on commit drop as
 select r.*,trim(r.source_data->>'Ordernummer') order_number,
 private.hub_workify_content_key_v2(r.occurred_on,r.amount,r.quantity,r.source_data) fp
 from jsonb_populate_recordset(null::public.kpi_import_rows,p_rows)r;
 alter table pg_temp.wfv_input add primary key(row_number);
 create temporary table wfv_orders on commit drop as
 with signatures as (
 select order_number,encode(extensions.digest(string_agg(encode(extensions.digest(jsonb_build_array(source_data,amount,quantity,occurred_on)::text,'sha256'),'hex'),',' order by jsonb_build_array(source_data,amount,quantity,occurred_on)::text),'sha256'),'hex') sig
 from pg_temp.wfv_input where nullif(order_number,'') is not null group by order_number
 ), prior as (
 select trim(r.source_data->>'Ordernummer') order_number,max((b.created_at at time zone 'Europe/Stockholm')::date) last_import
 from public.kpi_import_rows r join public.kpi_import_batches b on b.id=r.batch_id and b.tenant_id=r.tenant_id
 join signatures s on s.order_number=trim(r.source_data->>'Ordernummer')
 where r.tenant_id=p_tenant and r.data_kind='revenue' group by 1
 )
 select s.*,case
 when v.signature=s.sig then 'unchanged'
 when v.source_date>=p_source_date then 'stale_or_same_day_conflict'
 when v.source_date is null and prior.last_import>p_source_date then 'stale_or_same_day_conflict'
 else 'activate' end decision
 from signatures s left join private.hub_workify_order_versions_v1 v on v.tenant_id=p_tenant and v.order_number=s.order_number and v.active
 left join prior on prior.order_number=s.order_number;
 alter table pg_temp.wfv_orders add primary key(order_number);
 create temporary table wfv_old on commit drop as
 select r.id,r.batch_id,r.row_number,r.source_data,r.amount,r.quantity,r.occurred_on,r.is_valid,r.validation_errors,r.allocation,
 trim(r.source_data->>'Ordernummer') order_number,
 private.hub_workify_content_key_v2(r.occurred_on,r.amount,r.quantity,r.source_data) fp
 from public.kpi_import_rows r join pg_temp.wfv_orders o on o.order_number=trim(r.source_data->>'Ordernummer') and o.decision='activate'
 where r.tenant_id=p_tenant and r.data_kind='revenue'
 and not exists(select 1 from private.hub_workify_reconciliation_audit a where a.row_id=r.id and a.action in ('duplicate','superseded_revision'))
 and not coalesce(r.validation_errors,'[]') ? 'Importen återtagen eller ersatt; ingår inte i beräkningar';
 create index on pg_temp.wfv_old(order_number,fp);
 -- Retain exact content occurrences (including legitimate identical lines).
 -- Never match changed financial content by a guessed stable line identifier.
 create temporary table wfv_match on commit drop as
 with inc as (
 select i.row_number,i.order_number,i.fp,i.is_valid,row_number() over(partition by i.order_number,i.fp order by i.row_number) occurrence
 from pg_temp.wfv_input i join pg_temp.wfv_orders o using(order_number) where o.decision='activate' and i.amount<>0
 ), old as (
 select x.*,row_number() over(partition by x.order_number,x.fp order by (x.batch_id=p_batch) desc,(coalesce(x.allocation->>'manual_override','false')='true') desc,x.is_valid desc,x.id) occurrence
 from pg_temp.wfv_old x
 )
 select i.*,case when x.is_valid=false and i.is_valid and x.batch_id<>p_batch and coalesce(x.allocation->>'manual_override','false')<>'true'
 and not coalesce(x.validation_errors,'[]') ? 'Fakturan finns i NeXT intäktsbokföring; fakturaunderlag räknas inte som ytterligare intäkt' then null else x.id end canonical_id
 from inc i left join old x using(order_number,fp,occurrence);
 alter table pg_temp.wfv_match add primary key(row_number);
 -- Where an existing manual allocation or booked-other-source row would be
 -- replaced, keep that order intact until the mapping/accounting is reconciled.
 update pg_temp.wfv_orders o set decision='manual_or_accounting_review'
 where o.decision='activate' and exists (
 select 1 from pg_temp.wfv_old x where x.order_number=o.order_number
 and (x.allocation->>'manual_override'='true' or x.validation_errors ? 'Fakturan finns i NeXT intäktsbokföring; fakturaunderlag räknas inte som ytterligare intäkt')
 and not exists(select 1 from pg_temp.wfv_match m where m.canonical_id=x.id)
 );
 -- Retain immutable original rows and a complete before-image in the existing audit.
 insert into private.hub_workify_reconciliation_audit(row_id,tenant_id,action,before_row,derived_source,review_evidence)
 select r.id,p_tenant,'superseded_revision',to_jsonb(r),null,jsonb_build_object('replacement_batch',p_batch,'verified_source_date',p_source_date,'evidence',p_evidence,'order_number',x.order_number)
 from pg_temp.wfv_old x join pg_temp.wfv_orders o using(order_number) join public.kpi_import_rows r on r.id=x.id
 where o.decision='activate' and not exists(select 1 from pg_temp.wfv_match m where m.canonical_id=x.id)
 on conflict do nothing;
 update public.kpi_import_rows r set is_valid=false,validation_errors=coalesce(r.validation_errors,'[]')||jsonb_build_array('Importen återtagen eller ersatt; ingår inte i beräkningar')
 from pg_temp.wfv_old x join pg_temp.wfv_orders o using(order_number)
 where r.id=x.id and o.decision='activate' and not exists(select 1 from pg_temp.wfv_match m where m.canonical_id=x.id);
 get diagnostics retired=row_count;
 -- Insert only new or changed occurrences; unchanged canonical identifiers survive.
 with saved as (
 insert into public.kpi_import_rows(tenant_id,batch_id,row_number,data_kind,occurred_on,vehicle_object_id,vehicle_registration,employee_object_id,employee_number,project_reference,cost_center,account,description,quantity,amount,currency,available_hours,occupied_hours,paid_hours,billable_hours,is_valid,validation_errors,source_data,allocation,source_system,external_transaction_id,source_fingerprint)
 select p_tenant,p_batch,i.row_number,'revenue',i.occurred_on,i.vehicle_object_id,i.vehicle_registration,i.employee_object_id,i.employee_number,i.project_reference,i.cost_center,i.account,i.description,i.quantity,i.amount,coalesce(i.currency,'SEK'),i.available_hours,i.occupied_hours,i.paid_hours,i.billable_hours,i.is_valid,coalesce(i.validation_errors,'[]'),i.source_data,i.allocation,'workify_file',
 'workify-revision-v1:'||p_batch::text||':'||i.row_number,'workify-revision-v1:'||p_batch::text||':'||i.row_number
 from pg_temp.wfv_input i join pg_temp.wfv_match m using(row_number) join pg_temp.wfv_orders o on o.order_number=i.order_number
 where o.decision='activate' and m.canonical_id is null
 returning id,row_number,is_valid
 )
 select count(*),count(*)filter(where is_valid) into inserted,valid from saved;
 update pg_temp.wfv_match m set canonical_id=r.id from public.kpi_import_rows r where r.tenant_id=p_tenant and r.batch_id=p_batch and r.row_number=m.row_number and m.canonical_id is null;
 -- Every incoming real line is an observation. Previously observed historical
 -- lines retain their original decision; mapping points to verified canonical rows.
 insert into private.hub_workify_row_observations(tenant_id,batch_id,row_number,content_key,occurrence,decision,canonical_row_id,source_data,amount)
 select p_tenant,p_batch,i.row_number,i.fp,coalesce(m.occurrence,row_number()over(partition by i.fp order by i.row_number)),
 case when o.decision='activate' and m.canonical_id is not null then
 case when exists(select 1 from public.kpi_import_rows r where r.id=m.canonical_id and r.batch_id=p_batch) then 'insert' else 'duplicate' end
 when o.decision='unchanged' then 'duplicate' else 'blocked' end,
 case when o.decision='activate' then m.canonical_id end,i.source_data,i.amount
 from pg_temp.wfv_input i join pg_temp.wfv_orders o using(order_number) left join pg_temp.wfv_match m using(row_number) where i.amount<>0
 on conflict(batch_id,row_number) do update set canonical_row_id=excluded.canonical_row_id
 where excluded.canonical_row_id is not null and hub_workify_row_observations.tenant_id=p_tenant;
 update private.hub_workify_order_versions_v1 v set source_date=greatest(v.source_date,p_source_date)
 from pg_temp.wfv_orders o where v.tenant_id=p_tenant and v.order_number=o.order_number and v.active and o.decision='unchanged';
 update private.hub_workify_order_versions_v1 v set active=false from pg_temp.wfv_orders o
 where v.tenant_id=p_tenant and v.order_number=o.order_number and v.active and o.decision='activate';
 insert into private.hub_workify_order_versions_v1(tenant_id,order_number,batch_id,source_date,signature,evidence,verified_by)
 select p_tenant,o.order_number,p_batch,p_source_date,o.sig,p_evidence,auth.uid() from pg_temp.wfv_orders o where o.decision='activate';
 select count(*) filter(where decision='activate'),count(*)filter(where decision='unchanged'),count(*)filter(where decision not in('activate','unchanged')) into accepted,unchanged,stale from pg_temp.wfv_orders;
 select count(*),count(*)filter(where amount=0) into received,ignored from pg_temp.wfv_input;
 select count(*) into skipped from pg_temp.wfv_input i join pg_temp.wfv_orders o using(order_number) where o.decision not in('activate','unchanged') and i.amount<>0;
 result:=jsonb_build_object('status',case when skipped>0 or valid<>inserted then 'needs_review' else 'completed' end,
 'receivedRows',received,'insertedRows',inserted,'validRows',valid,'invalidRows',inserted-valid,'ignoredZeroRows',ignored,
 'duplicateRowsSkipped',received-ignored-inserted-skipped,'changedRows',skipped,'retiredRows',retired,'verifiedOrders',accepted,'unchangedOrders',unchanged,'heldOrders',stale,
 'sourceDate',p_source_date,'revisionMode',true,'changes',coalesce((select jsonb_agg(jsonb_build_object('order',order_number,'reason',decision)) from pg_temp.wfv_orders where decision not in('activate','unchanged')),'[]'));
 update public.kpi_import_batches b set row_count=(select count(*) from public.kpi_import_rows r where r.batch_id=p_batch),
 valid_row_count=(select count(*) from public.kpi_import_rows r where r.batch_id=p_batch and r.is_valid),
 invalid_row_count=(select count(*) from public.kpi_import_rows r where r.batch_id=p_batch and not r.is_valid),
 completed_at=now(),status=result->>'status',
 provenance=coalesce(b.provenance,'{}')||jsonb_build_object('verified_workify_result',result,'workify_import_result',result,'verified_workify_source_date',p_source_date)
 where b.id=p_batch and b.tenant_id=p_tenant;
 return result;
end
$function$;

CREATE OR REPLACE FUNCTION private.hub_apply_workify_name_rules_v2(p_tenant_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare changed integer; batches uuid[];
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.manage') then raise exception 'Behörighet saknas' using errcode='42501'; end if;
 with updated as (
  update public.kpi_import_rows r set allocation=coalesce(r.allocation,'{}')
  where r.tenant_id=p_tenant_id and r.data_kind='revenue' and r.source_data ? 'Ordernummer' and r.amount<>0
   and not coalesce(r.validation_errors,'[]') ? 'Importen återtagen eller ersatt; ingår inte i beräkningar'
   and r.vehicle_object_id is null and nullif(trim(r.vehicle_registration),'') is null
   and nullif(trim(r.source_data->>'RegNr'),'') is null and nullif(trim(r.source_data->>'Fordon'),'') is null
   and coalesce(r.allocation->>'manual_override','false')<>'true' and coalesce(r.allocation->>'target','') not in ('project','ignored')
   and exists(select 1 from private.hub_workify_name_vehicle_rules n where n.tenant_id=p_tenant_id
    and n.name_key=lower(regexp_replace(trim(coalesce(nullif(trim(r.source_data->>'Tilldelad'),''),r.source_data->>'Förare')),'[[:space:]]+',' ','g'))
    and r.occurred_on between n.valid_from and coalesce(n.valid_to,'infinity'::date))
   and (select a.target_type='vehicle' and a.revenue_category<>'ignored' from public.kpi_workify_article_rules a
    where a.tenant_id=p_tenant_id and a.enabled and a.article_number=r.source_data->>'Artikelnummer'
    and r.occurred_on between a.valid_from and coalesce(a.valid_to,'infinity'::date) order by a.valid_from desc limit 1)
  returning r.batch_id
 ) select count(*),array_agg(distinct batch_id) into changed,batches from updated;
 update public.kpi_import_batches b set valid_row_count=s.valid,invalid_row_count=s.invalid,
  status=case when s.invalid=0 then 'completed' else 'needs_review' end,
  error_summary=s.errors
 from (select batch_id,count(*)filter(where is_valid) valid,count(*)filter(where not is_valid) invalid,
  coalesce(jsonb_agg(jsonb_build_object('row',row_number,'errors',validation_errors) order by row_number) filter(where not is_valid),'[]') errors
  from public.kpi_import_rows where tenant_id=p_tenant_id and batch_id=any(batches) group by batch_id)s
 where b.id=s.batch_id and b.tenant_id=p_tenant_id and b.status in ('completed','needs_review');
 return changed;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_kpi_resolve_workify_import_v1(p_tenant_id uuid, p_batch_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare resolved integer; valid integer; invalid integer; source_revision boolean;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.manage') then raise exception 'KPI-administratör krävs' using errcode='42501';end if;
 perform 1 from public.kpi_import_batches where tenant_id=p_tenant_id and id=p_batch_id and data_kind='revenue' for update;
 if not found then raise exception 'Intäktsimporten saknas';end if;
 with candidates as materialized(
  select r.id,a.revenue_category,a.target_type<>'project' project_fallback,
   case when a.target_type='project' then private.hub_kpi_project_reference_v1(p_tenant_id,a.project_reference)
    when r.vehicle_object_id is null and nullif(trim(r.source_data->>'RegNr'),'') is null and nullif(trim(r.source_data->>'Fordon'),'') is null
    then private.hub_kpi_project_reference_v1(p_tenant_id,nullif(regexp_replace(trim(coalesce(nullif(r.source_data->>'Littranummer',''),r.source_data->>'Projekt')),'^(AO)?([^[:space:]]+).*$', '\2','i'),'')) end recipient
  from public.kpi_import_rows r join lateral(select a.* from public.kpi_workify_article_rules a where a.tenant_id=r.tenant_id and a.enabled and a.article_number=private.hub_workify_article_code_v1(r.tenant_id,r.source_data) and r.occurred_on between a.valid_from and coalesce(a.valid_to,'infinity'::date) order by a.valid_from desc,a.id limit 1)a on true
  where r.tenant_id=p_tenant_id and r.batch_id=p_batch_id and r.occurred_on is not null and r.amount is not null and not coalesce(r.validation_errors,'[]') ? 'Importen återtagen eller ersatt; ingår inte i beräkningar'
 ), verified as (
  select c.* from candidates c join public.kpi_import_rows r on r.id=c.id where
   (c.revenue_category='ignored' and r.amount=0) or
   (exists(select 1 from public.hub_identity_keys k where k.tenant_id=p_tenant_id and k.object_type='Project' and k.identity_type='next_project_number' and k.identity_value=c.recipient and k.confidence=1)
    and exists(select 1 from public.kpi_project_classification_periods p where p.tenant_id=p_tenant_id and p.project_reference=c.recipient and r.occurred_on between p.valid_from and coalesce(p.valid_to,'infinity'::date)))
 ), cleaned as (
  select v.*,coalesce((select jsonb_agg(error) from jsonb_array_elements_text(r.validation_errors) error
   where error not in ('Fordonsbeteckning saknar verifierad regnummerkoppling','Workify-artikeln ska till fordon: registreringsnummer behöver mappas') and error not like 'Ej mappad Workify-artikel:%'),'[]'::jsonb) errors
  from verified v join public.kpi_import_rows r on r.id=v.id
 )
 update public.kpi_import_rows r set project_reference=v.recipient,vehicle_registration=null,vehicle_object_id=null,
  validation_errors=v.errors,is_valid=jsonb_array_length(v.errors)=0,
  allocation=coalesce(r.allocation,'{}')||jsonb_build_object('target',case when v.revenue_category='ignored' then 'ignored' else 'project' end,'project_carrier_reference',v.recipient,'project_carrier_fallback',v.project_fallback,'resolution','confirmed_article_or_next_project','reviewed_by',auth.uid(),'reviewed_at',now())
 from cleaned v where r.id=v.id and r.tenant_id=p_tenant_id;
 get diagnostics resolved=row_count;
 select count(*)filter(where is_valid),count(*)filter(where not is_valid) into valid,invalid from public.kpi_import_rows where tenant_id=p_tenant_id and batch_id=p_batch_id;
 select coalesce((provenance#>>'{workify_import_result,changedRows}')::integer,0)>0 into source_revision from public.kpi_import_batches where tenant_id=p_tenant_id and id=p_batch_id;
 update public.kpi_import_batches set valid_row_count=valid,invalid_row_count=invalid,status=case when invalid=0 and not source_revision then 'completed' else 'needs_review' end where tenant_id=p_tenant_id and id=p_batch_id;
 return jsonb_build_object('resolved',resolved,'validRows',valid,'invalidRows',invalid,'status',case when invalid=0 and not source_revision then 'completed' else 'needs_review' end);
end $function$;
