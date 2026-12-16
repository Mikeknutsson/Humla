create function private.hub_internal_t0150_transport(p_article text,p_description text)
returns boolean language sql immutable set search_path='' as $$
 select upper(btrim(coalesce(p_article,'')))='T0-150'
   and coalesce(p_description,'') ~* 'förstärkningslager.*inkl.*transport'
$$;

-- Use the existing receipt and purchase price resolver for this bundled article.
do $migration$
declare d text; needle text;
begin
 d:=pg_get_functiondef('public.hub_kpi_internal_purchase_costs_v1(uuid,uuid[])'::regprocedure);
 needle:='then ''tipp_deponi'' else a.revenue_category end category,';
 if position(needle in d)=0 then raise exception 'Purchase resolver changed';end if;
 d:=replace(d,needle,'then ''tipp_deponi'' when private.hub_internal_t0150_transport(r.source_data->>''Artikelnummer'',r.source_data->>''Artikelnamn'') then ''material'' else a.revenue_category end category,');
 needle:='), scoped as('||chr(10)||' select r.*,case when cardinality(material_fractions)=1';
 if position(needle in d)=0 then raise exception 'Purchase fraction resolver changed';end if;
 d:=replace(d,needle,'), scoped as('||chr(10)||' select r.*,case when private.hub_internal_t0150_transport(r.source_data->>''Artikelnummer'',r.source_data->>''Artikelnamn'') and btrim(r.source_data->>''ArtikelKommentar'') ~ ''^0[/-]125$'' then ''0-125'' when cardinality(material_fractions)=1');
 execute d;

 d:=pg_get_functiondef('public.hub_kpi_internal_economy_export_v1(uuid,date,date,integer[])'::regprocedure);
 needle:='where r->>''category''=''material''));';
 if position(needle in d)=0 then raise exception 'Economy price lookup changed';end if;
 d:=replace(d,needle,'where r->>''category''=''material'' or (r->>''source_center''=''30'' and private.hub_internal_t0150_transport(r->>''article'',r->>''description''))));');
 needle:='''purchase'',coalesce(b.purchase,prices->(s.r->>''row_id''),''{}''::jsonb)';
 if position(needle in d)=0 then raise exception 'Economy row evidence changed';end if;
 d:=replace(d,needle,'''purchase'',coalesce(b.purchase,prices->(s.r->>''row_id''),''{}''::jsonb),''t0150_purchase'',prices->(s.r->>''row_id'')');
 execute d;
end
$migration$;

create function private.hub_internal_t0150_rows(p_rows jsonb)
returns jsonb language sql stable set search_path='' as $$
 with candidates as (
   select r, r->'t0150_purchase' p, (r->>'amount')::numeric gross, (r->>'quantity')::numeric qty
   from jsonb_array_elements(p_rows) r
 ), costed as (
   select r,p,gross,qty,
     case when p->>'status'='receipt_price_list' and p->>'unit'='ton'
            and qty<>0 and abs(abs(qty)-(p->>'receipt_quantity')::numeric)<=0.01
            and (p->>'rate')::numeric>=0 and gross is not null
            and sign(qty)=sign(gross)
            and abs(round(qty*(p->>'rate')::numeric,2))<=abs(gross)
          then round(qty*(p->>'rate')::numeric,2) end material_cost
   from candidates
 )
 select coalesce(jsonb_agg(r-'t0150_purchase'||jsonb_build_object(
   'category','transport','component','transport_remainder',
   'original_amount',gross,'debit_amount',gross,'discount_amount',material_cost,'discount_rate',0,
   'amount',round(gross-material_cost,2),'quantity',qty,
   'rate',round((gross-material_cost)/nullif(qty,0),4),
   'price_status',case when material_cost is null then 'missing_material_purchase' else 'transport_purchase_remainder' end,
   'price_basis',case when material_cost is null then 'Verifierat inköpsunderlag för materialet saknas eller avviker'
                      else 'Debiterat belopp minus verifierat materialinköp: '||coalesce(p->>'price_source','NEXT/Workify inköpsunderlag') end,
   'estimated',false,'preliminary',material_cost is null or coalesce(r->>'report_basis','')='preliminary',
   'from_center',r->>'receiver_center','to_center',r->>'source_center'
 )),'[]'::jsonb) from costed
$$;

do $migration$
declare d text; needle text; filter_clause text;
begin
 d:=pg_get_functiondef('private.hub_internal_economy_rows_v1(jsonb)'::regprocedure);
 filter_clause:='(r->>''source_center''=''30'' and private.hub_internal_t0150_transport(r->>''article'',r->>''description''))';
 needle:='  )c'||chr(10)||' ), priced as(';
 if position(needle in d)=0 then raise exception 'Economy expansion changed';end if;
 d:=replace(d,needle,'  )c where not '||replace(filter_clause,'r->>''source_center''=''30''','coalesce(r->>''source_center'','''')=''30''')||chr(10)||' ), priced as(');
 needle:=' )select coalesce(jsonb_agg(row order by row->>''occurred_on'',row->>''order'',row->>''source_key'',row->>''component''),''[]'')from rows;';
 if position(needle in d)=0 then raise exception 'Economy row output changed';end if;
 d:=replace(d,needle,' ), all_rows as (select row-''t0150_purchase'' as row from rows union all select q from jsonb_array_elements(private.hub_internal_t0150_rows((select coalesce(jsonb_agg(r),''[]'') from jsonb_array_elements(p_rows) r where '||filter_clause||'))) q)'||chr(10)||' select coalesce(jsonb_agg(row order by row->>''occurred_on'',row->>''order'',row->>''source_key'',row->>''component''),''[]'') from all_rows;');
 execute d;
end
$migration$;
