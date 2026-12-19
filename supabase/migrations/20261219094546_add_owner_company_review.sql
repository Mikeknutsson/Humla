create or replace function public.hub_kpi_company_review_v1(
 p_tenant_id uuid, p_from date, p_to date, p_previous_from date, p_previous_to date
) returns jsonb
language plpgsql stable security definer
set search_path = ''
set jit = 'off'
set statement_timeout = '15s'
as $function$
declare
 generation uuid;
 synced timestamptz;
 result jsonb;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.read')
 or not exists(select 1 from public.hub_tenant_members
  where tenant_id=p_tenant_id and user_id=auth.uid() and status='active' and role='owner') then
  raise exception 'Behörighet till VD-vyn saknas' using errcode='42501';
 end if;
 if p_from is null or p_to is null or p_previous_from is null or p_previous_to is null
 or p_to not between p_from and p_from+365
 or p_previous_to not between p_previous_from and p_previous_from+365
 or p_previous_to>=p_from then
  raise exception 'Ogiltig rapportperiod' using errcode='22023';
 end if;
 select active_generation,synced_at into generation,synced
 from private.hub_kpi_report_state where tenant_id=p_tenant_id;
 if generation is null then raise exception 'Publicerat KPI-underlag saknas' using errcode='55000'; end if;

 with scopes(period,date_from,date_to) as (
  values ('current',p_from,p_to),('previous',p_previous_from,p_previous_to)
 ), grouped as (
  select s.period,case when grouping(center.code)=1 then 'total' else center.code end code,
   count(*) rows,
   round(coalesce(sum(f.amount) filter(where f.kind='revenue'),0),2) revenue,
   round(coalesce(sum(f.amount) filter(where f.kind='cost'),0),2) cost
  from scopes s
  join private.hub_kpi_report_facts_v1 f on f.tenant_id=p_tenant_id and f.generation_id=generation
   and f.occurred_on between s.date_from and s.date_to and f.kind in ('revenue','cost')
  cross join lateral (select coalesce(nullif(f.cost_center,''),'unclassified') code) center
  group by grouping sets ((s.period,center.code),(s.period))
 ), metrics as (
  select *,revenue-cost result,round(100*(revenue-cost)/nullif(revenue,0),2) margin
  from grouped
 )
 select jsonb_build_object(
  'generation',generation,'syncedAt',synced,'from',p_from,'to',p_to,
  'rows',coalesce(jsonb_agg(to_jsonb(metrics) order by period,code),'[]'::jsonb)
 ) into result from metrics;
 return result;
end;
$function$;
revoke all on function public.hub_kpi_company_review_v1(uuid,date,date,date,date) from public, anon, service_role;
grant execute on function public.hub_kpi_company_review_v1(uuid,date,date,date,date) to authenticated;
