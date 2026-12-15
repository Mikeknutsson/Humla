-- Verified full order snapshots, never arrival-time ordering.
create table if not exists private.hub_workify_order_versions_v1 (
 tenant_id uuid not null references public.hub_tenants(id),
 order_number text not null,
 batch_id uuid not null references public.kpi_import_batches(id),
 source_date date not null,
 signature text not null,
 evidence text not null,
 verified_by uuid,
 verified_at timestamptz not null default now(),
 active boolean not null default true,
 primary key(tenant_id,order_number,batch_id)
);
create unique index if not exists hub_workify_one_active_version_v1 on private.hub_workify_order_versions_v1(tenant_id,order_number) where active;
alter table private.hub_workify_order_versions_v1 enable row level security;
revoke all on private.hub_workify_order_versions_v1 from public,anon,authenticated;
grant select on private.hub_workify_order_versions_v1 to authenticated;
drop policy if exists workify_versions_tenant_read on private.hub_workify_order_versions_v1;
create policy workify_versions_tenant_read on private.hub_workify_order_versions_v1 for select to authenticated using (auth.uid() is not null and public.hub_has_permission(tenant_id,'kpi.read'));
-- The system's revision audit is a narrowly scoped, immutable withdrawal.
-- It may never be used to change source_data or re-activate a retired row.
CREATE OR REPLACE FUNCTION private.kpi_review_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
begin
 if exists(select 1 from private.hub_workify_reconciliation_audit a where a.row_id=old.id and a.action='superseded_revision') then
  if new.is_valid=false and new.validation_errors ? 'Importen återtagen eller ersatt; ingår inte i beräkningar'
   and (to_jsonb(new)-'is_valid'-'validation_errors')=(to_jsonb(old)-'is_valid'-'validation_errors')
   and exists(select 1 from private.hub_workify_reconciliation_audit a where a.row_id=old.id and a.action='superseded_revision' and a.tenant_id=old.tenant_id and a.before_row=to_jsonb(old))
  then return new; end if;
  raise exception 'Ersatt Workify-version är låst';
 end if;
 if auth.uid() is null then raise exception 'Inloggning krävs'; end if;
 if new.source_data is distinct from old.source_data or new.tenant_id<>old.tenant_id or new.batch_id<>old.batch_id or new.id<>old.id or new.data_kind<>old.data_kind then raise exception 'Original och identitet får inte ändras'; end if;
 insert into public.kpi_review_events(tenant_id,row_id,actor,reason,previous,current) values(new.tenant_id,new.id,auth.uid(),coalesce(new.allocation->>'review_reason','Manuell uppdatering'),to_jsonb(old),to_jsonb(new));
 return new;
end $function$;

CREATE OR REPLACE FUNCTION private.hub_workify_name_fallback_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rule private.hub_workify_name_vehicle_rules; label text; article record; errors jsonb;
begin
 if new.validation_errors ? 'Importen återtagen eller ersatt; ingår inte i beräkningar' then return new; end if;
 if new.data_kind<>'revenue' or not(new.source_data ? 'Ordernummer') then return new;end if;
 if new.amount=0 or (new.amount is null and nullif(trim(new.source_data->>'Summa'),'') is null) then
  new.amount:=0;new.is_valid:=true;new.validation_errors:='[]';new.vehicle_registration:=null;new.vehicle_object_id:=null;
  new.allocation:=coalesce(new.allocation,'{}')||jsonb_build_object('target','ignored','resolution','workify_no_amount');return new;
 end if;
 -- Explicit assignments are immutable to automatic fallback.
 if coalesce(new.allocation->>'manual_override','false')='true' or coalesce(new.allocation->>'target','') in ('project','ignored') then return new;end if;
 if nullif(trim(new.source_data->>'RegNr'),'') is not null or nullif(trim(new.source_data->>'Fordon'),'') is not null or new.vehicle_object_id is not null or new.vehicle_registration is not null or new.occurred_on is null then return new;end if;
 select * into article from public.kpi_workify_article_rules where tenant_id=new.tenant_id and enabled and article_number=new.source_data->>'Artikelnummer' and new.occurred_on between valid_from and coalesce(valid_to,'infinity'::date) order by valid_from desc limit 1;
 if not found or article.target_type<>'vehicle' or article.revenue_category='ignored' then return new;end if;
 select * into rule from private.hub_workify_name_vehicle_rules where tenant_id=new.tenant_id and name_key=lower(regexp_replace(trim(coalesce(nullif(trim(new.source_data->>'Tilldelad'),''),new.source_data->>'Förare')),'[[:space:]]+',' ','g')) and new.occurred_on between valid_from and coalesce(valid_to,'infinity'::date);
 if not found then return new;end if;
 select coalesce(data->>'registration_number',data->>'name') into label from public.hub_objects where id=rule.vehicle_object_id and tenant_id=new.tenant_id and object_type='Vehicle';
 if nullif(label,'') is null then return new;end if;
 select coalesce(jsonb_agg(e),'[]') into errors from jsonb_array_elements_text(new.validation_errors)e where e not in ('Workify-artikeln ska till fordon: registreringsnummer behöver mappas','Fordonsbeteckning saknar verifierad regnummerkoppling');
 new.vehicle_object_id:=rule.vehicle_object_id;new.vehicle_registration:=case when label='INHYRDLASTBIL' then 'LASTBIL' else label end;new.project_reference:=case when label='INHYRDLASTBIL' then '9009' else null end;new.validation_errors:=errors;new.is_valid:=jsonb_array_length(errors)=0;
 new.allocation:=coalesce(new.allocation,'{}')-'project_carrier_reference'-'project_carrier_fallback'||jsonb_build_object('target','vehicle','resolution','confirmed_workify_name_fallback','name_rule_id',rule.id,'name_rule_valid_from',rule.valid_from,'resolved_name',rule.name);
 return new;
