create function private.hub_partner_weekly_workify_eligible(p_partner text,p_original jsonb)
returns boolean language sql immutable set search_path='' as $$
 select case p_partner
  when 'bjorklunds-grus' then lower(btrim(coalesce(p_original->>'Orderstatus',''))) not in ('invoiced','fakturerad')
  when 'flexilast' then lower(btrim(coalesce(p_original->>'Enhet',''))) in ('tim','timme','timmar','h')
  else false
 end
$$;
revoke all on function private.hub_partner_weekly_workify_eligible(text,jsonb) from public,anon,authenticated;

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
 with matches as materialized (
  select m.* from private.hub_partner_settlement_matches_v1(p_tenant,active) m where m.partner=p_partner
 ), comparison as materialized (
  select f.fact_id,bool_or(m.status='matched') matched
  from matches m cross join lateral unnest(m.fact_ids) f(fact_id) group by 1
 ), coverage as materialized (
  select date_trunc('month',l.transport_day)::date period,min(l.transport_day) first_day,max(l.transport_day) last_day
  from private.hub_partner_settlement_lines l
  where l.tenant_id=p_tenant and l.partner=p_partner
   and (p_partner='bjorklunds-grus' or exists (
    select 1 from matches m
    join private.hub_kpi_prepared_facts f on f.tenant_id=p_tenant and f.generation_id=active and f.fact_id=any(m.fact_ids)
    where m.invoice=l.invoice and m.status='matched' and private.hub_partner_weekly_workify_eligible(p_partner,f.original)
   ))
  group by 1
 ), settlement_vehicles as materialized (
  select distinct m.registration from matches m where m.status='matched' and m.registration is not null
 ), source as materialized (
  select f.occurred_on transport_day,f.vehicle registration,
   nullif(btrim(f.original->>'Ordernummer'),'') workify_order,nullif(btrim(f.original->>'ArtikelKommentar'),'') reference,
   coalesce((f.original#>>'{_humla_partner_settlement,before}')::numeric,f.amount) before_amount,c.matched
  from private.hub_kpi_prepared_facts f left join comparison c on c.fact_id=f.fact_id
  where f.tenant_id=p_tenant and f.generation_id=active and f.source='Workify' and f.kind='revenue'
   and f.occurred_on between cutoff-400 and cutoff
   and (f.display_original->>'_humla_excluded_from_kpi') is distinct from 'true'
   and private.hub_partner_weekly_workify_eligible(p_partner,f.original)
   and (p_partner='flexilast' or upper(regexp_replace(coalesce(f.vehicle,''),'[^A-Za-z0-9]','','g'))='CXS239'
    or upper(regexp_replace(coalesce(f.vehicle,''),'[^A-Za-z0-9]','','g')) in (select registration from settlement_vehicles))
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


create or replace function private.hub_workify_weekly_partner_rows(t uuid, p_partner text)
returns table(id text,fingerprint text,day date,registration text,workify_order text,reference text,
 workify_amount numeric,settled_amount numeric,source_status text,invoice text,coverage text)
language sql stable set search_path='' as $$
 select 'w:'||md5(jsonb_build_array(r.transport_day,r.registration,r.workify_order,r.reference)::text),
  md5(to_jsonb(r)::text),r.transport_day,r.registration,r.workify_order,r.reference,
  r.workify_amount,null::numeric,r.status,null::text,
  case when r.first_day is not null then r.first_day||' – '||r.last_day end
 from jsonb_to_recordset(public.hub_partner_workify_missing_settlements_v1(t,p_partner)->'rows')
 as r(transport_day date,registration text,workify_order text,reference text,line_count integer,
      workify_amount numeric,first_day date,last_day date,status text)
 union all
 select 's:'||md5(jsonb_build_array(r.invoice,r.order_number,r.transport_day,r.registration)::text),
  md5(jsonb_build_array(r.invoice,r.order_number,r.transport_day,r.registration,
   case when scoped.line_count=cardinality(r.fact_ids) then r.workify_orders else scoped.workify_orders end,
   r.gross_ore,r.net_ore,case when scoped.line_count<cardinality(r.fact_ids) then 'ambiguous' else r.status end)::text),
  r.transport_day,r.registration,array_to_string(scoped.workify_orders,', '),r.order_number,
  scoped.workify_amount,r.net_ore/100.0,
  case when scoped.line_count<cardinality(r.fact_ids) then 'review'
   when r.status='matched' then 'matched' when r.status='missing' then 'no_workify' else 'review' end,
  r.invoice,null::text
 from private.hub_kpi_report_state s
 cross join lateral private.hub_partner_settlement_matches_v1(t,s.active_generation) r
 cross join lateral (
  select count(*) line_count,
   array_agg(distinct nullif(btrim(f.original->>'Ordernummer'),'')) filter(where nullif(btrim(f.original->>'Ordernummer'),'') is not null) workify_orders,
   sum(coalesce((f.original#>>'{_humla_partner_settlement,before}')::numeric,f.amount)) workify_amount
  from private.hub_kpi_prepared_facts f
  where f.tenant_id=t and f.generation_id=s.active_generation and f.fact_id=any(r.fact_ids)
   and private.hub_partner_weekly_workify_eligible(p_partner,f.original)
 ) scoped
 where s.tenant_id=t and r.partner=p_partner
  and (scoped.line_count>0 or (p_partner='bjorklunds-grus' and r.fact_ids is null))
$$;
revoke all on function private.hub_workify_weekly_partner_rows(uuid,text) from public,anon,authenticated;

create or replace function public.hub_workify_weekly_article_comments(p_tenant uuid,p_partner text,p_stena_rows jsonb default null)
returns jsonb language plpgsql stable security definer set search_path=''
set statement_timeout='15s' set jit=off as $$
declare active uuid; result jsonb;
begin
 if auth.uid() is null or public.hub_can_manage_transport(p_tenant) is not true then
  raise exception 'Transportadministration krävs' using errcode='42501';
 end if;
 if p_partner is null or p_partner not in ('stena','bjorklunds-grus','flexilast') then
  raise exception 'Ogiltig avräkningspartner' using errcode='22023';
 end if;
 select active_generation into active from private.hub_kpi_report_state where tenant_id=p_tenant;

 if p_partner='stena' then
  with requested as materialized (
   select distinct id,fallback_fact_id from jsonb_to_recordset(coalesce(p_stena_rows,'[]')) r(id text,fallback_fact_id text)
  ), projected as materialized (
   select case when cardinality(a.portal_ids)=1 then a.portal_ids[1]::text else 'workify:'||a.fact_id end id,
    a.before_fact#>>'{original,ArtikelKommentar}' comment
   from private.hub_stena_projection_audit_v1 a
   where a.tenant_id=p_tenant and a.generation_id=active and cardinality(a.portal_ids)>0
  ), candidates as (
   select r.id,p.comment from requested r join projected p using(id)
   union all
   select r.id,f.original->>'ArtikelKommentar' from requested r
   join private.hub_kpi_prepared_facts f
    on f.tenant_id=p_tenant and f.generation_id=active and f.fact_id in (r.fallback_fact_id,substr(r.id,9))
   where f.kind='revenue' and f.source='Workify'
    and f.original->>'Kundnamn' in ('Elleholms Maskin (STENA)','Stena Recycling AB')
  ), cleaned as (
   select id,nullif(btrim(comment),'') comment from candidates
  ), grouped as (
   select id,string_agg(distinct comment,E'\n' order by comment) comment from cleaned where comment is not null group by id
  )
  select coalesce(jsonb_object_agg(id,comment),'{}') into result from grouped;
 else
  with candidates as (
   select 's:'||md5(jsonb_build_array(m.invoice,m.order_number,m.transport_day,m.registration)::text) id,
    nullif(btrim(f.original->>'ArtikelKommentar'),'') comment
   from private.hub_partner_settlement_matches_v1(p_tenant,active) m
   cross join lateral unnest(m.fact_ids) x(fact_id)
   join private.hub_kpi_prepared_facts f on f.tenant_id=p_tenant and f.generation_id=active and f.fact_id=x.fact_id
   where m.partner=p_partner and private.hub_partner_weekly_workify_eligible(p_partner,f.original)
  ), grouped as (
   select id,string_agg(distinct comment,E'\n' order by comment) comment from candidates where comment is not null group by id
  )
  select coalesce(jsonb_object_agg(id,comment),'{}') into result from grouped;
 end if;
 return result;
end $$;
revoke all on function public.hub_workify_weekly_article_comments(uuid,text,jsonb) from public,anon;
grant execute on function public.hub_workify_weekly_article_comments(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
