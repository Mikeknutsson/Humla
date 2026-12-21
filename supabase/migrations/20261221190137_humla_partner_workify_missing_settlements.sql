create or replace function public.hub_partner_workify_missing_settlements_v1(p_tenant uuid,p_partner text)
returns jsonb language plpgsql stable security definer set search_path=''
set statement_timeout='20s' set jit=off as $$
declare active uuid; cutoff date:=(now() at time zone 'Europe/Stockholm')::date; result jsonb;
begin
 if auth.uid() is null or public.hub_can_manage_transport(p_tenant) is not true then
  raise exception 'Transportadministration krävs' using errcode='42501';
 end if;
 if p_partner is null or p_partner not in ('bjorklunds-grus','flexilast') then
  raise exception 'Ogiltig avräkningspartner' using errcode='22023';
 end if;
 select active_generation into active from private.hub_kpi_report_state where tenant_id=p_tenant;
 with coverage as materialized (
  select date_trunc('month',transport_day)::date period,min(transport_day) first_day,max(transport_day) last_day
  from private.hub_partner_settlement_lines where tenant_id=p_tenant and partner=p_partner group by 1
 ), comparison as materialized (
  select f.fact_id,bool_or(m.status='matched') matched
  from private.hub_partner_settlement_matches_v1(p_tenant,active) m
  cross join lateral unnest(m.fact_ids) f(fact_id) where m.partner=p_partner group by 1
 ), source as materialized (
  select f.occurred_on transport_day,f.vehicle registration,
   nullif(btrim(f.original->>'Ordernummer'),'') workify_order,nullif(btrim(f.original->>'ArtikelKommentar'),'') reference,
   coalesce((f.original#>>'{_humla_partner_settlement,before}')::numeric,f.amount) before_amount,c.matched
  from private.hub_kpi_prepared_facts f left join comparison c on c.fact_id=f.fact_id
  where f.tenant_id=p_tenant and f.generation_id=active and f.source='Workify' and f.kind='revenue'
   and f.occurred_on between cutoff-400 and cutoff
   and (f.display_original->>'_humla_excluded_from_kpi') is distinct from 'true'
   and case p_partner when 'bjorklunds-grus' then f.original->>'Kundnamn' ~* 'bj[öo]rklunds grus'
    else f.original->>'Kundnamn' ~* '^flexilast([[:space:]]|$)' end
 ), grouped as (
  select s.transport_day,s.registration,s.workify_order,s.reference,
   count(*) line_count,round(sum(s.before_amount),2) workify_amount,
   count(*) filter(where s.matched is true) matched_rows,
   count(*) filter(where s.matched is false) uncertain_rows
  from source s group by 1,2,3,4
 ), classified as (
  select g.transport_day,g.registration,g.workify_order,g.reference,g.line_count,g.workify_amount,
   c.first_day,c.last_day,
   case when c.last_day is null or g.transport_day not between c.first_day and c.last_day then 'outside'
        when g.uncertain_rows>0 or g.matched_rows>0 or coalesce(g.reference,'') !~ '[0-9]{5,}' or nullif(g.registration,'') is null or exists (
         select 1 from private.hub_partner_settlement_lines l
         where l.tenant_id=p_tenant and l.partner=p_partner
          and l.transport_day between g.transport_day-31 and g.transport_day+31
          and (l.order_number=any(regexp_split_to_array(g.reference,'[^0-9]+'))
           or (p_partner='flexilast' and l.invoice=any(regexp_split_to_array(g.reference,'[^0-9]+'))))
        ) then 'review'
        else 'missing' end status
  from grouped g left join coverage c on c.period=date_trunc('month',g.transport_day)::date
  where g.matched_rows<g.line_count
 )
 select jsonb_build_object('ready',active is not null,
  'rows',coalesce(jsonb_agg(to_jsonb(c) order by c.transport_day desc,c.workify_order,c.reference,c.registration),'[]'::jsonb))
 into result from classified c;
 return result;
end $$;
revoke all on function public.hub_partner_workify_missing_settlements_v1(uuid,text) from public,anon;
grant execute on function public.hub_partner_workify_missing_settlements_v1(uuid,text) to authenticated;
notify pgrst,'reload schema';
