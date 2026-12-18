-- Monthly Mark & Bygg report, read-only and tenant scoped.
create function private.hub_mark_bygg_monthly(p_tenant uuid,p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare result jsonb;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant,'kpi.manage') then
   raise exception 'Behörighet för KPI-administration krävs.' using errcode='42501';
 end if;
 if p_month is null or extract(day from p_month)<>1 or p_month<date '2025-01-01'
    or p_month>date_trunc('month',now() at time zone 'Europe/Stockholm')::date then
   raise exception 'Ogiltig månad.' using errcode='22023';
 end if;
 if not exists(select 1 from private.hub_kpi_report_state where tenant_id=p_tenant and active_generation is not null) then
   raise exception 'Publicerat rapportunderlag saknas.';
 end if;
 
with workify_rows as materialized (
 select f.fact_id,f.occurred_on, nullif(btrim(f.original->>'Ordernummer'),'') as order_no,
   nullif(btrim(f.original->>'Littranummer'),'') as project,
   nullif(btrim(f.original->>'Kundnamn'),'') as customer,
   case when nullif(btrim(f.original->>'Platser'),'') !~* '^https?://' then nullif(btrim(f.original->>'Platser'),'') end as address_candidate,
   case when replace(btrim(f.original->>'Kvantitet'),',','.') ~ '^-?[0-9]+(\.[0-9]+)?$'
      and lower(btrim(f.original->>'Enhet')) in ('ton','t','kg') then
       replace(btrim(f.original->>'Kvantitet'),',','.')::numeric *
       case when lower(btrim(f.original->>'Enhet'))='kg' then 0.001 else 1 end end as tonnes
 from private.hub_kpi_prepared_facts f
 join private.hub_kpi_report_state s on s.tenant_id=f.tenant_id and s.active_generation=f.generation_id
 where f.tenant_id=p_tenant and f.kind='revenue' and f.source='Workify'
 and (btrim(f.original->>'Artikelnamn') ilike 'MB%' or btrim(f.original->>'Artikelnummer') ilike 'MB%')
 and f.occurred_on>=p_month and f.occurred_on<(p_month+interval '1 month')::date
 and not coalesce((f.original->>'_humla_excluded_from_kpi')::boolean,false)
), weigh_rows as materialized (
 select e.id,e.ticket_number,(e.occurred_at at time zone 'Europe/Stockholm')::date as day,
        nullif(btrim(e.order_reference),'') as order_no,e.net_weight_kg/1000 as tonnes,
        nullif(btrim(a.origin),'') as origin,coalesce(a.status,'pending') as origin_status
 from public.hub_weighing_events e
 left join private.hub_sortergard_addresses a on a.tenant_id=e.tenant_id and a.event_id=e.id
 where e.tenant_id=p_tenant and e.source_system='elleholms_sortergard_excel'
 and e.facility_external_id='elleholms_sortergard' and e.material_code='F32'
 and e.direction='out' and e.weight_unit='kg' and e.net_weight_kg>0
 and e.measurement_status in ('observed','verified','corrected')
 and e.occurred_at>=p_month::timestamp at time zone 'Europe/Stockholm'
 and e.occurred_at<(p_month+interval '1 month')::timestamp at time zone 'Europe/Stockholm'
), w as (
 select coalesce('order:'||order_no,'workify:'||fact_id) as row_key, min(order_no) as order_no,
 min(occurred_on) as first_day,max(occurred_on) as last_day,
 sum(tonnes) as tonnes,bool_or(tonnes is null or tonnes<=0) as review_quantity,
 string_agg(distinct project,'; ' order by project) as project,
 string_agg(distinct customer,'; ' order by customer) as customer,
 string_agg(distinct address_candidate,'; ' order by address_candidate) as address_candidate,
 count(distinct project) as projects
 from workify_rows group by 1
), f as (
 select coalesce('order:'||order_no,'flintab:'||id::text) as row_key,min(order_no) as order_no,
 min(day) as first_day,max(day) as last_day,sum(tonnes) as tonnes,
 string_agg(ticket_number,', ' order by ticket_number) as tickets,
 string_agg(distinct origin,'; ' order by origin) as origin,
 bool_and(origin_status='verified' and origin is not null) as verified_origin
 from weigh_rows group by 1
), reconciled as (
 select coalesce(w.row_key,f.row_key) as id,coalesce(w.order_no,f.order_no) as order_no,
 least(w.first_day,f.first_day) as first_day,greatest(w.last_day,f.last_day) as last_day,
 w.project,w.customer,w.address_candidate,f.origin,f.tickets,
 coalesce(f.verified_origin,false) as verified_origin,
 w.tonnes as workify_tonnes,f.tonnes as flintab_tonnes,
 case when w.row_key is not null and f.row_key is not null then 'Workify + Flintab'
      when w.row_key is not null then 'Workify' else 'Flintab' end as source,
 case when coalesce(w.review_quantity,false) then 'Ogiltig mängd eller kredit'
      when w.row_key is not null and f.row_key is not null and abs(w.tonnes-f.tonnes)>0.001 then 'Mängdavvikelse'
      else null end as quantity_issue,
 case when coalesce(w.review_quantity,false) or (w.row_key is not null and f.row_key is not null and abs(w.tonnes-f.tonnes)>0.001) then null
      else coalesce(f.tonnes,w.tonnes) end as payable_tonnes,
 case when f.row_key is not null then 'Sortergården'
 when w.row_key is not null then 'Direktleverans (Workify)' end as flow
 from w full join f using(row_key)
)
select jsonb_build_object('month',p_month,'rate',11,
 'tonnes',coalesce(sum(payable_tonnes),0),'amount',round(coalesce(sum(payable_tonnes),0)*11,2),
 'reviewCount',count(*) filter(where quantity_issue is not null),
 'originReviewCount',count(*) filter(where not verified_origin),
 'rows',coalesce(jsonb_agg(to_jsonb(reconciled) order by first_day,id),'[]'::jsonb))
into result from reconciled;
 return result;
end
$fn$;
revoke all on function private.hub_mark_bygg_monthly(uuid,date) from public,anon;
grant execute on function private.hub_mark_bygg_monthly(uuid,date) to authenticated;
create function public.hub_mark_bygg_monthly(p_tenant uuid,p_month date)
returns jsonb language sql stable set search_path='' as $fn$
 select private.hub_mark_bygg_monthly(p_tenant,p_month)
$fn$;
revoke all on function public.hub_mark_bygg_monthly(uuid,date) from public,anon;
grant execute on function public.hub_mark_bygg_monthly(uuid,date) to authenticated;
