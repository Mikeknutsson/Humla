CREATE OR REPLACE FUNCTION public.hub_kpi_internal_transfers_v1(p_tenant_id uuid, p_from date, p_to date, p_months integer[] DEFAULT NULL::integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET statement_timeout TO '45s'
 SET work_mem TO '64MB'
 SET jit TO 'off'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare result jsonb;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.read') then raise exception 'KPI access required'; end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'Invalid period'; end if;
 if p_months is not null and (cardinality(p_months)=0 or exists(select 1 from unnest(p_months) m where m<1 or m>12 or m is null)) then raise exception 'Invalid months';end if;
 with ledger as materialized(select * from public.kpi_internal_transfer_ledger where tenant_id=p_tenant_id),
 project_keys as materialized(
 select k.identity_value,count(distinct k.object_id) n,(array_agg(distinct k.object_id))[1] id
 from public.hub_identity_keys k join public.hub_objects o on o.id=k.object_id and o.tenant_id=k.tenant_id
 where k.tenant_id=p_tenant_id and lower(o.object_type)='project' and k.confidence=1 and k.identity_type='next_project_number'
 group by k.identity_value
 ), vehicle_keys as materialized (
 select k.object_id,k.identity_type,upper(trim(k.identity_value)) normalized_value
 from public.hub_identity_keys k join public.hub_objects o on o.id=k.object_id and o.tenant_id=k.tenant_id
 where k.tenant_id=p_tenant_id and lower(o.object_type)='vehicle' and k.confidence=1
 ), cost_scopes as materialized(select * from private.hub_material_approved_cost_scopes_v1(p_tenant_id)), classification as materialized (
 select * from public.kpi_project_classification_periods where tenant_id=p_tenant_id
 ), project_references as materialized (
  select k.identity_value,
   coalesce(case when count(distinct k.object_id)=1 then max(nullif(o.data->>'project_number','')) end,nullif(trim(k.identity_value),'')) reference
  from public.hub_identity_keys k join public.hub_objects o on o.id=k.object_id and o.tenant_id=k.tenant_id
  where k.tenant_id=p_tenant_id and k.object_type='Project' and k.identity_type='next_project_number' and k.confidence=1
  group by k.identity_value
 ), article_rules as materialized (
  select a.id,a.article_number,a.valid_from,a.valid_to,a.target_type,a.cost_center,
   coalesce(ref.reference,nullif(trim(a.project_reference),'')) project_reference,
   case when exists(select 1 from jsonb_array_elements(a.source_rows) e where trim(e->'values'->>'Namn') ilike 'Tippavgift%') then 'tipp_deponi' else a.revenue_category end revenue_category
  from public.kpi_workify_article_rules a
  left join project_references ref on ref.identity_value=trim(a.project_reference)
  where a.tenant_id=p_tenant_id and a.enabled
 ), unresolved_base as materialized (
  select x.*,coalesce(nullif(x.external_transaction_id,''),md5(jsonb_build_array(x.source_data->>'Ordernummer',x.source_data->>'Artikelnummer',x.occurred_on,upper(trim(x.source_data->>'RegNr')))::text)) legacy_key,
   coalesce(ref.reference,nullif(regexp_replace(trim(coalesce(nullif(x.source_data->>'Littranummer',''),x.source_data->>'Projekt')),'^(AO)?([^[:space:]]+).*$', '\2','i'),'')) receiver_reference
  from public.kpi_import_rows x left join project_references ref on ref.identity_value=nullif(regexp_replace(trim(coalesce(nullif(x.source_data->>'Littranummer',''),x.source_data->>'Projekt')),'^(AO)?([^[:space:]]+).*$', '\2','i'),'') where x.tenant_id=p_tenant_id and x.data_kind='revenue'
   and lower(trim(x.source_data->>'Kundnamn'))='elleholms maskin ab'
   and (
    x.occurred_on is not null and x.amount is not null and x.amount<>0
    and x.amount::text not in ('NaN','Infinity','-Infinity')
    and nullif(trim(x.source_data->>'Ordernummer'),'') is not null
    and private.hub_workify_financially_eligible_v1(x.is_valid,x.validation_errors)
    and not exists(select 1 from private.hub_workify_reconciliation_audit a where a.row_id=x.id and a.action='duplicate')
   )
   and x.occurred_on between p_from and p_to and (p_months is null or extract(month from x.occurred_on)::integer=any(p_months))
 ), raw_base as materialized (
 select x.*,coalesce(x.vehicle_object_id,case when sibling.n=1 then sibling.vehicle_id end) resolved_vehicle_id,
  label.normalized_value resolved_vehicle_label
 from unresolved_base x
 left join lateral(
  select count(distinct y.vehicle_object_id) n,(array_agg(distinct y.vehicle_object_id))[1] vehicle_id
  from unresolved_base y where x.vehicle_object_id is null
   and nullif(trim(x.source_data->>'RegNr'),'')is null and nullif(trim(x.source_data->>'Fordon'),'')is null
   and y.batch_id=x.batch_id and y.occurred_on=x.occurred_on
   and y.source_data->>'Ordernummer'=x.source_data->>'Ordernummer'
   and nullif(trim(y.source_data->>'Förare'),'')=nullif(trim(x.source_data->>'Förare'),'')
   and y.receiver_reference=x.receiver_reference
   and y.allocation->>'resolution'='confirmed_workify_name_fallback'
   and y.vehicle_object_id is not null
 )sibling on true
 left join lateral(
  select k.normalized_value from vehicle_keys k
  where k.object_id=coalesce(x.vehicle_object_id,case when sibling.n=1 then sibling.vehicle_id end)
  order by (k.identity_type='workify_vehicle_label'and k.normalized_value='LASTBIL')desc,
   (k.identity_type='registration_number')desc,k.normalized_value limit 1
 )label on nullif(trim(x.source_data->>'RegNr'),'')is null
 ), numbered as materialized (
  select x.*,row_number() over(partition by batch_id,legacy_key order by row_number,id) line_ordinal from raw_base x
 ), raw as materialized (
  select x.*,coalesce(old.source_key,nullif(x.external_transaction_id,''),'workify-line-v2:'||legacy_key||':'||line_ordinal) source_key,
   resolved_vehicle_id is null and nullif(trim(source_data->>'RegNr'),'') is null and nullif(trim(source_data->>'Fordon'),'') is null project_fallback
  from numbered x left join lateral(
   select l.source_key from ledger l where l.tenant_id=p_tenant_id
   and (l.snapshot->>'row_id'=x.id::text or (l.source_key=x.legacy_key
    and jsonb_build_array(l.snapshot->'amount',l.snapshot->'quantity',l.snapshot->>'comment',l.snapshot->>'littra')
     =jsonb_build_array(x.amount,x.quantity,x.source_data->>'ArtikelKommentar',x.source_data->>'Littranummer')))
   order by (l.snapshot->>'row_id'=x.id::text) desc limit 1
  )old on true
 ), source_centers as materialized (
 select x.occurred_on,x.vehicle_label,count(distinct c.cost_center) n,min(c.cost_center) code
 from (select distinct occurred_on,upper(trim(coalesce(resolved_vehicle_label,source_data->>'RegNr'))) vehicle_label from raw) x
 left join classification c on (x.vehicle_label=any(c.registrations) or (x.vehicle_label='LASTBIL' and c.project_reference='9009'))
 and c.valid_from<=x.occurred_on and (c.valid_to is null or c.valid_to>=x.occurred_on)
 group by x.occurred_on,x.vehicle_label
 ), linked as (
  select x.*,private.hub_workify_effective_source_v1(x.id,x.source_data)->>'Orderstatus' AS effective_order_status,count(*) over(partition by source_key) duplicate_count,
   ar.revenue_category category,
   case when ar.target_type='project' or ar.revenue_category='tipp_deponi' or project_fallback then 'project' else 'vehicle' end carrier_type,
   case when ar.target_type='project' or ar.revenue_category='tipp_deponi' or project_fallback then case when ai.n=1 then ai.id end else case when vi.n=1 then vi.id end end carrier_id,
   case when ar.target_type='project' or ar.revenue_category='tipp_deponi' then ar.project_reference else receiver_reference end carrier_reference,ac.name carrier_project_name,
   case when vi.n=1 then vi.id end vehicle_id,case when pi.n=1 then pi.id end receiver_id,
   case when ar.target_type='project' or ar.revenue_category='tipp_deponi' or project_fallback then coalesce(case when not project_fallback then ar.cost_center end,case when ac.n=1 then ac.code end) else coalesce(case when sc.n=1 then sc.code end,ar.cost_center) end source_center,coalesce(cost_scope.project_cost_center,case when rc.n=1 then rc.code else '10' end) receiver_center,
   (cost_scope.project_cost_center is null and rc.n<>1) receiver_defaulted,
   rc.name receiver_name
  from raw x
  left join lateral(select s.cost_center project_cost_center from cost_scopes s where s.project=x.receiver_reference and s.valid_from<=x.occurred_on order by s.valid_from desc limit 1)cost_scope on true
  left join lateral(select count(distinct k.object_id) n,(array_agg(distinct k.object_id))[1] id from vehicle_keys k where true
   and ((x.resolved_vehicle_id is not null and k.object_id=x.resolved_vehicle_id) or
   (x.resolved_vehicle_id is null and ((k.identity_type='registration_number' and k.normalized_value=upper(trim(coalesce(x.resolved_vehicle_label,x.source_data->>'RegNr')))) or (k.identity_type='workify_vehicle_label' and k.normalized_value=upper(trim(coalesce(x.resolved_vehicle_label,x.source_data->>'RegNr')))))))) vi on true
  left join project_keys pi on pi.identity_value=x.receiver_reference
  left join lateral(select a.target_type,a.project_reference,a.cost_center,a.revenue_category from article_rules a
   where a.article_number=x.source_data->>'Artikelnummer' and x.occurred_on>=a.valid_from and (a.valid_to is null or x.occurred_on<=a.valid_to)
   order by a.valid_from desc,a.id limit 1) ar on true
  left join project_keys ai on ai.identity_value=case when ar.target_type='project' or ar.revenue_category='tipp_deponi' then ar.project_reference else case when project_fallback then x.receiver_reference end end
  left join lateral(select count(distinct c.cost_center) n,min(c.cost_center) code,min(c.project_name) name from classification c
   where c.tenant_id=p_tenant_id and c.project_reference=case when ar.target_type='project' or ar.revenue_category='tipp_deponi' then ar.project_reference else case when project_fallback then x.receiver_reference end end
   and c.valid_from<=x.occurred_on and (c.valid_to is null or c.valid_to>=x.occurred_on)) ac on true
  left join source_centers sc on sc.occurred_on=x.occurred_on and sc.vehicle_label is not distinct from upper(trim(coalesce(x.resolved_vehicle_label,x.source_data->>'RegNr')))
  left join lateral(select count(distinct c.cost_center) n,min(c.cost_center) code,min(c.project_name) name from classification c
   where c.tenant_id=p_tenant_id and c.project_reference=x.receiver_reference
   and c.valid_from<=x.occurred_on and (c.valid_to is null or c.valid_to>=x.occurred_on)) rc on true
 ), prepared as (
  select source_key,jsonb_build_object('source_key',source_key,'row_id',id,'occurred_on',occurred_on,'order',source_data->>'Ordernummer',
   'littra',source_data->>'Littranummer','project',receiver_reference,'receiver_name',receiver_name,
   'vehicle',case when upper(trim(coalesce(resolved_vehicle_label,source_data->>'RegNr')))='LASTBIL' then 'Inhyrda lastbilar' else upper(trim(coalesce(resolved_vehicle_label,source_data->>'RegNr'))) end,'vehicle_id',vehicle_id,'receiver_id',receiver_id,
   'carrier_type',carrier_type,'carrier_id',carrier_id,'carrier_reference',case when carrier_type='project' then carrier_reference end,
   'carrier_name',case when carrier_type='project' then coalesce(carrier_project_name,carrier_reference) else case when upper(trim(coalesce(resolved_vehicle_label,source_data->>'RegNr')))='LASTBIL' then 'Inhyrda lastbilar' else upper(trim(coalesce(resolved_vehicle_label,source_data->>'RegNr'))) end end,
   'source_center',source_center,'receiver_center',receiver_center,'category',coalesce(category,'unclassified'),
   'amount',amount,'quantity',quantity,'unit',source_data->>'Enhet','article',source_data->>'Artikelnummer',
   'description',description,'comment',source_data->>'ArtikelKommentar','receipt_url',nullif(source_data->>'FilUrl',''),
   'line_ordinal',line_ordinal,'duplicate_count',duplicate_count,'invoiced',effective_order_status='Invoiced',
   'ready',(is_valid or (project_fallback and validation_errors<@'["Fordonsbeteckning saknar verifierad regnummerkoppling","Workify-artikeln ska till fordon: registreringsnummer behöver mappas"]'::jsonb)) and occurred_on is not null and amount is not null and carrier_id is not null
    and source_center is not null and receiver_center is not null and duplicate_count=1
    and effective_order_status='Invoiced' and category in ('transport','material','tipp_deponi'),
   'review_reason',concat_ws('; ',case when not is_valid and not(project_fallback and validation_errors<@'["Fordonsbeteckning saknar verifierad regnummerkoppling","Workify-artikeln ska till fordon: registreringsnummer behöver mappas"]'::jsonb) then 'Ogiltig importrad' end,
    case when carrier_id is null then case when carrier_type='project' then 'Intäktsbärande lagerplats/projekt saknas eller är tvetydigt' else 'Canonical fordonskoppling saknas/är tvetydig' end end,
    case when source_center is null then 'Utförande kostnadsställe saknas' end,
    case when duplicate_count>1 then 'Samma källrad finns i flera importer – behöver granskas' end,
    case when effective_order_status is distinct from 'Invoiced' then 'Inte fakturerad' end,
    case when category is null or category not in ('transport','material','tipp_deponi') then 'Artikelkategori behöver granskas' end,
    case when amount is null then 'Belopp saknas' end))
   || case when receiver_defaulted then jsonb_build_object('receiver_rule','Standardregel: 10 Entreprenad vid utebliven entydig KST-matchning') else '{}'::jsonb end
   || case when upper(trim(coalesce(resolved_vehicle_label,source_data->>'RegNr')))='LASTBIL' then jsonb_build_object('vehicle_reference',source_data->>'RegNr','vehicle_rule','Lastbil = Inhyrda lastbilar, bekräftad benämning') else '{}'::jsonb end payload
  from linked where amount<>0 and not(coalesce(category,'')='ignored' and coalesce(amount=0,false))
 ), revision_review as materialized (
  select distinct l.snapshot->>'order' order_number
  from ledger l join private.hub_workify_reconciliation_audit a on a.tenant_id=p_tenant_id and a.row_id::text=l.snapshot->>'row_id' and a.action='superseded_revision'
 ), finalized as (
  select p.payload||case when rv.order_number is not null then jsonb_build_object('revision_export_review',true,'review_reason',concat_ws('; ',nullif(p.payload->>'review_reason',''),'Tidigare export berörs av Workify-revision – kontrollera differensen innan ny omföring')) else '{}'::jsonb end||jsonb_build_object('export_id',l.export_id,'booking_reference',l.booking_reference,
   'status',case when rv.order_number is not null then 'changed' when l.source_key is null then case when (p.payload->>'ready')::boolean then 'new' else 'review' end
    when (p.payload - 'row_id' - 'line_ordinal') is distinct from (l.snapshot - 'row_id' - 'line_ordinal') then 'changed'
    when l.posted_at is not null then 'posted' else 'exported' end) payload from prepared p
  left join ledger l on l.tenant_id=p_tenant_id and l.source_key=p.source_key
  left join revision_review rv on rv.order_number=p.payload->>'order'
 ) select jsonb_build_object('rows',coalesce(jsonb_agg(payload order by payload->>'occurred_on',payload->>'order'),'[]'::jsonb),'count',count(*)) into result from finalized;
 if (result->>'count')::integer>10000 then raise exception 'Select a smaller period; no rows truncated';end if;
 return result;
end $function$;

CREATE OR REPLACE FUNCTION public.hub_kpi_internal_economy_export_v1(p_tenant_id uuid, p_from date, p_to date, p_months integer[] DEFAULT NULL::integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
 SET statement_timeout TO '45s'
AS $function$
declare raw jsonb;summary jsonb;source_rows jsonb;prices jsonb;export_rows jsonb;result jsonb;generation uuid;
begin
 if auth.uid()is null or not public.hub_has_permission(p_tenant_id,'kpi.read')then raise exception 'KPI access required'using errcode='42501';end if;
 raw:=public.hub_kpi_internal_transfers_v1(p_tenant_id,p_from,p_to,p_months);
 summary:=private.hub_internal_center_summary_engine_v2(raw->'rows');
 select coalesce(jsonb_agg(r),'[]')into source_rows from jsonb_array_elements(summary->'transfers')t cross join lateral jsonb_array_elements(t->'rows')r;
 prices:=public.hub_kpi_internal_purchase_costs_v1(p_tenant_id,array(select(r->>'row_id')::uuid from jsonb_array_elements(source_rows)r where r->>'category'='material'));
 select active_generation into generation from private.hub_kpi_report_state where tenant_id=p_tenant_id;
 with source as materialized(
  select r,private.hub_workify_effective_source_v1(x.id,x.source_data) source_data,
   case when coalesce(nullif(x.source_data->>'Kvantitet',''),'')~'^-?[0-9 ]+([.,][0-9]+)?$'
    then replace(replace(x.source_data->>'Kvantitet',' ',''),',','.')::numeric else x.quantity end quantity
  from jsonb_array_elements(source_rows)r join public.kpi_import_rows x on x.id=(r->>'row_id')::uuid and x.tenant_id=p_tenant_id
 ), published as materialized(
  select coalesce(a.canonical_row_id::text,f.original->>'_humla_workify_source_row_id',split_part(f.fact_id,':',1))source_row,
   f.category,f.amount,f.original->'_humla_material_separation'split
  from private.hub_kpi_prepared_facts f
  left join private.hub_workify_reconciliation_audit a on a.tenant_id=f.tenant_id and a.row_id=coalesce(nullif(f.original->>'_humla_workify_source_row_id',''),split_part(f.fact_id,':',1))::uuid and a.action='duplicate'
  where f.tenant_id=p_tenant_id and f.generation_id=generation and f.source='Workify'and f.kind='revenue'
   and f.occurred_on between p_from and p_to and f.original#>>'{_humla_material_separation,method}'='purchase_price_transport_remainder'
 ), bundles as(
  select source_row,sum(amount)filter(where category='transport')transport,
   (array_agg(split->'purchase')filter(where category='material'))[1]purchase,
   count(*)filter(where category='material')material_rows,count(*)filter(where category='transport')transport_rows
  from published group by source_row
 )select coalesce(jsonb_agg(s.r||jsonb_build_object(
  'quantity',s.quantity,'customer',s.source_data->>'Kundnamn','title',s.source_data->>'Rubrik',
  'order_status',s.source_data->>'Orderstatus','object_number',s.source_data->>'Objektnummer','driver',s.source_data->>'Förare',
  'description',coalesce(nullif(s.source_data->>'Artikelnamn',''),s.r->>'description'),
  'bundle',coalesce(b.material_rows=1 and b.transport_rows=1,false),'bundle_transport',b.transport,
  'bundle_unresolved',coalesce(s.source_data->>'Artikelnamn','')ilike'%inkl%transport%'and b.source_row is null,
  'purchase',coalesce(b.purchase,prices->(s.r->>'row_id'),'{}'::jsonb))),'[]')into source_rows
 from source s left join bundles b on b.source_row=s.r->>'row_id';
 export_rows:=private.hub_internal_economy_rows_v1(source_rows);
 with items as materialized(select r,(r->>'amount')::numeric amount from jsonb_array_elements(export_rows)r),
 totals as(select count(*)rows,count(*)filter(where amount is null)missing_rows,
  count(*)filter(where(r->>'estimated')::boolean)estimated_rows,
  count(*)filter(where(r->>'preliminary')::boolean)preliminary_rows,
  coalesce(sum(amount),0)priced_amount,coalesce(sum((r->>'debit_amount')::numeric),0)debit_amount,
  coalesce(sum((r->>'discount_amount')::numeric),0)discount_amount,
  case when count(*)filter(where amount is null)=0 then coalesce(sum(amount),0)end total from items),
 centers as(select r->>'to_center'center,
  case when count(*)filter(where amount is null)=0 then coalesce(sum(amount),0)end total,
  coalesce(sum(amount),0)priced_amount,coalesce(sum((r->>'debit_amount')::numeric),0)debit_amount,
  coalesce(sum((r->>'discount_amount')::numeric),0)discount_amount,count(*)rows,count(*)filter(where amount is null)missing_rows,
  case when count(*)filter(where r->>'category'='material'and amount is null)=0 then coalesce(sum(amount)filter(where r->>'category'='material'),0)end material,
  coalesce(sum(amount)filter(where r->>'category'='transport'),0)transport,
  coalesce(sum(amount)filter(where r->>'category'='tipp_deponi'),0)tipp_deponi
  from items group by 1),
 projects as(select r->>'to_center'center,r->>'project'project,max(r->>'littra')name,
  case when count(*)filter(where amount is null)=0 then coalesce(sum(amount),0)end total,coalesce(sum(amount),0)priced_amount,
  count(*)rows,count(*)filter(where amount is null)missing_rows,
  case when count(*)filter(where r->>'category'='material'and amount is null)=0 then coalesce(sum(amount)filter(where r->>'category'='material'),0)end material,
  coalesce(sum(amount)filter(where r->>'category'='transport'),0)transport,
  coalesce(sum(amount)filter(where r->>'category'='tipp_deponi'),0)tipp_deponi
  from items group by 1,2)
 select jsonb_build_object('version',1,'period',jsonb_build_object('from',p_from,'to',p_to,'months',p_months),
  'created_at',now(),'generation',generation,'rows',export_rows,'totals',to_jsonb(t),
  'centers',coalesce((select jsonb_agg(to_jsonb(c)order by center)from centers c),'[]'),
  'projects',coalesce((select jsonb_agg(to_jsonb(p)order by center,project)from projects p),'[]'),
  'reconciliation',summary-'transfers'-'unassignedItems'-'otherItems'-'conflicts',
  'exceptions',jsonb_build_object('unassigned',summary->'unassignedItems','other',summary->'otherItems','conflicts',summary->'conflicts'),
  'basis','Överföring från KST 10 Entreprenad till KST 30 Transport och KST 20 Sortergården. Material värderas till Hubben-beräknad självkostnad utan materialpåslag, utom matjord som behåller fullt debiteringspris. Godkända överslagspriser märks preliminära. Transport värderas till fullt debiteringsbelopp. Tipp/deponi värderas till fullt debiteringsbelopp. Material inklusive transport följer publicerad Hub-uppdelning; transportdelen behåller fullt pris. Saknad uppdelning/prissättning visas öppet. Samtliga entydiga periodrader ingår oavsett exportstatus. Ingen bokföring, exportstatus eller KPI-intäkt ändras.')into result from totals t;
 return result;
end$function$;

CREATE OR REPLACE FUNCTION private.hub_kpi_internal_transfer_action_v1(p_tenant_id uuid, p_action text, p_from date, p_to date, p_months integer[], p_keys text[], p_export_id uuid, p_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare report jsonb; picked jsonb; export_id uuid; expected integer;affected integer;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.manage') then raise exception 'KPI manage required';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text||':internal-transfers',0));
 perform pg_advisory_xact_lock(hashtextextended('workify-file-import:'||p_tenant_id::text,0));
 if p_action='export' then
  expected=cardinality(p_keys);
  if expected is null or expected<1 or expected>2000 or expected<>(select count(distinct k) from unnest(p_keys) k) then raise exception 'Select 1–2000 unique rows';end if;
  report=public.hub_kpi_internal_transfers_v1(p_tenant_id,p_from,p_to,p_months);
  select jsonb_agg(r - 'export_id' - 'booking_reference' - 'status') into picked from jsonb_array_elements(report->'rows') r
   where r->>'source_key'=any(p_keys) and r->>'status'='new' and (r->>'ready')::boolean;
  if coalesce(jsonb_array_length(picked),0)<>expected then raise exception 'Selection changed, is incomplete, duplicated or already exported; refresh';end if;
  export_id=gen_random_uuid();
  insert into public.kpi_internal_transfer_ledger(tenant_id,source_key,export_id,snapshot,exported_by)
   select p_tenant_id,r->>'source_key',export_id,r,auth.uid() from jsonb_array_elements(picked) r;
  return jsonb_build_object('export_id',export_id,'rows',picked);
 elsif p_action='posted' then
  if p_export_id is null or length(trim(coalesce(p_reference,'')))<1 or length(p_reference)>200 then raise exception 'Booking reference required';end if;
  -- Never turn a download into a bookkeeping claim automatically.
  update public.kpi_internal_transfer_ledger set posted_at=now(),posted_by=auth.uid(),booking_reference=trim(p_reference)
   where tenant_id=p_tenant_id and kpi_internal_transfer_ledger.export_id=p_export_id and posted_at is null;
  get diagnostics affected=row_count;
  if affected=0 then raise exception 'Export not found or already posted';end if;
  return jsonb_build_object('posted_rows',affected);
 end if;
 raise exception 'Invalid action';
end $function$;
create or replace function public.hub_kpi_internal_revision_reconciliation_v1(p_tenant_id uuid,p_from date,p_to date,p_months integer[] default null)
returns jsonb language plpgsql stable set search_path='' set statement_timeout='45s' set jit='off'
as $fn$
declare base jsonb; result jsonb;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.read') then raise exception 'KPI access required' using errcode='42501';end if;
 base:=public.hub_kpi_internal_transfers_v1(p_tenant_id,p_from,p_to,p_months);
 with historic as materialized (
 select l.*,l.snapshot->>'order' order_number
 from public.kpi_internal_transfer_ledger l where l.tenant_id=p_tenant_id
 and (l.snapshot->>'occurred_on')::date between p_from and p_to
 and (p_months is null or extract(month from (l.snapshot->>'occurred_on')::date)::integer=any(p_months))
 ), affected as (
 select distinct h.order_number from historic h join private.hub_workify_reconciliation_audit a on a.tenant_id=p_tenant_id and a.row_id::text=h.snapshot->>'row_id' and a.action='superseded_revision'
 ), previous as (
 select h.order_number,count(*) exported_rows, count(*) filter(where h.posted_at is not null) posted_rows,
 sum((h.snapshot->>'amount')::numeric) exported_gross,
 coalesce(sum((h.snapshot->>'amount')::numeric)filter(where h.posted_at is not null),0) posted_gross,
 jsonb_agg(jsonb_build_object('row_id',h.snapshot->>'row_id','article',h.snapshot->>'article','date',h.snapshot->>'occurred_on','gross',h.snapshot->'amount','export_id',h.export_id,'posted_at',h.posted_at,'booking_reference',h.booking_reference,'source_center',h.snapshot->>'source_center','receiver_center',h.snapshot->>'receiver_center') order by h.snapshot->>'occurred_on') previous_rows
 from historic h join affected a using(order_number) group by h.order_number
 ), current_rows as (
 select r->>'order' order_number,count(*) n,sum((r->>'amount')::numeric) gross,
 jsonb_agg(r order by r->>'occurred_on',r->>'article') details
 from jsonb_array_elements(base->'rows')r join affected a on a.order_number=r->>'order' group by 1
 ) select jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('current_gross',coalesce(c.gross,0),'current_rows',coalesce(c.n,0),'gross_difference_vs_exported',coalesce(c.gross,0)-p.exported_gross,'gross_difference_vs_posted',coalesce(c.gross,0)-p.posted_gross,'current_details',coalesce(c.details,'[]'::jsonb),'booking_ready',false,'reason','Historiska exporter innehåller debiterat bruttobelopp; självkostnad och faktisk bokföring måste stämmas av före differensbokning.') order by p.order_number),'[]'),'count',count(*)) into result
 from previous p left join current_rows c using(order_number);
 return result;
end $fn$;
revoke all on function public.hub_kpi_internal_revision_reconciliation_v1(uuid,date,date,integer[]) from public,anon;
grant execute on function public.hub_kpi_internal_revision_reconciliation_v1(uuid,date,date,integer[]) to authenticated;