end $function$;

create or replace function private.hub_workify_apply_verified_snapshot_v1(
 p_tenant uuid,p_batch uuid,p_rows jsonb,p_source_date date,p_evidence text,p_replay boolean default false
) returns jsonb language plpgsql set search_path='' set statement_timeout='120s' set jit='off' set work_mem='64MB'
as $fn$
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
 select i.row_number,i.order_number,i.fp,row_number() over(partition by i.order_number,i.fp order by i.row_number) occurrence
 from pg_temp.wfv_input i join pg_temp.wfv_orders o using(order_number) where o.decision='activate' and i.amount<>0
 ), old as (
 select x.*,row_number() over(partition by x.order_number,x.fp order by (x.batch_id=p_batch) desc,(coalesce(x.allocation->>'manual_override','false')='true') desc,x.is_valid desc,x.id) occurrence
 from pg_temp.wfv_old x
 )
 select i.*,x.id canonical_id from inc i left join old x using(order_number,fp,occurrence);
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
$fn$;
revoke all on function private.hub_workify_apply_verified_snapshot_v1(uuid,uuid,jsonb,date,text,boolean) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.hub_kpi_ingest_workify_file_v1(p_tenant_id uuid, p_batch_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '60s'
 SET jit TO 'off'
 SET work_mem TO '64MB'
AS $function$
declare result jsonb; known jsonb; plan jsonb; conflicts jsonb; received integer; inserted integer; valid integer; ignored integer; updated integer; verified_date date; verified_evidence text;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.manage') then raise exception 'KPI-administratör krävs' using errcode='42501';end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>50000 then raise exception 'Ogiltig Workify-leverans';end if;
 perform pg_advisory_xact_lock(hashtextextended('workify-file-import:'||p_tenant_id::text,0));
 select provenance->'workify_import_result',nullif(provenance->>'verified_workify_source_date','')::date,provenance->>'verified_workify_evidence' into result,verified_date,verified_evidence from public.kpi_import_batches
 where tenant_id=p_tenant_id and id=p_batch_id and data_kind='revenue' for update;
 if not found then raise exception 'Intäktsimporten saknas';end if;
 if result is not null then return result;end if;
 if verified_date is not null then
  return private.hub_workify_apply_verified_snapshot_v1(p_tenant_id,p_batch_id,p_rows,verified_date,verified_evidence,false);
 end if;
 if exists(select 1 from jsonb_populate_recordset(null::public.kpi_import_rows,p_rows) r
 where (r.vehicle_object_id is not null and not exists(select 1 from public.hub_objects o where o.id=r.vehicle_object_id and o.tenant_id=p_tenant_id))
 or (r.employee_object_id is not null and not exists(select 1 from public.hub_objects o where o.id=r.employee_object_id and o.tenant_id=p_tenant_id)))
 then raise exception 'Objektet tillhör inte arbetsytan' using errcode='42501';end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where (r->>'row_number')::int is null)
 or (select count(*) from jsonb_array_elements(p_rows))<>(select count(distinct r->>'row_number') from jsonb_array_elements(p_rows)r)
 then raise exception 'Varje källrad måste ha ett unikt radnummer inom filen';end if;
 received:=jsonb_array_length(p_rows);
 select count(*) into ignored from jsonb_array_elements(p_rows)r where (r->>'amount')::numeric=0;
 -- Include all older observations when deriving occurrence capacity, including
 -- retained duplicate originals. Incremental v2 inserts carry explicit ordinals.
 with orders as(select distinct r#>>'{source_data,Ordernummer}' number from jsonb_array_elements(p_rows)r),
 previous as materialized(select r.*,private.hub_workify_content_key_v2(r.occurred_on,r.amount,r.quantity,r.source_data) fp
  from public.kpi_import_rows r join orders o on o.number=r.source_data->>'Ordernummer'
  where r.tenant_id=p_tenant_id and r.data_kind='revenue'),
 batches as(select fp,source_data->>'Ordernummer' order_number,batch_id,count(*) copies,
  max(case when source_fingerprint ~ '^workify-file-v[12]:[a-f0-9]+:[0-9]+$' then split_part(source_fingerprint,':',3)::bigint else 0 end) ordinal
  from previous group by 1,2,3),
 capacity as(select fp,order_number,greatest(max(copies),max(ordinal)) copies from batches group by 1,2)
 select coalesce(jsonb_agg(to_jsonb(c)),'[]') into known from capacity c;
 select coalesce(jsonb_agg(to_jsonb(p)||case when exists(select 1 from private.hub_workify_order_versions_v1 v where v.tenant_id=p_tenant_id and v.order_number=p.order_number and v.active) then jsonb_build_object('decision','blocked') else '{}'::jsonb end),'[]') into plan from private.hub_workify_import_plan_v2(p_rows,known)p;
 select coalesce(jsonb_agg(jsonb_build_object('row',p.row_number,'order',p.order_number,'amount',r->'amount',
  'reason','Radidentiteten är osäker: tidigare innehåll saknas samtidigt som nytt innehåll tillkommer. Den berörda ordern väntar på revisionskontroll; övriga order går vidare.')),'[]') into conflicts
 from jsonb_to_recordset(plan) as p(row_number int,order_number text,decision text)
 join jsonb_array_elements(p_rows) r on (r->>'row_number')::int=p.row_number where p.decision='blocked';
 -- Conflicting orders remain observations; independent new orders still import.
 -- Existing financial rows are immutable and remain authoritative until the
 -- ambiguous source revision is explicitly resolved.
 with accepted as(select r.*,p.fp,p.occurrence from jsonb_populate_recordset(null::public.kpi_import_rows,p_rows)r
  join jsonb_to_recordset(plan)as p(row_number int,fp text,occurrence bigint,decision text)using(row_number) where p.decision='insert'),
 saved as(insert into public.kpi_import_rows(tenant_id,batch_id,row_number,data_kind,occurred_on,vehicle_object_id,vehicle_registration,employee_object_id,employee_number,project_reference,cost_center,account,description,quantity,amount,currency,available_hours,occupied_hours,paid_hours,billable_hours,is_valid,validation_errors,source_data,allocation,source_system,external_transaction_id,source_fingerprint)
  select p_tenant_id,p_batch_id,row_number,'revenue',occurred_on,vehicle_object_id,vehicle_registration,employee_object_id,employee_number,project_reference,cost_center,account,description,quantity,amount,coalesce(currency,'SEK'),available_hours,occupied_hours,paid_hours,billable_hours,is_valid,coalesce(validation_errors,'[]'),source_data,allocation,'workify_file',
   'workify-file-v2:'||fp||':'||occurrence,'workify-file-v2:'||fp||':'||occurrence from accepted returning is_valid)
 select count(*),count(*)filter(where is_valid) into inserted,valid from saved;
 -- Original rows are immutable. Status advances are observations below.
 updated:=0;
 insert into private.hub_workify_row_observations(tenant_id,batch_id,row_number,content_key,occurrence,decision,source_data,amount)
 select p_tenant_id,p_batch_id,p.row_number,p.fp,p.occurrence,p.decision,coalesce(r->'source_data','{}'),(r->>'amount')::numeric
 from jsonb_to_recordset(plan)as p(row_number int,fp text,occurrence bigint,decision text)
 join jsonb_array_elements(p_rows)r on (r->>'row_number')::int=p.row_number;
 with mapped as(
  select coalesce(a.canonical_row_id,x.id) id,
   private.hub_workify_content_key_v2(x.occurred_on,x.amount,x.quantity,x.source_data) fp,
   coalesce(k.created_at,x.created_at) created_at,coalesce(k.row_number,x.row_number) row_number,
   coalesce(k.is_valid,x.is_valid) is_valid
  from public.kpi_import_rows x
  left join private.hub_workify_reconciliation_audit a on a.row_id=x.id and a.action='duplicate'
  left join public.kpi_import_rows k on k.id=a.canonical_row_id
  where x.tenant_id=p_tenant_id and x.data_kind='revenue'
   and private.hub_workify_content_key_v2(x.occurred_on,x.amount,x.quantity,x.source_data) in(select p.fp from jsonb_to_recordset(plan)as p(fp text))
 ), canonical as(select distinct on(fp,id) * from mapped order by fp,id,is_valid desc,created_at,row_number),
 candidates as(select c.*,row_number()over(partition by fp order by is_valid desc,created_at,row_number,id) occurrence from canonical c)
 update private.hub_workify_row_observations o set canonical_row_id=c.id from candidates c
 where o.batch_id=p_batch_id and o.tenant_id=p_tenant_id and o.content_key=c.fp and o.occurrence=c.occurrence;
 select count(*) into updated from private.hub_workify_row_observations o join public.kpi_import_rows x on x.id=o.canonical_row_id
 where o.batch_id=p_batch_id and private.hub_workify_status_rank_v1(o.source_data->>'Orderstatus')>private.hub_workify_status_rank_v1(x.source_data->>'Orderstatus');
 result:=jsonb_build_object('status',case when inserted=valid and jsonb_array_length(conflicts)=0 then 'completed' else 'needs_review' end,'receivedRows',received,'insertedRows',inserted,'duplicateRowsSkipped',received-ignored-inserted-jsonb_array_length(conflicts),'ignoredZeroRows',ignored,'validRows',valid,'invalidRows',inserted-valid,'changedRows',jsonb_array_length(conflicts),'changes',conflicts,'independentRowsAccepted',true,'statusObservations',updated);
 update public.kpi_import_batches set row_count=inserted,valid_row_count=valid,invalid_row_count=inserted-valid,completed_at=now(),
  status=result->>'status', error_summary=coalesce(error_summary,'[]'::jsonb)||conflicts,
  provenance=coalesce(provenance,'{}')||jsonb_build_object('workify_import_result',result)
 where tenant_id=p_tenant_id and id=p_batch_id;
 return result;
end $function$;

CREATE OR REPLACE FUNCTION private.hub_workify_effective_source_v1(p_row uuid, p_original jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with verified as(
 select o.source_data data
 from public.kpi_import_rows r join private.hub_workify_order_versions_v1 v on v.tenant_id=r.tenant_id and v.order_number=trim(r.source_data->>'Ordernummer') and v.active
 join private.hub_workify_row_observations o on o.tenant_id=v.tenant_id and o.batch_id=v.batch_id and o.canonical_row_id=r.id
 where r.id=p_row order by o.row_number limit 1
 ), evidence as(
  select p_original data,0 priority, '-infinity'::timestamptz observed_at
  union all select derived_source,1,recorded_at from private.hub_workify_reconciliation_audit where row_id=p_row and action='status_update' and derived_source is not null
  union all select source_data,2,observed_at from private.hub_workify_row_observations where canonical_row_id=p_row and (decision<>'blocked' OR EXISTS (
 SELECT 1 FROM public.kpi_import_rows r WHERE r.id=p_row AND r.tenant_id=hub_workify_row_observations.tenant_id
 AND r.amount=hub_workify_row_observations.amount
 AND hub_workify_row_observations.content_key=private.hub_workify_content_key_v2(r.occurred_on,r.amount,r.quantity,r.source_data)
 ))
 ), best as(select data from evidence order by private.hub_workify_status_rank_v1(data->>'Orderstatus') desc,
  (nullif(data->>'ExterntDokumentnummer','') is not null) desc,observed_at desc,priority desc limit 1)
 select coalesce((select v.data from verified v),coalesce(p_original,'{}')||jsonb_build_object('Orderstatus',data->'Orderstatus',
  'Fakturerad',coalesce(nullif(data->>'Fakturerad',''),p_original->>'Fakturerad'),
  'ExterntDokumentnummer',coalesce(nullif(data->>'ExterntDokumentnummer',''),p_original->>'ExterntDokumentnummer'))) from best;
$function$;

