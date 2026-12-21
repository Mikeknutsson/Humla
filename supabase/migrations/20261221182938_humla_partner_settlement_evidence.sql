create table private.hub_partner_settlement_lines (
 tenant_id uuid not null references public.hub_tenants(id),
 sha256 text not null,
 partner text not null check (partner in ('bjorklunds-grus','flexilast')),
 invoice text not null,
 line_number integer not null,
 order_number text not null,
 transport_day date not null,
 registration text,
 description text not null,
 gross_ore bigint not null,
 net_ore bigint not null,
 primary key(tenant_id,sha256,line_number)
);
create index hub_partner_settlement_date_idx on private.hub_partner_settlement_lines(tenant_id,partner,transport_day);
revoke all on private.hub_partner_settlement_lines from public,anon,authenticated;

create or replace function private.hub_partner_settlement_matches_v1(t uuid,g uuid)
returns table(partner text,invoice text,order_number text,transport_day date,registration text,
 gross_ore bigint,net_ore bigint,status text,fact_ids text[],workify_orders text[],workify_amount numeric,published_amount numeric)
language sql stable set search_path='' as $$
 with lines as materialized (
  select l.partner,l.invoice,l.order_number,l.transport_day,l.registration,sum(l.gross_ore)::bigint gross_ore,sum(l.net_ore)::bigint net_ore,
   count(distinct l.sha256) versions
  from private.hub_partner_settlement_lines l where l.tenant_id=t
  group by 1,2,3,4,5
 ), workify as materialized (
  select f.fact_id,f.occurred_on,upper(regexp_replace(coalesce(f.vehicle,''),'[^A-Za-z0-9]','','g')) registration,
   case when f.original->>'Kundnamn' ~* 'bj[öo]rklunds grus' then 'bjorklunds-grus'
     when f.original->>'Kundnamn' ~* '^flexilast([[:space:]]|$)' then 'flexilast' end partner,
   btrim(f.original->>'ArtikelKommentar') reference,btrim(f.original->>'Ordernummer') workify_order,f.amount,
   coalesce((f.original#>>'{_humla_partner_settlement,before}')::numeric,f.amount) before_amount
  from private.hub_kpi_prepared_facts f
  where f.tenant_id=t and f.generation_id=g and f.source='Workify' and f.kind='revenue'
   and f.occurred_on between (select min(l.transport_day) from lines l) and (select max(l.transport_day) from lines l)
   and (f.display_original->>'_humla_excluded_from_kpi') is distinct from 'true'
   and f.original->>'Kundnamn' ~* 'bj[öo]rklunds grus|^flexilast([[:space:]]|$)'
 ), candidates as materialized (
  select l.*, w.fact_id,w.workify_order,w.amount,w.before_amount,
   count(*) over (partition by w.fact_id) uses
  from lines l left join workify w on w.partner=l.partner and w.occurred_on=l.transport_day and w.registration=l.registration
   and (w.reference=l.order_number or (l.partner='flexilast' and w.reference=l.invoice))
 )
 select c.partner,c.invoice,c.order_number,c.transport_day,c.registration,c.gross_ore,c.net_ore,
  case when c.versions<>1 or bool_or(c.uses>1 and c.fact_id is not null) then 'ambiguous'
   when count(c.fact_id)=0 then 'missing'
   when count(distinct nullif(c.workify_order,''))<>1 or bool_or(c.before_amount<=0) or c.net_ore<0 then 'ambiguous'
   else 'matched' end,
  array_agg(c.fact_id order by c.fact_id) filter(where c.fact_id is not null),
  array_agg(distinct c.workify_order) filter(where nullif(c.workify_order,'') is not null),
  sum(c.before_amount),sum(c.amount)
 from candidates c group by 1,2,3,4,5,6,7,c.versions
$$;
revoke all on function private.hub_partner_settlement_matches_v1(uuid,uuid) from public,anon,authenticated;

create or replace function private.hub_apply_partner_settlements_v1(t uuid,g uuid)
returns integer language plpgsql set search_path='' as $$
declare applied integer;
begin
 with matched as materialized (
  select * from private.hub_partner_settlement_matches_v1(t,g) where status='matched'
 ), parts as materialized (
  select m.partner,m.invoice,m.order_number,m.transport_day,m.registration,m.net_ore,f.fact_id,f.amount,
   row_number() over(partition by m.partner,m.invoice,m.order_number,m.transport_day,m.registration order by f.fact_id) seq,
   count(*) over(partition by m.partner,m.invoice,m.order_number,m.transport_day,m.registration) n,
   round(m.net_ore * f.amount / m.workify_amount)::bigint proposed
  from matched m join private.hub_kpi_prepared_facts f on f.tenant_id=t and f.generation_id=g and f.fact_id=any(m.fact_ids)
 ), amounts as (
  select p.*,case when seq<n then proposed
   else net_ore-coalesce(sum(proposed) over(partition by partner,invoice,order_number,transport_day,registration order by seq rows between unbounded preceding and 1 preceding),0) end corrected
  from parts p
 )
 update private.hub_kpi_prepared_facts f set amount=a.corrected/100.0,
  original=f.original||jsonb_build_object('_humla_partner_settlement',jsonb_build_object('before',f.amount,'partner',a.partner,'invoice',a.invoice,'order',a.order_number)),
  display_original=coalesce(f.display_original,'{}')||jsonb_build_object('_humla_partner_settlement',jsonb_build_object('before',f.amount,'partner',a.partner,'invoice',a.invoice,'order',a.order_number))
 from amounts a where f.tenant_id=t and f.generation_id=g and f.fact_id=a.fact_id and not f.original?'_humla_partner_settlement';
 get diagnostics applied=row_count;
 return applied;
end $$;
revoke all on function private.hub_apply_partner_settlements_v1(uuid,uuid) from public,anon,authenticated;

create or replace function public.hub_partner_settlement_comparison_v1(t uuid,p_partner text)
returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='20s' as $$
declare g uuid; value jsonb;
begin
 if auth.uid() is null or public.hub_can_manage_transport(t) is not true then
  raise exception 'Transportadministration krävs' using errcode='42501';
 end if;
 if p_partner is null or p_partner not in ('bjorklunds-grus','flexilast') then
  raise exception 'Ogiltig avräkningspartner' using errcode='22023';
 end if;
 select active_generation into g from private.hub_kpi_report_state where tenant_id=t;
 select coalesce(jsonb_agg(to_jsonb(m)-'fact_ids' order by m.transport_day desc,m.invoice,m.order_number),'[]')
 into value from private.hub_partner_settlement_matches_v1(t,g) m where m.partner=p_partner;
 return value;
end $$;
revoke all on function public.hub_partner_settlement_comparison_v1(uuid,text) from public,anon;
grant execute on function public.hub_partner_settlement_comparison_v1(uuid,text) to authenticated;
notify pgrst,'reload schema';
