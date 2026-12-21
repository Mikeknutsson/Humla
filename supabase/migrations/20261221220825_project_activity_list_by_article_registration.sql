create function private.hub_project_activity_list_v1(p_tenant uuid,p_search text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path=''
set statement_timeout='10s' set jit=off as $$
declare needle text := lower(btrim(coalesce(p_search,'')));
begin
 if auth.uid() is null or public.hub_has_permission(p_tenant,'kpi.manage') is not true then
  raise exception 'Åtkomst saknas' using errcode='42501';
 end if;
 if p_page is null or p_page not between 1 and 1000 or char_length(needle)>100 then
  raise exception 'Ogiltig sökning eller sida' using errcode='22023';
 end if;

 return (
  with register as materialized (
   select r.project_number,r.project_name,r.project_status,r.cost_center
   from public.kpi_next_project_register r
   where r.tenant_id=p_tenant and r.project_number ~ '^1[0-9]{4}$'
    and (needle='' or strpos(lower(r.project_number),needle)>0 or strpos(lower(r.project_name),needle)>0)
  ), complete_batches as materialized (
   select b.id,b.completed_at
   from public.kpi_import_batches b
   join (
    select j.batch_id,count(*) stored_rows from private.hub_next_resource_journal j
    where j.tenant_id=p_tenant group by j.batch_id
   ) saved on saved.batch_id=b.id and saved.stored_rows=b.row_count
   where b.tenant_id=p_tenant and b.data_kind='next_articles' and b.status='completed'
  ), project_batches as materialized (
   select distinct on (j.project) j.project,j.batch_id
   from complete_batches b join private.hub_next_resource_journal j on j.tenant_id=p_tenant and j.batch_id=b.id
   join register r on r.project_number=j.project
   order by j.project,b.completed_at desc,b.id
  ), articles as (
   select j.project,count(*) article_count,
    max(case when d.created ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and pg_input_is_valid(d.created,'date')
      then d.created::date end) last_registered_on
   from project_batches b join private.hub_next_resource_journal j
    on j.tenant_id=p_tenant and j.batch_id=b.batch_id and j.project=b.project
   left join lateral (
    select left(btrim(pair->>1),10) created
    from jsonb_array_elements(j.raw) pair
    where lower(btrim(pair->>0))='skapad' limit 1
   ) d on true
   where upper(btrim(coalesce(j.code,'')))<>'HY1007'
    and (btrim(coalesce(j.code,''))<>'' or btrim(coalesce(j.article,''))<>'')
   group by j.project
  ), page as (
   select r.*,a.last_registered_on,coalesce(a.article_count,0) article_count
   from register r left join articles a on a.project=r.project_number
   order by a.last_registered_on desc nulls last,coalesce(a.article_count,0) desc,r.project_number desc
   limit 40 offset (p_page-1)*40
  )
  select jsonb_build_object('count',(select count(*) from register),
   'rows',coalesce(jsonb_agg(to_jsonb(p) order by p.last_registered_on desc nulls last,p.article_count desc,p.project_number desc),'[]'))
  from page p
 );
end $$;
revoke all on function private.hub_project_activity_list_v1(uuid,text,integer) from public,anon;
grant execute on function private.hub_project_activity_list_v1(uuid,text,integer) to authenticated;

create function public.hub_project_activity_list_v1(p_tenant uuid,p_search text,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.hub_project_activity_list_v1(p_tenant,p_search,p_page)
$$;
revoke all on function public.hub_project_activity_list_v1(uuid,text,integer) from public,anon;
grant execute on function public.hub_project_activity_list_v1(uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
