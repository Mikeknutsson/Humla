create function public.hub_workshop_stock_sales_v1(
 p_tenant_id uuid, p_from date, p_to date, p_page integer default 0
)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.hub_has_permission(p_tenant_id,'kpi.read'),false) then
  raise exception 'KPI access required' using errcode='42501';
 end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366
   or p_page is null or p_page not between 0 and 100000 then
  raise exception 'Invalid workshop stock sales period or page' using errcode='22023';
 end if;

 return (
  with snapshots as materialized (
   -- Same latest AO/project/day snapshot rule as the NeXT workshop transfer source.
   select r.*,dense_rank() over(partition by r.project,r.work_order,r.performed_on
     order by r.imported_at desc,r.file_sha256 desc) as snapshot
   from private.hub_next_workshop_resource_rows r
   where r.tenant_id=p_tenant_id and r.performed_on between p_from and p_to
  ), materials as materialized (
   select * from snapshots
   where snapshot=1 and upper(trim(coalesce(code,''))) not in ('V-01','V-03')
    and lower(regexp_replace(trim(coalesce(unit,'')),'[.[:space:]]+','','g'))
      not in ('h','hr','hrs','hour','hours','tim','timme','timmar','t')
  ), article_totals as (
   select code,article,unit,count(*) as rows,sum(quantity) as quantity,sum(value) as value
   from materials group by code,article,unit
  ), totals as (
   select count(*) as rows,count(*) filter(where value is null) as missing_value,sum(value) as value
   from materials
  ), page_rows as (
   select performed_on,project,work_order,center,code,article,unit,quantity,value,
    billable,file_name,file_sha256,sheet,source_row
   from materials
   order by performed_on desc,file_sha256,sheet,source_row
   limit 40 offset (40*least(p_page,greatest((select (rows-1)/40 from totals),0)))
  )
  select jsonb_build_object(
   'totals',to_jsonb(totals),
   'articles',coalesce((select jsonb_agg(to_jsonb(a) order by a.value desc nulls last,a.article,a.code,a.unit)
     from article_totals a),'[]'::jsonb),
   'lines',coalesce((select jsonb_agg(to_jsonb(p)-'file_sha256'
      order by p.performed_on desc,p.file_sha256,p.sheet,p.source_row) from page_rows p),'[]'::jsonb)
  ) from totals
 );
end $$;

revoke all on function public.hub_workshop_stock_sales_v1(uuid,date,date,integer) from public, anon, authenticated;
grant execute on function public.hub_workshop_stock_sales_v1(uuid,date,date,integer) to authenticated;
