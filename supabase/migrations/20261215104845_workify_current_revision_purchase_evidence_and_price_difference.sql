CREATE OR REPLACE FUNCTION public.hub_kpi_internal_purchase_costs_v1(p_tenant_id uuid, p_row_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.read') then raise exception 'KPI access required';end if;
 if cardinality(p_row_ids)>10000 then raise exception 'Too many rows';end if;
 WITH requested_orders AS MATERIALIZED (
 SELECT DISTINCT nullif(trim(source_data->>'Ordernummer'),'') order_number
 FROM public.kpi_import_rows
 WHERE tenant_id=p_tenant_id AND id=ANY(p_row_ids)
 AND data_kind='revenue' AND lower(trim(source_data->>'Kundnamn'))='elleholms maskin ab'
), order_rows AS MATERIALIZED (
 SELECT r.*, e.supplier_key order_receipt_supplier,e.read_status order_read_status,e.receipt_reference order_receipt_reference
 FROM public.kpi_import_rows r
 JOIN requested_orders o ON o.order_number=nullif(trim(r.source_data->>'Ordernummer'),'')
 LEFT JOIN private.hub_kpi_internal_receipt_reads e ON e.tenant_id=r.tenant_id AND e.receipt_url=nullif(r.source_data->>'FilUrl','')
 WHERE r.tenant_id=p_tenant_id AND r.data_kind='revenue'
 AND lower(trim(r.source_data->>'Kundnamn'))='elleholms maskin ab'
 AND not coalesce(r.validation_errors,'[]') ? 'Importen återtagen eller ersatt; ingår inte i beräkningar'
 AND not exists(select 1 from private.hub_workify_reconciliation_audit a where a.row_id=r.id and a.action in ('duplicate','superseded_revision'))
), order_receipts AS MATERIALIZED (
 SELECT nullif(trim(source_data->>'Ordernummer'),'') order_number,
 count(DISTINCT nullif(source_data->>'FilUrl','')) FILTER(WHERE order_read_status IS DISTINCT FROM 'not_receipt') receipt_count,
 array_agg(DISTINCT order_receipt_supplier) FILTER(WHERE order_read_status IN ('reviewed','ocr') AND order_receipt_supplier IS NOT NULL) suppliers,
 string_agg(DISTINCT order_receipt_reference,', ') FILTER(WHERE order_read_status IN ('reviewed','ocr') AND order_receipt_supplier IS NOT NULL) references
 FROM order_rows GROUP BY 1
), order_comments AS MATERIALIZED (
 SELECT nullif(trim(r.source_data->>'Ordernummer'),'') order_number,array_agg(DISTINCT s.supplier) suppliers
 FROM order_rows r CROSS JOIN LATERAL (VALUES
 ('KYLLINGE','kylinge|kyllinge|johanssons'),('SCHWEDEN_SPLITT','schweden|splitt'),('VAMBASA','vambåsa|vambasa'),
 ('ONNESTAD','önnestad|onnestad'),('OSSJO','össjö|ossjo'))s(supplier,pattern)
 WHERE coalesce(r.source_data->>'ArtikelKommentar','') ~* s.pattern GROUP BY 1
), raw as materialized(
 select r.*,case when coalesce(nullif(source_data->>'Kvantitet',''),'') ~ '^-?[0-9 ]+([.,][0-9]+)?$' then replace(replace(source_data->>'Kvantitet',' ',''),',','.')::numeric else quantity end effective_quantity,
 case when exists(select 1 from jsonb_array_elements(a.source_rows) e where trim(e->'values'->>'Namn') ilike 'Tippavgift%') then 'tipp_deponi' else a.revenue_category end category,
 (regexp_match(coalesce(r.source_data->>'Artikelnamn',r.description),'([0-9]+)[/-]([0-9]+)'))[1]||'-'||(regexp_match(coalesce(r.source_data->>'Artikelnamn',r.description),'([0-9]+)[/-]([0-9]+)'))[2] fraction,
 o.receipt_count order_receipt_count,o.suppliers order_receipt_suppliers,o.references order_receipt_references,c.suppliers order_comment_suppliers,
 e.supplier_key receipt_supplier,e.material_fractions,e.receipt_quantity,e.receipt_date,e.receipt_reference,e.read_status,e.note receipt_note,
 -- Explicit source comments are a preliminary source hint, never a verified receipt.
 case when coalesce(r.source_data->>'ArtikelKommentar','') ~* 'kylinge|kyllinge|johanssons' then 'KYLLINGE'
 when coalesce(r.source_data->>'ArtikelKommentar','') ~* 'schweden|splitt' then 'SCHWEDEN_SPLITT'
 when coalesce(r.source_data->>'ArtikelKommentar','') ~* 'vambåsa|vambasa' then 'VAMBASA'
 when coalesce(r.source_data->>'ArtikelKommentar','') ~* 'önnestad|onnestad' then 'ONNESTAD'
 when coalesce(r.source_data->>'ArtikelKommentar','') ~* 'össjö|ossjo' then 'OSSJO' end comment_supplier
 from public.kpi_import_rows r
 left join order_receipts o on o.order_number=nullif(trim(r.source_data->>'Ordernummer'),'')
 left join order_comments c on c.order_number=nullif(trim(r.source_data->>'Ordernummer'),'')
 left join private.hub_kpi_internal_receipt_reads e on e.tenant_id=r.tenant_id and e.receipt_url=nullif(r.source_data->>'FilUrl','')
 left join lateral(select a.revenue_category,a.source_rows from public.kpi_workify_article_rules a where a.tenant_id=r.tenant_id and a.enabled and a.article_number=private.hub_workify_article_code_v1(r.tenant_id,r.source_data) and a.valid_from<=r.occurred_on and (a.valid_to is null or a.valid_to>=r.occurred_on) order by a.valid_from desc,a.id limit 1)a on true
 where r.tenant_id=p_tenant_id and r.id=any(p_row_ids) and r.data_kind='revenue' and lower(trim(r.source_data->>'Kundnamn'))='elleholms maskin ab'
 and not coalesce(r.validation_errors,'[]') ? 'Importen återtagen eller ersatt; ingår inte i beräkningar'
 and not exists(select 1 from private.hub_workify_reconciliation_audit a where a.row_id=r.id and a.action in ('duplicate','superseded_revision'))
 ), scoped as(
 select r.*,case when cardinality(material_fractions)=1 and (material_fractions[1]=fraction or material_fractions[1]=regexp_replace(source_data->>'Artikelnummer','^[A-Za-z]+','') or (split_part(material_fractions[1],'-',1)=split_part(fraction,'-',1) and coalesce(source_data->>'Artikelnamn',description) ~ ('/'||split_part(material_fractions[1],'-',2)||'([^0-9]|$)'))) then material_fractions[1] else fraction end price_fraction,
 case when coalesce(order_receipt_count,0)>0 then
 coalesce(case when read_status in ('reviewed','ocr') and (receipt_date is null or receipt_date=occurred_on) and (cardinality(material_fractions)=0 or (cardinality(material_fractions)=1 and (material_fractions[1]=fraction or material_fractions[1]=regexp_replace(source_data->>'Artikelnummer','^[A-Za-z]+','') or (split_part(material_fractions[1],'-',1)=split_part(fraction,'-',1) and coalesce(source_data->>'Artikelnamn',description) ~ ('/'||split_part(material_fractions[1],'-',2)||'([^0-9]|$)'))))) then receipt_supplier else null end,case when cardinality(order_receipt_suppliers)=1 then order_receipt_suppliers[1] end)
 else case when cardinality(order_comment_suppliers)=1 then order_comment_suppliers[1] end end supplier,
 case when coalesce(order_receipt_count,0)>0 then
 case when (case when read_status in ('reviewed','ocr') and (receipt_date is null or receipt_date=occurred_on) and (cardinality(material_fractions)=0 or (cardinality(material_fractions)=1 and (material_fractions[1]=fraction or material_fractions[1]=regexp_replace(source_data->>'Artikelnummer','^[A-Za-z]+','') or (split_part(material_fractions[1],'-',1)=split_part(fraction,'-',1) and coalesce(source_data->>'Artikelnamn',description) ~ ('/'||split_part(material_fractions[1],'-',2)||'([^0-9]|$)'))))) then receipt_supplier else null end) is not null then 'row_receipt' when cardinality(order_receipt_suppliers)=1 then 'order_receipt' else 'receipt_review' end
 else case when cardinality(order_comment_suppliers)=1 then 'order_comment' when cardinality(order_comment_suppliers)>1 then 'comment_review' else 'average' end end supplier_basis,
 case when fraction is not null and coalesce(source_data->>'Artikelnamn',description) ~ '[0-9]+[/-][0-9]+/[0-9]+' and not coalesce((cardinality(material_fractions)=1 and (material_fractions[1]=fraction or material_fractions[1]=regexp_replace(source_data->>'Artikelnummer','^[A-Za-z]+','') or (split_part(material_fractions[1],'-',1)=split_part(fraction,'-',1) and coalesce(source_data->>'Artikelnamn',description) ~ ('/'||split_part(material_fractions[1],'-',2)||'([^0-9]|$)')))),false) then true else false end ambiguous_fraction
 from raw r
 ), receipt_counts as materialized(
 select other.source_data->>'FilUrl' receipt_url,other.source_data->>'Artikelnummer' article,count(*) uses from public.kpi_import_rows other
 where other.tenant_id=p_tenant_id and other.data_kind='revenue' and nullif(other.source_data->>'FilUrl','') is not null
 and not coalesce(other.validation_errors,'[]') ? 'Importen återtagen eller ersatt; ingår inte i beräkningar'
 and not exists(select 1 from private.hub_workify_reconciliation_audit a where a.row_id=other.id and a.action in ('duplicate','superseded_revision')) group by 1,2
 ), prices as(
 select r.*,p.net_price,p.source_reference,p.note price_note,p.valid_from price_valid_from,
 avgp.average_price,avgp.samples,avgp.sources,unitavg.unit_average_price,unitavg.unit_samples,unitavg.unit_sources,
 -- Reused attachments cannot verify the same quantity against several source lines.
 coalesce(rc.uses,0) receipt_uses
 from scoped r
 left join receipt_counts rc on rc.receipt_url=r.source_data->>'FilUrl' and rc.article=r.source_data->>'Artikelnummer'
 left join lateral(select p.* from private.hub_kpi_internal_purchase_prices p where p.tenant_id=r.tenant_id and p.supplier_key=r.supplier and p.material_fraction=r.price_fraction and p.standard_material and p.unit=lower(r.source_data->>'Enhet') and (p.valid_from is null or p.valid_from<=r.occurred_on) and (p.valid_to is null or p.valid_to>=r.occurred_on) order by p.valid_from desc nulls last,p.source_key limit 1)p on true
 left join lateral(select round(avg(q.net_price),4) average_price,count(*) samples,jsonb_agg(jsonb_build_object('supplier',q.supplier_key,'price',q.net_price,'source',q.source_reference)) sources from(
 select distinct on(p.supplier_key) p.* from private.hub_kpi_internal_purchase_prices p where p.tenant_id=r.tenant_id and p.supplier_key in ('KYLLINGE','SCHWEDEN_SPLITT','VAMBASA') and p.material_fraction=r.price_fraction and p.standard_material and p.unit=lower(r.source_data->>'Enhet') and (p.valid_from is null or p.valid_from<=r.occurred_on) and (p.valid_to is null or p.valid_to>=r.occurred_on) order by p.supplier_key,p.valid_from desc nulls last,p.source_key)q)avgp on true
 -- Last-resort overview estimate: one mean per quarry, then mean across quarries,
 -- using only the same unit and date-valid standard material prices.
 left join lateral(
  select round(avg(q.mean_price),4) unit_average_price,count(*) unit_samples,
   jsonb_agg(jsonb_build_object('supplier',q.supplier_key,'price',q.mean_price,'source',q.references)) unit_sources
  from (
   select current_prices.supplier_key,avg(current_prices.net_price) mean_price,
    string_agg(distinct current_prices.source_reference,'; ') references
   from (
    select distinct on(p.supplier_key,p.material_fraction) p.*
    from private.hub_kpi_internal_purchase_prices p
    where p.tenant_id=r.tenant_id and p.supplier_key in ('KYLLINGE','SCHWEDEN_SPLITT','VAMBASA')
     and p.standard_material and p.unit=lower(r.source_data->>'Enhet')
     and (p.valid_from is null or p.valid_from<=r.occurred_on) and (p.valid_to is null or p.valid_to>=r.occurred_on)
    order by p.supplier_key,p.material_fraction,p.valid_from desc nulls last,p.source_key
   ) current_prices group by current_prices.supplier_key
  )q
 )unitavg on true
 ), priced as(
 select r.*,case when category='tipp_deponi' then case when effective_quantity is not null and effective_quantity<>0 and amount is not null then amount*0.8/effective_quantity when coalesce(source_data->>'Kundpris','') ~ '^-?[0-9 ]+([.,][0-9]+)?$' then replace(replace(source_data->>'Kundpris',' ',''),',','.')::numeric*0.8 end when category='material' and not ambiguous_fraction
 and coalesce(source_data->>'Artikelnamn',description,'') !~* 'uttaget.*kund|tvättad|torr|ridbana|sandlåda|murgrus|kabelsand|rörgrus' then case when supplier_basis in ('receipt_review','comment_review') then null when supplier is not null then net_price else average_price end end base_rate,
 case when category='material' and coalesce(source_data->>'Artikelnamn',description,'') ~* 'uttaget.*kund' then 'customer_paid_review'
 when category='material' and coalesce(source_data->>'Artikelnamn',description,'') ~* 'tvättad|torr|ridbana|sandlåda|murgrus|kabelsand|rörgrus' then 'special_material_review'
 when category is distinct from 'material' then case when category='tipp_deponi' then case when amount is not null then 'tipping_80pct' else 'missing_tipping_price' end else 'not_applicable' end
 when supplier_basis='receipt_review' then 'order_supplier_review'
 when supplier_basis='comment_review' then 'order_comment_review'
 when ambiguous_fraction then 'ambiguous_material'
 when supplier is not null and net_price is not null then case when receipt_supplier=supplier and receipt_date=occurred_on and read_status='reviewed' and price_valid_from is not null then 'receipt_price_list' else 'preliminary_source' end
 when supplier is null and average_price is not null then 'average_estimate'
 else 'missing_price' end price_status
 from prices r
 ), selected as (
 select r.*,case when category='material' then coalesce(base_rate,average_price,unit_average_price) else base_rate end rate from priced r
 ) select coalesce(jsonb_object_agg(id::text,jsonb_build_object(
 'rate',rate,'quantity',effective_quantity,'unit',lower(source_data->>'Enhet'),'amount',case when category='tipp_deponi' then round(amount*0.8,2) when rate is not null and effective_quantity is not null then round(rate*effective_quantity,2) end,
 'margin',case when category='tipp_deponi' and amount is not null then amount-round(amount*0.8,2) when rate is not null and effective_quantity is not null and amount is not null then amount-round(rate*effective_quantity,2) end,
 'status',case when category='material' and base_rate is null and rate is not null then 'material_overview_estimate' else price_status end,'supplier',supplier,'supplier_basis',supplier_basis,'order_receipt_references',order_receipt_references,'fraction',price_fraction,
 'price_source',case when category='tipp_deponi' then '80 % av satt tippavgift i Workify – bekräftad intern kostnadsregel' when category='material' and base_rate is null then case when average_price is not null then 'Överslag: medelpris för fraktionen – Johanssons/Kylinge, Schweden Splitt, Vambåsa' else 'Grovt överslag: medelpris per samma enhet över tillgängliga materialfraktioner hos Johanssons/Kylinge, Schweden Splitt, Vambåsa' end when supplier is not null then source_reference else 'Medelpris Johanssons / Schweden Splitt / Vambåsa' end,
 'price_sources',case when category='material' and base_rate is null then case when average_price is not null then sources else unit_sources end when category<>'tipp_deponi' and supplier is null then sources end,'price_sample_count',case when category='tipp_deponi' then 0 when category='material' and base_rate is null then case when average_price is not null then samples else unit_samples end when supplier is null then samples else case when net_price is null then 0 else 1 end end,
 'receipt_quantity',case when category='material' and base_rate is not null and supplier_basis='row_receipt' and supplier=receipt_supplier and receipt_uses=1 and receipt_date=occurred_on and price_fraction=any(material_fractions) and receipt_quantity<=effective_quantity+0.01 and read_status='reviewed' then receipt_quantity end,
 'receipt_cost',case when category='material' and base_rate is not null and supplier_basis='row_receipt' and supplier=receipt_supplier and receipt_uses=1 and receipt_date=occurred_on and price_fraction=any(material_fractions) and receipt_quantity<=effective_quantity+0.01 and read_status='reviewed' and rate is not null then round(receipt_quantity*rate,2) end,
 'receipt_reference',receipt_reference,'receipt_read_status',coalesce(read_status,case when nullif(source_data->>'FilUrl','') is null then 'missing_receipt' else 'not_read' end),
 'note',case when category='tipp_deponi' then 'Bekräftad regel: 80 % av tippavgiftens satta radbelopp används som kostnad, inklusive kreditens tecken. Transport räknas separat. Detta är en kostnadsschablon, inte en verifierad leverantörsfaktura.' else concat_ws('; ',case when category='material' and base_rate is null and rate is not null then 'Bekräftad överslagsregel: uppskattad materialkostnad inkluderas trots osäkert inköpsunderlag. Ingen verifierad leverantörsfaktura eller kvittomatchad mängd.' end,receipt_note,price_note,
 case supplier_basis when 'order_receipt' then 'Täkt ärvd från kvitto på samma order; kvittomängd överförs inte'
 when 'order_comment' then 'Täkt från orderns kommentarer; inga kvitton finns'
 when 'receipt_review' then 'Ordern har kvitton utan entydig täkt för denna rad; kräver granskning'
 when 'comment_review' then 'Orderns kommentarer anger flera täkter; kräver granskning' end,
 case when supplier_basis='order_receipt' then 'Orderns kvittoreferenser: '||order_receipt_references end,case when receipt_uses>1 then 'Bilagan delas av flera rader; kvittomängden kräver fördelning' end,case when receipt_date is not null and receipt_date<>occurred_on then 'Kvittodatum skiljer sig från transaktionsdatum' end,
 case when rate is not null and effective_quantity is null then 'Mängd saknas' end) end
 )),'{}'::jsonb) into result from selected;
 return result;
end $function$;

CREATE OR REPLACE FUNCTION private.hub_internal_economy_rows_v1(p_rows jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with expanded as(
  select r,c.category,
   (coalesce((r->>'bundle')::boolean,false) AND NOT (coalesce(btrim(r->>'description'),'') ~* '^MB([[:space:]]|$)')) bundle,
   case when c.category='material'then case when r->>'description'ilike'Matjord%'then jsonb_build_object(
  'status','internal_price_full','price_source','Matjord: fullt debiteringsbelopp enligt godkänd internregel.',
  'amount',round((r->>'amount')::numeric-case when coalesce((r->>'bundle')::boolean,false)then(r->>'bundle_transport')::numeric else 0 end,2),
  'quantity',(r->>'quantity')::numeric,
  'rate',round(((r->>'amount')::numeric-case when coalesce((r->>'bundle')::boolean,false)then(r->>'bundle_transport')::numeric else 0 end)/nullif((r->>'quantity')::numeric,0),4))else r->'purchase'end else '{}'::jsonb end purchase
  from jsonb_array_elements(p_rows)r cross join lateral(
   select v.category from(values('material'),('transport'))v(category)where (r->>'bundle')::boolean AND NOT (coalesce(btrim(r->>'description'),'') ~* '^MB([[:space:]]|$)')
   union all select case when coalesce(btrim(r->>'description'),'') ~* '^MB([[:space:]]|$)' then 'tipp_deponi' when r->>'category'='unclassified'and r->>'description'ilike'Tippavgift%'then'tipp_deponi'when r->>'description'ilike'Matjord%'then'material'else r->>'category'end where not coalesce((r->>'bundle')::boolean,false) OR coalesce(btrim(r->>'description'),'') ~* '^MB([[:space:]]|$)'
  )c
 ), priced as(
  select *,case when category='material'then
   case when purchase->>'amount'is not null and(purchase->>'amount')not in('NaN','Infinity','-Infinity')
    and((purchase->>'amount')::numeric=0 or sign((purchase->>'amount')::numeric)=sign((r->>'amount')::numeric))
    then round((purchase->>'amount')::numeric,2)end
   when coalesce(btrim(r->>'description'),'') ~* '^MB([[:space:]]|$)' then round((r->>'amount')::numeric,2)
   when(r->>'bundle_unresolved')::boolean then null
   when bundle then round((r->>'bundle_transport')::numeric,2)
   when category='tipp_deponi'then round((r->>'amount')::numeric,2)
   when category='transport'then round((r->>'amount')::numeric,2)end transfer_amount,
   case when bundle and category='transport'then(r->>'bundle_transport')::numeric
    when bundle and category='material'then(purchase->>'amount')::numeric else(r->>'amount')::numeric end debit_amount,
   coalesce((purchase->>'quantity')::numeric,(r->>'quantity')::numeric)quantity
  from expanded
 ), rows as(
  select r||jsonb_build_object('category',category,'component',case when bundle then category else 'original'end,
   'description',case when bundle then(r->>'description')||case when category='material'then' - materialdel'else' - transportdel'end else r->>'description'end,
   'original_amount',r->'amount','debit_amount',debit_amount,'amount',transfer_amount,'quantity',quantity,
   'discount_rate',0,
   'discount_amount',case when debit_amount is not null and transfer_amount is not null then round(debit_amount-transfer_amount,2) end,
   'rate',case when category='material'then(purchase->>'rate')::numeric else round(transfer_amount/nullif(quantity,0),4)end,
   'price_status',case when category='material'then coalesce(purchase->>'status','missing_price')when coalesce(btrim(r->>'description'),'') ~* '^MB([[:space:]]|$)' then 'internal_price_full' when(r->>'bundle_unresolved')::boolean then'bundle_unresolved'else'internal_price'end,
   'price_basis',case when category='material'then purchase->>'price_source'when bundle then'Publicerad Hub-fördelning: transportdelen till fullt pris'when category='tipp_deponi'then'Tipp/deponi: fullt debiteringsbelopp från Workify'else'Transport: fullt debiteringsbelopp från Workify'end,
   'estimated',category='material'and transfer_amount is not null and coalesce(purchase->>'status','')not in('receipt_price_list','internal_price_full'),
   'preliminary',r->>'report_basis'='preliminary'or(category='material'and coalesce(purchase->>'status','')not in('receipt_price_list','internal_price_full'))or transfer_amount is null,
   'from_center',r->>'receiver_center','to_center',r->>'source_center')row
  from priced
 )select coalesce(jsonb_agg(row order by row->>'occurred_on',row->>'order',row->>'source_key',row->>'component'),'[]')from rows;
$function$;