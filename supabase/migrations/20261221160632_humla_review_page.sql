-- Check the same tenant permission once for the exact counts and the page.
create or replace function public.hub_kpi_review_page_v1(
  p_tenant_id uuid, p_from date, p_to date, p_scope text, p_page integer
) returns jsonb
language plpgsql stable security definer set search_path = ''
set statement_timeout = '15s'
as $$
declare
  all_count bigint;
  undated_count bigint;
  period_count bigint;
  result_rows jsonb;
begin
  if auth.uid() is null or public.hub_has_permission(p_tenant_id,'kpi.read') is not true then
    raise exception 'KPI-behörighet krävs' using errcode = '42501';
  end if;
  if p_scope is null or p_scope not in ('period','undated','all') or p_from is null or p_to is null
    or p_to < p_from or p_to - p_from > 366 or p_page is null or p_page not between 0 and 10000 then
    raise exception 'Ogiltigt granskningsurval' using errcode = '22023';
  end if;

  select count(*), count(*) filter (where occurred_on is null),
    count(*) filter (where occurred_on between p_from and p_to)
  into all_count,undated_count,period_count
  from public.kpi_import_rows where tenant_id = p_tenant_id and not is_valid;

  select coalesce(jsonb_agg(to_jsonb(page.row_data) || jsonb_build_object('kpi_import_batches',
    case when b.id is null then null else jsonb_build_object('file_name',b.file_name) end)
    order by (page.row_data).occurred_on nulls last,(page.row_data).id),'[]'::jsonb)
  into result_rows
  from (
    select r as row_data from public.kpi_import_rows r
    where r.tenant_id = p_tenant_id and not r.is_valid
      and (p_scope = 'all' or r.occurred_on is null or (p_scope = 'period' and r.occurred_on between p_from and p_to))
    order by r.occurred_on nulls last,r.id limit 50 offset p_page * 50
  ) page
  left join public.kpi_import_batches b on b.id = (page.row_data).batch_id and b.tenant_id = p_tenant_id;

  return jsonb_build_object('rows',result_rows,'all',all_count,'undated',undated_count,
    'total',case p_scope when 'all' then all_count when 'undated' then undated_count else period_count + undated_count end);
end;
$$;
revoke all on function public.hub_kpi_review_page_v1(uuid,date,date,text,integer) from public,anon;
grant execute on function public.hub_kpi_review_page_v1(uuid,date,date,text,integer) to authenticated;
notify pgrst, 'reload schema';
