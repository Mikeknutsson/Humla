create or replace function public.hub_ai_workify_order(
  p_tenant uuid, p_order text, p_page integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '10s'
as $function$
declare
  result jsonb;
begin
  if auth.uid() is null or not coalesce(public.hub_has_permission(p_tenant,'kpi.read'),false) then
    raise exception 'Åtkomst saknas' using errcode = '42501';
  end if;
  if p_order is null or p_order !~ '^[0-9]{1,20}$'
      or p_page is null or p_page not between 0 and 200 then
    raise exception 'Ogiltig order eller sida' using errcode = '22023';
  end if;

  with versions as materialized (
    select v.batch_id,v.active,v.source_date,v.verified_at,b.file_name
    from private.hub_workify_order_versions_v1 v
    join public.kpi_import_batches b on b.tenant_id=v.tenant_id and b.id=v.batch_id
    where v.tenant_id=p_tenant and v.order_number=p_order
    order by v.active desc,v.source_date desc,v.verified_at desc,v.batch_id
    limit 2
  ), observations as materialized (
    select v.batch_id,v.active,o.row_number,o.source_data,o.amount
    from versions v
    join private.hub_workify_row_observations o on o.tenant_id=p_tenant and o.batch_id=v.batch_id
    where trim(o.source_data->>'Ordernummer')=p_order
  ), imported as materialized (
    select r.batch_id,r.row_number,r.amount,r.occurred_on,r.source_data,
      b.file_name,b.created_at,r.id
    from public.kpi_import_rows r
    join public.kpi_import_batches b on b.tenant_id=r.tenant_id and b.id=r.batch_id
    where not exists (select 1 from versions)
      and r.tenant_id=p_tenant and r.data_kind='revenue' and r.is_valid
      and r.source_system='workify_file' and r.source_data->>'Ordernummer'=p_order
      and b.status in ('completed','needs_review')
  ), rows as materialized (
    select o.batch_id,o.active,o.row_number,o.source_data,o.amount,null::text file_name
    from observations o
    union all
    select i.batch_id,true,i.row_number,
      private.hub_workify_effective_source_v1(i.id,i.source_data),i.amount,i.file_name
    from (
      select * from imported order by occurred_on desc nulls last,created_at desc,id
      offset p_page*25 limit 25
    ) i
  ), counts as (
    select active,count(*) n,sum(amount) amount from observations group by active
  ), paged as (
    select r.*,
      row_number() over(partition by active order by row_number,batch_id) as position
    from rows r
  )
  select jsonb_build_object(
    'order',p_order,
    'verified',exists(select 1 from versions where active),
    'page',p_page,
    'versions',coalesce((
      select jsonb_agg(jsonb_build_object('active',v.active,'source_date',v.source_date,
        'verified_at',v.verified_at,'filename',v.file_name,'row_count',coalesce(c.n,0),
        'source_row_amount',c.amount) order by v.active desc,v.source_date desc)
      from versions v left join counts c on c.active=v.active
    ),'[]'::jsonb),
    'unverified_imported_row_count',(select count(*) from imported),
    'rows',coalesce((
      select jsonb_agg(jsonb_build_object(
        'active',r.active,'file_row',r.row_number,'filename',r.file_name,
        'article_date',r.source_data->>'Artikeldatum','status',r.source_data->>'Orderstatus',
        'invoiced',r.source_data->>'Fakturerad','customer',r.source_data->>'Kundnamn',
        'article',r.source_data->>'Artikelnamn','article_number',r.source_data->>'Artikelnummer',
        'quantity',r.source_data->>'Kvantitet','unit',r.source_data->>'Enhet',
        'rate',r.source_data->>'Kundpris','amount',r.amount,
        'vehicle',coalesce(nullif(r.source_data->>'RegNr',''),r.source_data->>'Fordon'),
        'project',r.source_data->>'Projekt','littra',r.source_data->>'Littranummer',
        'cost_center',r.source_data->>'Kostnadsställe'
      ) order by r.active desc,r.position)
      from paged r
      where not exists(select 1 from versions)
         or r.position between p_page*25+1 and (p_page+1)*25
    ),'[]'::jsonb)
  ) into result;
  return result;
end
$function$;

revoke all on function public.hub_ai_workify_order(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.hub_ai_workify_order(uuid,text,integer) to authenticated;
