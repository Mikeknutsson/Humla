CREATE OR REPLACE FUNCTION private.hub_project_activity_report_v1(p_tenant uuid, p_number text, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '20s'
AS $function$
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
 ), legacy_candidates as materialized (
 select r.source_data s,r.amount,r.row_number,r.batch_id,false verified,trim(r.source_data->>'Ordernummer') ord,b.created_at imported
 from public.kpi_import_rows r join public.kpi_import_batches b on b.tenant_id=r.tenant_id and b.id=r.batch_id
 where r.tenant_id=p_tenant and r.data_kind='revenue' and r.source_system is null and r.is_valid and b.status in ('completed','needs_review')
 and b.file_name like 'Workify%Orderexport%' and nullif(trim(r.source_data->>'Ordernummer'),'') is not null
 and p_number in (split_part(trim(r.source_data->>'Projekt'),' ',1),split_part(trim(r.source_data->>'Littranummer'),' ',1))
 and not exists(select 1 from private.hub_workify_order_versions_v1 v where v.tenant_id=r.tenant_id and v.order_number=trim(r.source_data->>'Ordernummer') and v.active)
 and not exists(select 1 from unverified u where trim(u.s->>'Ordernummer')=trim(r.source_data->>'Ordernummer'))
 ), legacy_batches as (
 select distinct on (ord) ord,batch_id from legacy_candidates order by ord,imported desc,batch_id desc
 ), legacy as (
 select c.s,c.amount,c.row_number,c.batch_id,c.verified from legacy_candidates c join legacy_batches b on b.ord=c.ord and b.batch_id=c.batch_id
 ), w as materialized (
 select private.hub_kpi_workify_date_v1(s->>'Artikeldatum') date,trim(s->>'Ordernummer') reference,s->>'Rubrik' title,s->>'Artikelnummer' code,private.hub_project_report_article_label_v1(s->>'Artikelnummer',s->>'Artikelnamn',s->>'ArtikelKommentar') article,case when lower(trim(coalesce(s->>'Artikelnamn',''))) in ('annan','tonkörning övrigt') or upper(trim(coalesce(s->>'Artikelnummer','')))='ANNAN' then nullif(trim(s->>'ArtikelKommentar'),'') end comment,
 case when replace(trim(s->>'Kvantitet'),',','.') ~ '^-?[0-9]{1,12}(\.[0-9]{1,8})?$' then replace(trim(s->>'Kvantitet'),',','.')::numeric end quantity,
 lower(trim(s->>'Enhet')) unit,amount,coalesce(nullif(s->>'RegNr',''),s->>'Fordon') resource,s->>'Orderstatus' status,verified,
 lower(trim(s->>'Orderstatus')) in ('invoiced','readyforinvoicing','reported','done') performed,batch_id,row_number,
 not exists(select 1 from unnest(array[split_part(trim(s->>'Projekt'),' ',1),split_part(trim(s->>'Littranummer'),' ',1)]) x
  where x ~ '^[0-9]{5}$' and x<>p_number) project_unambiguous
 from (select * from verified union all select * from unverified union all select * from legacy) x
 ),
 nb as materialized (
 select b.id,b.file_name,b.period_start,b.period_end,b.completed_at
 from public.kpi_import_batches b
 where b.tenant_id=p_tenant and b.data_kind='next_articles' and b.status='completed'
 and exists(select 1 from private.hub_next_resource_journal j where j.tenant_id=p_tenant and j.batch_id=b.id and j.project=p_number)
 and b.row_count=(select count(*) from private.hub_next_resource_journal j where j.tenant_id=p_tenant and j.batch_id=b.id)
 order by b.completed_at desc,b.id limit 1
 ), nr as materialized (
 select j.performed_on date,j.work_order reference,private.hub_project_activity_scope_v1(j.work_order) task_scope,j.code,j.article,j.quantity,lower(trim(j.unit)) unit,j.value amount,j.invoiced,j.sheet,j.source_row
 from private.hub_next_resource_journal j join nb on nb.id=j.batch_id
 where j.tenant_id=p_tenant and j.project=p_number and upper(trim(coalesce(j.code,'')))<>'HY1007' and (p_from is null or j.performed_on>=p_from) and (p_to is null or j.performed_on<=p_to)
 ), tb as materialized (
 select b.id,b.file_name,b.period_start,b.period_end,b.completed_at
 from public.kpi_import_batches b where b.tenant_id=p_tenant and b.data_kind='next_historical_time' and b.status='completed'
 and exists(select 1 from public.kpi_import_rows r where r.tenant_id=p_tenant and r.batch_id=b.id and r.project_reference=p_number and r.data_kind='next_historical_time' and r.is_valid)
 order by b.completed_at desc,b.id limit 1
 ), machine_rows as materialized (
 select j.performed_on date,trim(j.work_order) reference,
 nullif(trim(case when j.raw->31->>0='Anst nr - Utförd av' then j.raw->31->>1
 else (select x->>1 from jsonb_array_elements(case when jsonb_typeof(j.raw)='array' then j.raw else '[]'::jsonb end) x where x->>0='Anst nr - Utförd av' limit 1) end),'') employee,
 trim(j.code)||' · '||trim(j.article) machine
 from private.hub_next_resource_journal j join nb on nb.id=j.batch_id
 where j.tenant_id=p_tenant and j.project=p_number
 and nullif(trim(j.code),'') is not null and nullif(trim(j.article),'') is not null and coalesce(j.quantity,0)>0
 and (upper(j.code) ~ '^M[0-9]' or lower(j.article) ~ 'gräv(maskin|are)|hjullastare|dumper|volvo 260|doppstadt|bobcat|materialhanterare|hyrmaskin|inhyrd maskin|^traktor')
 and lower(j.article) !~ 'maskinflytt|redskap|skopa|padda|trädklipp'
 and (p_from is null or j.performed_on>=p_from) and (p_to is null or j.performed_on<=p_to)
 ), tr_base as materialized (
 select r.occurred_on date,trim(r.source_data->>'AO/ÄTA') reference,r.source_data->>'AO/ÄTA-benämning' title,
 upper(trim(r.source_data->>'Roll')) code,nullif(trim(r.source_data->>'Tidkod'),'') time_code,
 nullif(trim(r.source_data->>'Anställningsnr'),'') employee,
 r.paid_hours quantity,'tim'::text unit,null::numeric amount,
 case when lower(r.source_data->>'Godkänd')='true' then 'Godkänd' else 'Ej godkänd' end status,r.row_number
 from public.kpi_import_rows r join tb on tb.id=r.batch_id where r.tenant_id=p_tenant and r.data_kind='next_historical_time' and r.is_valid and r.project_reference=p_number
 and (p_from is null or r.occurred_on>=p_from) and (p_to is null or r.occurred_on<=p_to)
 ), tr_match as materialized (
 select b.*,case b.code when 'AN1' then 'Anläggare' when 'MA' then 'Maskinist' when 'AR' then 'Arbetsledare' when 'AD' then 'Administration' when 'REP' then 'Reparatör / mekaniker' when 'ST' then 'Stensättare' when 'UEA' then 'UE · Anläggare' when 'UEM' then 'UE · Maskinist'
 when 'ÖT-1' then 'Övertid vardag' when 'ÖT-2' then 'Övertid helg' when 'ÖT-3' then 'Övertid komp vardag' when 'ÖT-4' then 'Övertid komp (ÖK2)' when 'ÖT-5' then 'Flex (ÖT-5)' when 'ÖT-6' then 'OB (ÖT-6)' when 'OB-1' then 'OB (OB-1)' else coalesce(nullif(b.code,''),'Roll saknas')||' · ej mappad' end role_name,
 m.exact_machines,m.day_machines
 from tr_base b left join lateral (
 select array_agg(distinct j.machine order by j.machine) filter(where nullif(b.reference,'') is not null and j.reference=b.reference) exact_machines,
 array_agg(distinct j.machine order by j.machine) day_machines
 from machine_rows j where b.code in ('MA','UEM') and b.time_code is null and b.employee is not null and j.employee=b.employee and j.date=b.date
 ) m on true
 ), tr as materialized (
 select date,reference,title,code,
 role_name||case when time_code is not null then ' · tidkod '||time_code
 when code in ('MA','UEM') then case
 when cardinality(exact_machines)=1 then ' – '||exact_machines[1]
 when cardinality(exact_machines)>1 then ' – flera maskiner (ej fördelad)'
 when cardinality(day_machines)=1 then ' – möjlig maskin: '||day_machines[1]
 when cardinality(day_machines)>1 then ' – flera möjliga maskiner (ej fördelad)'
 else ' – maskin ej identifierad' end else '' end article,
 quantity,unit,amount,
 case when code in ('MA','UEM') and time_code is null then array_to_string(coalesce(exact_machines,day_machines),' / ') else role_name end resource,
 case when code not in ('MA','UEM') or time_code is not null then null
 when cardinality(exact_machines)=1 then 'exact_ao' when cardinality(exact_machines)>1 then 'multiple_ao'
 when cardinality(day_machines)=1 then 'possible_day' when cardinality(day_machines)>1 then 'multiple_day' else 'unmatched' end machine_match,
 time_code,status,row_number,private.hub_project_activity_scope_v1(reference) task_scope
 from tr_match
 ), labor_rates(role,rate) as (
  -- Same rates as the NeXT machine follow-up labor allocation.
  values ('operator',390::numeric),('groundworker',400::numeric)
 ), labor_cost_rows as (
  select case when code in ('MA','UEM') then 'operator' else 'groundworker' end role,task_scope,quantity
  from tr where time_code is null and code in ('MA','UEM','AN1','UEA') and quantity is not null
 ), labor_totals as (
  select case when grouping(task_scope)=1 then 'all' else task_scope end task_scope,
   l.role,r.rate,round(sum(l.quantity)*r.rate,2) cost
  from labor_cost_rows l join labor_rates r on r.role=l.role
  group by grouping sets ((l.role,r.rate),(l.task_scope,l.role,r.rate))
 ), labor_cost as (
  select task_scope,jsonb_object_agg(role,jsonb_build_object('rate',rate,'cost',cost)) costs
  from labor_totals group by task_scope
 ), known_orders as materialized (
  select trim(j.work_order) ao
  from private.hub_next_resource_journal j join nb on nb.id=j.batch_id where j.tenant_id=p_tenant and j.project=p_number
  union
  select trim(r.source_data->>'AO/ÄTA')
  from public.kpi_import_rows r join tb on tb.id=r.batch_id
  where r.tenant_id=p_tenant and r.data_kind='next_historical_time' and r.is_valid and r.project_reference=p_number
 ), order_keys as (
  select distinct private.hub_project_activity_scope_v1(ao) task_scope,
   ltrim(substring(ao from '[0-9]+$'),'0') order_key
  from known_orders where private.hub_project_activity_scope_v1(ao)<>'unknown'
 ), wf as materialized (
  select w.*,coalesce(o.task_scope,'unknown') task_scope
  from w left join lateral (
   select regexp_match(w.title,'^[[:space:]]*(AO|ÄTA|Ä)[[:space:]-]*([0-9]+)([[:space:][:punct:]]|$)','i') marker
  ) t on w.project_unambiguous
  left join order_keys o on o.order_key=ltrim(t.marker[2],'0')
   and o.task_scope=case when upper(t.marker[1])='AO' then 'contract' else 'variation' end
  where (p_from is null or date>=p_from) and (p_to is null or date<=p_to)
 ), scope_rows as (
  select 'workify' source,task_scope,code,article,unit,quantity,amount,performed from wf
  union all select 'next',task_scope,code,article,unit,quantity,amount,true from nr
  union all select 'time',task_scope,code,article,unit,quantity,amount,true from tr
 ), scope_counts as (
  select source,task_scope,count(*) rows from scope_rows group by 1,2
 ), scoped_summary as (
  select source,task_scope,code,article,unit,sum(quantity) quantity,count(*) rows,sum(amount) amount
  from scope_rows where performed group by 1,2,3,4,5
 ), tt as (select code,article,unit,sum(quantity) quantity,count(*) rows,sum(amount) amount from tr group by 1,2,3),
 wt as (select code,article,unit,sum(quantity) quantity,count(*) rows,sum(amount) amount from wf where performed group by 1,2,3),
 nt as (select code,article,unit,sum(quantity) quantity,count(*) rows,sum(amount) amount from nr group by 1,2,3)
 select jsonb_build_object('id',project_id,'number',p_number,'name',coalesce(v_project_name,p_number),'customer',customer,'address',address,'manager',manager,'center',center,
  'labor_standard_cost',coalesce((select jsonb_object_agg(task_scope,costs) from labor_cost),'{}'::jsonb),
 'workify',jsonb_build_object('scope_counts',coalesce((select jsonb_object_agg(c.task_scope,c.rows) from scope_counts c where c.source='workify'),'{}'::jsonb),
 'scoped_summary',coalesce((select jsonb_agg(to_jsonb(ss)-'source' order by ss.article,ss.unit) from scoped_summary ss where ss.source='workify'),'[]'::jsonb),
 'count',(select count(*) from wf),'orders',(select count(distinct reference) from wf where performed),'performed',(select count(*) from wf where performed),'unverified',(select count(*) from wf where not verified),'summary',coalesce((select jsonb_agg(to_jsonb(t) order by article,unit) from wt t),'[]'::jsonb),'rows',coalesce((select jsonb_agg(to_jsonb(t) order by date,reference,row_number) from (select * from wf order by date,reference,row_number limit 5000)t),'[]'::jsonb)),
 'time',jsonb_build_object('scope_counts',coalesce((select jsonb_object_agg(c.task_scope,c.rows) from scope_counts c where c.source='time'),'{}'::jsonb),
 'scoped_summary',coalesce((select jsonb_agg(to_jsonb(ss)-'source' order by ss.article,ss.unit) from scoped_summary ss where ss.source='time'),'[]'::jsonb),
 'count',(select count(*) from tr),'hours',(select coalesce(sum(quantity),0) from tr),'snapshot',(select to_jsonb(tb) from tb),'summary',coalesce((select jsonb_agg(to_jsonb(t) order by article,code) from tt t),'[]'::jsonb),'rows',coalesce((select jsonb_agg(to_jsonb(t) order by date,reference,row_number) from (select * from tr order by date,reference,row_number limit 5000)t),'[]'::jsonb)),
 'next',jsonb_build_object('scope_counts',coalesce((select jsonb_object_agg(c.task_scope,c.rows) from scope_counts c where c.source='next'),'{}'::jsonb),
 'scoped_summary',coalesce((select jsonb_agg(to_jsonb(ss)-'source' order by ss.article,ss.unit) from scoped_summary ss where ss.source='next'),'[]'::jsonb),
 'excluded_transfers',(select count(*) from private.hub_next_resource_journal j join nb on nb.id=j.batch_id where j.tenant_id=p_tenant and j.project=p_number and upper(trim(coalesce(j.code,'')))='HY1007' and (p_from is null or j.performed_on>=p_from) and (p_to is null or j.performed_on<=p_to)),'count',(select count(*) from nr),'snapshot',(select to_jsonb(nb) from nb),'summary',coalesce((select jsonb_agg(to_jsonb(t) order by article,unit) from nt t),'[]'::jsonb),'rows',coalesce((select jsonb_agg(to_jsonb(t) order by date,reference,source_row) from (select * from nr order by date,reference,source_row limit 5000)t),'[]'::jsonb))) into result;
 return result;
end $function$
;
