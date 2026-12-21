create function public.hub_settlement_pdf_row_evidence(
 p_tenant uuid,p_partner text,p_reference text,p_day date,p_registration text,p_invoice text
)
returns table(attachment_id uuid,filename text,line_count integer)
language plpgsql stable security definer set search_path=''
set statement_timeout='10s' as $$
begin
 if auth.uid() is null or public.hub_can_manage_transport(p_tenant) is not true then
  raise exception 'Transportadministration krävs' using errcode='42501';
 end if;

 return query
 with evidence as (
  select a.id,a.sha256,a.filename,a.received_at,count(*)::integer matches
  from public.hub_gmail_attachments a
  join private.hub_partner_settlement_lines l on l.tenant_id=a.tenant_id and l.sha256=a.sha256
  where a.tenant_id=p_tenant and a.status='stored' and a.filename ~* '[.]pdf$'
    and public.hub_partner_settlement_mail_kind(a.filename,a.subject)=p_partner
    and l.partner=p_partner and l.invoice=p_invoice and l.order_number=p_reference
    and l.transport_day=p_day and l.registration is not distinct from p_registration
  group by a.id,a.sha256,a.filename,a.received_at
  union all
  select a.id,a.sha256,a.filename,a.received_at,count(*)::integer matches
  from public.hub_gmail_attachments a join private.hub_stena_pdf_evidence e
   on e.tenant_id=a.tenant_id and e.sha256=a.sha256
  cross join lateral jsonb_to_recordset(e.lines) l(booking text,date date,registration text)
  where a.tenant_id=p_tenant and p_partner='stena' and a.status='stored' and a.filename ~ '^[0-9]{5,16}[.]pdf$'
    and a.subject ilike '%Stena Recycling%' and (p_invoice is null or a.filename = p_invoice||'.pdf')
    and e.processed_at is not null and e.error is null
    and l.booking=p_reference and l.date=p_day and l.registration=p_registration
  group by a.id,a.sha256,a.filename,a.received_at
 )
 select e.id,e.filename,e.matches from evidence e
 where (select count(distinct d.sha256) from evidence d)=1
 order by e.received_at desc,e.id limit 1;
end
$$;
revoke all on function public.hub_settlement_pdf_row_evidence(uuid,text,text,date,text,text) from public,anon;
grant execute on function public.hub_settlement_pdf_row_evidence(uuid,text,text,date,text,text) to authenticated;


create function public.hub_workify_weekly_article_comments(p_tenant uuid,p_partner text,p_stena_rows jsonb default null)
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
   where m.partner=p_partner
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
