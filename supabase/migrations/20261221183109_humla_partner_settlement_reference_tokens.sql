CREATE OR REPLACE FUNCTION private.hub_partner_settlement_matches_v1(t uuid, g uuid)
 RETURNS TABLE(partner text, invoice text, order_number text, transport_day date, registration text, gross_ore bigint, net_ore bigint, status text, fact_ids text[], workify_orders text[], workify_amount numeric, published_amount numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
   and (l.order_number=any(regexp_split_to_array(w.reference,'[^0-9]+')) or (l.partner='flexilast' and l.invoice=any(regexp_split_to_array(w.reference,'[^0-9]+'))))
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
$function$;
