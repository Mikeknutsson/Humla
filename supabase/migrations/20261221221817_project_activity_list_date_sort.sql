create function private.hub_project_activity_list_v2(p_tenant uuid,p_search text,p_contract_page integer,p_rental_page integer,p_oldest_first boolean)
returns jsonb language plpgsql stable security definer set search_path=''
set statement_timeout='10s' set jit=off as $$
declare needle text := lower(btrim(coalesce(p_search,'')));
 today date := (now() at time zone 'Europe/Stockholm')::date;
begin
 if auth.uid() is null or public.hub_has_permission(p_tenant,'kpi.manage') is not true then
  raise exception 'Åtkomst saknas' using errcode='42501';
 end if;
 if p_contract_page is null or p_contract_page not between 1 and 1000
  or p_rental_page is null or p_rental_page not between 1 and 1000 or p_oldest_first is null or char_length(needle)>100 then
  raise exception 'Ogiltig sökning eller sida' using errcode='22023';
 end if;

 return (
  with register as materialized (
   select r.project_number,r.project_name,r.project_status,r.cost_center,
    case
     when c.group_name in ('maskinuthyrning / bemanning','extern uthyrning') then 'rental'
     when c.group_name in ('entreprenad','entreprenad jobb') then 'contract'
     when lower(btrim(r.project_category)) in ('maskinuthyrning / bemanning','extern uthyrning') then 'rental'
     when lower(btrim(r.project_category)) in ('entreprenad','entreprenad jobb') then 'contract'
     when ltrim(r.project_status) ~ '^43([[:space:]]|$)' then 'rental'
     else 'contract'
    end as block
   from public.kpi_next_project_register r
   left join lateral (
    select min(lower(btrim(p.business_group))) group_name
    from public.kpi_project_classification_periods p
    where p.tenant_id=r.tenant_id and p.project_reference=r.project_number
     and p.valid_from<=today and (p.valid_to is null or p.valid_to>=today)
    having count(distinct lower(nullif(btrim(p.business_group),'')))=1
   ) c on true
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
  ), ranked as (
   select r.*,a.last_registered_on,coalesce(a.article_count,0) article_count,
    row_number() over(partition by r.block order by
     case when p_oldest_first then a.last_registered_on end asc nulls last,
     case when not p_oldest_first then a.last_registered_on end desc nulls last,
     coalesce(a.article_count,0) desc,r.project_number desc) position
   from register r left join articles a on a.project=r.project_number
  ), blocks as (
   select b.block,count(r.project_number) as count,
    coalesce(jsonb_agg(to_jsonb(r)-'block'-'position' order by r.position) filter (
     where r.position > (b.current_page-1)*20 and r.position <= b.current_page*20
    ),'[]') rows
   from (values ('contract',p_contract_page),('rental',p_rental_page)) b(block,current_page)
   left join ranked r using (block)
   group by b.block
  )
  select jsonb_object_agg(block,jsonb_build_object('count',count,'rows',rows)) from blocks
 );
end $$;
revoke all on function private.hub_project_activity_list_v2(uuid,text,integer,integer,boolean) from public,anon;
grant execute on function private.hub_project_activity_list_v2(uuid,text,integer,integer,boolean) to authenticated;

create function public.hub_project_activity_list_v2(p_tenant uuid,p_search text,p_contract_page integer,p_rental_page integer,p_oldest_first boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.hub_project_activity_list_v2(p_tenant,p_search,p_contract_page,p_rental_page,p_oldest_first)
$$;
revoke all on function public.hub_project_activity_list_v2(uuid,text,integer,integer,boolean) from public,anon;
grant execute on function public.hub_project_activity_list_v2(uuid,text,integer,integer,boolean) to authenticated;
create or replace function private.hub_project_activity_list_v2(p_tenant uuid,p_search text,p_contract_page integer,p_rental_page integer)
returns jsonb language sql stable security definer set search_path=''
set statement_timeout='10s' set jit=off as $$
 select private.hub_project_activity_list_v2(p_tenant,p_search,p_contract_page,p_rental_page,false)
$$;
notify pgrst,'reload schema';
