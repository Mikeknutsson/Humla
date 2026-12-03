CREATE OR REPLACE FUNCTION public.hub_kpi_billing_balance_v1(p_tenant uuid, p_year integer, p_months integer[], p_filters jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '30s'
 SET jit TO 'off'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare generation uuid;revision integer;months integer[];centers text[];answer jsonb;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant,'kpi.read') then
  raise exception 'KPI access required' using errcode='42501';end if;
 months:=private.hub_kpi_month_scope_v1(p_year,p_months);
 if p_filters is null or jsonb_typeof(p_filters)<>'object' or length(p_filters::text)>2000
 or exists(select 1 from jsonb_object_keys(p_filters) k where k not in('cost_center','group','unit','vehicle','project','date_from','date_to','period_mode'))then
  raise exception 'Unsupported balance filter';end if;
 p_filters:=private.hub_kpi_ytd_filters_v1(p_year,p_filters);
 centers:=string_to_array(nullif(trim(p_filters->>'cost_center'),''),',');
 select active_generation,correction_revision into generation,revision
 from private.hub_kpi_report_state where tenant_id=p_tenant;
 if generation is null then raise exception 'Prepared report required';end if;
 with dates as materialized(
  select d::date date from generate_series(make_date(p_year,9,1),make_date(p_year+1,8,31),interval '1 day')d
  where extract(month from d)::integer=any(months)
 and(not(p_filters?'date_from')or d::date>=(p_filters->>'date_from')::date)
 and(not(p_filters?'date_to')or d::date<=(p_filters->>'date_to')::date)
 ),facts as materialized(
  select f.fact_id,f.kind,f.amount,f.occurred_on,
   case when f.kind='revenue' then f.original->>'Orderstatus'='Invoiced' else false end invoiced,
   case when f.kind='revenue' then (f.display_original#>>'{_humla_invoice,invoice_date}')::date end invoice_date,
   case when f.kind='cost' then f.account is distinct from '7010' and not private.hub_ps_own_tank_source_v1(f.original,f.account) else false end cost_eligible,
   case when kind='revenue' then (coalesce(f.display_original#>>'{_humla_invoice,customer_name}','') ~* '^elleholms[[:space:]]+maskin'
     or trim(coalesce(f.original->>'Kundnamn','')) ~* '^elleholms[[:space:]]+maskin')
    else coalesce(original->>'Leverantör','') ~* '^elleholms[[:space:]]+maskin'
     or coalesce(original->>'Verifikation nr','') ~ '^(AO[.]|ARB[.]|NEXT[.](AO|ARB))' end internal,
   case when kind='revenue' then nullif(trim(f.display_original#>>'{_humla_invoice,customer_name}'),'')
    else nullif(trim(original->>'Leverantör'),'') end party
  from private.hub_kpi_report_facts_v1 f where f.tenant_id=p_tenant and f.generation_id=generation
   and ((f.source='Workify' and f.kind='revenue') or (f.source='NEXT' and f.kind='cost'))
   and (f.occurred_on between (select min(date) from dates) and (select max(date) from dates)
    or (f.kind='revenue' and f.display_original#>>'{_humla_invoice,invoice_date}'
     between (select min(date)::text from dates) and (select max(date)::text from dates)))
   and (centers is null or coalesce(nullif(f.cost_center,''),'unclassified')=any(centers))
   and (not(p_filters?'group') or f.business_group=any(string_to_array(p_filters->>'group',',')))
   and (not(p_filters?'unit') or f.unit_id::text=p_filters->>'unit')
   and (not(p_filters?'vehicle') or f.vehicle=p_filters->>'vehicle')
   and (not(p_filters?'project') or f.project=p_filters->>'project')
 ),eligible as materialized(
  select *,case when kind='revenue' then invoice_date else occurred_on end balance_date
  from facts where not internal and party is not null
   and ((kind='revenue' and invoiced is true and invoice_date is not null)
    or (kind='cost' and cost_eligible))
 ),transfer_rows as materialized(
  select x.* from (
   select min(date) first_day,max(date) last_day
   from dates having centers is not null and count(*)>0
  ) bounds
  cross join lateral jsonb_to_recordset(
   public.hub_kpi_internal_transfers_v1(p_tenant,bounds.first_day,bounds.last_day,months)->'rows'
  ) x(source_key text,row_id text,occurred_on date,source_center text,receiver_center text,
      amount numeric,invoiced boolean,ready boolean,status text)
  join dates d on d.date=x.occurred_on
  where x.ready and x.invoiced and x.source_center is not null and x.receiver_center is not null
    and (x.source_center=any(centers))<>(x.receiver_center=any(centers))
    and (x.status in ('new','exported','posted') or (x.status='changed' and exists(
     select 1 from public.kpi_internal_transfer_ledger l where l.tenant_id=p_tenant and l.source_key=x.source_key
      and l.snapshot->>'source_center'=x.source_center and l.snapshot->>'receiver_center'=x.receiver_center
      and (l.snapshot->>'amount')::numeric=x.amount and l.snapshot->>'occurred_on'=x.occurred_on::text
    )))
    and exists(
     select 1 from private.hub_kpi_report_facts_v1 f
     where f.tenant_id=p_tenant and f.generation_id=generation and f.fact_id=x.row_id
      and f.source='Workify' and f.kind='revenue' and f.amount=x.amount
      and f.original->>'Orderstatus'='Invoiced'
      and (not(p_filters?'group') or f.business_group=any(string_to_array(p_filters->>'group',',')))
      and (not(p_filters?'unit') or f.unit_id::text=p_filters->>'unit')
      and (not(p_filters?'vehicle') or f.vehicle=p_filters->>'vehicle')
      and (not(p_filters?'project') or f.project=p_filters->>'project')
    )
 ),stena_settlements as materialized(
  -- Use the published Stena projection, which already replaces matching Workify revenue.
  select f.fact_id,f.amount,
   coalesce(p.payment_date,(date_trunc('month',f.occurred_on)+interval '1 month')::date-1+45) balance_date,
   p.payment_date is null estimated
  from private.hub_kpi_report_facts_v1 f
  left join private.hub_stena_invoice_refs i on i.tenant_id=f.tenant_id
   and i.file_hash=f.original#>>'{_humla_stena_portal,file_hash}'
   and i.booking=f.original#>>'{_humla_stena_portal,booking}'
  left join private.hub_stena_payout_dates p on p.tenant_id=i.tenant_id and p.invoice_number=i.invoice_number
  where f.tenant_id=p_tenant and f.generation_id=generation and f.source='Stena portal' and f.kind='revenue'
   and f.original#>>'{_humla_stena_portal,source_kind}'='settled'
   and (centers is null or coalesce(nullif(f.cost_center,''),'unclassified')=any(centers))
   and (not(p_filters?'group') or f.business_group=any(string_to_array(p_filters->>'group',',')))
   and (not(p_filters?'unit') or f.unit_id::text=p_filters->>'unit')
   and (not(p_filters?'vehicle') or f.vehicle=p_filters->>'vehicle')
   and (not(p_filters?'project') or f.project=p_filters->>'project')
 ),selected as materialized(
  select e.fact_id,e.kind,e.amount,e.balance_date,false is_transfer,false is_stena,false estimated from eligible e join dates d on d.date=e.balance_date
  union all
  select source_key,case when source_center=any(centers) then 'revenue' else 'cost' end,
   amount,occurred_on,true,false,false from transfer_rows
  union all
  select s.fact_id,'revenue',s.amount,s.balance_date,false,true,s.estimated
  from stena_settlements s join dates d on d.date=s.balance_date
 ),
 weekly as(
  select date_trunc('week',d.date)::date week_start,min(d.date) selected_from,max(d.date) selected_to,
   coalesce(sum(e.amount)filter(where e.kind='revenue'),0) invoiced,
   coalesce(sum(e.amount)filter(where e.kind='cost'),0) cost,count(e.fact_id) rows,
   coalesce(sum(e.amount)filter(where e.is_stena),0) stena_payout,
   coalesce(sum(e.amount)filter(where e.is_stena and e.estimated),0) stena_estimated
  from dates d left join selected e on e.balance_date=d.date group by 1
 ),running as(
  select *,invoiced-cost balance,sum(invoiced-cost)over(order by week_start) cumulative_balance,
   to_char(week_start,'IYYY-"V"IW') week from weekly
 ),totals as(
  select coalesce(sum(amount)filter(where kind='revenue'),0) invoiced,
   coalesce(sum(amount)filter(where kind='cost'),0) cost,count(*) rows,max(balance_date) latest_date from selected
 )select jsonb_build_object('generation',generation,'correction_revision',revision,
  'status',case when t.rows=0 then 'no_data' else 'ready' end,
  'invoiced',case when t.rows>0 then t.invoiced end,'cost',case when t.rows>0 then t.cost end,
  'balance',case when t.rows>0 then t.invoiced-t.cost end,'latest_date',t.latest_date,
  'gauge_position',case when t.rows>0 then greatest(0,least(100,50+50*(t.invoiced-t.cost)/greatest(abs(t.invoiced)+abs(t.cost),1))) end,
  'internal_included',true,'internal_invoiced',(select coalesce(sum(amount),0) from selected where is_transfer and kind='revenue'),
  'internal_cost',(select coalesce(sum(amount),0) from selected where is_transfer and kind='cost'),'currency','SEK','vat_included',false,
  'stena_payout',(select coalesce(sum(amount),0) from selected where is_stena),
  'stena_estimated',(select coalesce(sum(amount),0) from selected where is_stena and estimated),
  'stena_rows',(select count(*) from selected where is_stena),
  'stena_estimated_rows',(select count(*) from selected where is_stena and estimated),
  'weeks',(select jsonb_agg(to_jsonb(w)order by week_start)from running w),
  'pending_invoice',(select jsonb_build_object('rows',count(*),'amount',coalesce(sum(f.amount),0))
   from facts f join dates d on d.date=f.occurred_on where f.kind='revenue' and not f.internal and f.party is not null
    and (f.invoiced is not true or f.invoice_date is null)),
  'unknown_party',(select jsonb_build_object('rows',count(*),'amount',coalesce(sum(abs(f.amount)),0))
   from facts f join dates d on d.date=f.occurred_on where f.party is null),
  'basis','Extern fakturering från Workify följer fakturadatum och externa NeXT-kostnader följer bokföringsdatum. Fakturerade interna Workify-överföringar följer datum i överföringsunderlaget. Utföraren får intäkten och beställaren kostnaden. Överföringar inom urvalet kvittas. Stenas avräknade körningar följer sparat utbetalningsdatum eller beräknat datum, 45 dagar efter leveransmånadens slut. Belopp exklusive moms. Lön, intern tid, egentanksförbrukning och rader med okänd motpart räknas utanför balansen.') into answer from totals t;
 return answer;
end $function$;
revoke all on function public.hub_kpi_billing_balance_v1(uuid,integer,integer[],jsonb) from public, anon;
grant execute on function public.hub_kpi_billing_balance_v1(uuid,integer,integer[],jsonb) to authenticated;
