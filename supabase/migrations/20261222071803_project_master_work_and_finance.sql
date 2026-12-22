create or replace function private.hub_project_activity_list_v2(p_tenant uuid,p_search text,p_contract_page integer,p_rental_page integer,p_oldest_first boolean)
returns jsonb language plpgsql stable security definer set search_path=''
set statement_timeout='10s' set jit=off as $$
declare needle text := lower(btrim(coalesce(p_search,'')));
 today date := (now() at time zone 'Europe/Stockholm')::date;
 current_week date := date_trunc('week',today)::date;
begin
 if auth.uid() is null or public.hub_has_permission(p_tenant,'kpi.manage') is not true then
  raise exception 'Åtkomst saknas' using errcode='42501';
 end if;
 if p_contract_page is null or p_contract_page not between 1 and 1000
  or p_rental_page is null or p_rental_page not between 1 and 1000 or p_oldest_first is null or char_length(needle)>100 then
  raise exception 'Ogiltig sökning eller sida' using errcode='22023';
 end if;

 return (
  with classification as materialized (
   select p.project_reference,min(lower(btrim(p.business_group))) group_name
   from public.kpi_project_classification_periods p
   where p.tenant_id=p_tenant and p.valid_from<=today and (p.valid_to is null or p.valid_to>=today)
   group by p.project_reference
   having count(distinct lower(nullif(btrim(p.business_group),'')))=1
  ), register as materialized (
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
   left join classification c on c.project_reference=r.project_number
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
  ), batch_rows as (
   select j.project,r.block,j.code,j.article,j.raw,
    dense_rank() over(partition by j.project order by b.completed_at desc,b.id) batch_rank
   from complete_batches b join private.hub_next_resource_journal j on j.tenant_id=p_tenant and j.batch_id=b.id
   join register r on r.project_number=j.project
  ), article_dates as materialized (
   select j.project,j.block,
    left(btrim(case when lower(btrim(j.raw->0->>0))='skapad' then j.raw->0->>1
     else (select pair->>1 from jsonb_array_elements(j.raw) pair
      where lower(btrim(pair->>0))='skapad' limit 1) end),10) created
   from batch_rows j where j.batch_rank=1 and upper(btrim(coalesce(j.code,'')))<>'HY1007'
    and (btrim(coalesce(j.code,''))<>'' or btrim(coalesce(j.article,''))<>'')
  ), article_rows as materialized (
   select d.project,d.block,case when d.created ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and pg_input_is_valid(d.created,'date')
    then d.created::date end registered_on
   from article_dates d
  ), articles as (
   select project,count(*) article_count,max(registered_on) last_registered_on
   from article_rows group by project
  ), weekly as (
   select a.block,date_trunc('week',a.registered_on)::date week,count(*) rows
   from article_rows a
   where a.registered_on between current_week-49 and today
   group by 1,2
  ), ranked as (
   select r.*,a.last_registered_on,coalesce(a.article_count,0) article_count,
    row_number() over(partition by r.block order by
     case when p_oldest_first then a.last_registered_on end asc nulls last,
     case when not p_oldest_first then a.last_registered_on end desc nulls last,
     coalesce(a.article_count,0) desc,r.project_number desc) position
   from register r left join articles a on a.project=r.project_number
  ), blocks as (
   select b.block,count(r.project_number) as count,
    coalesce(array_agg(r.project_number) filter(where r.project_number is not null),'{}') project_numbers,
    count(r.project_number) filter(where r.last_registered_on between today-29 and today) active_projects,
    max(r.last_registered_on) latest_registration,
    coalesce(jsonb_agg(to_jsonb(r)-'block'-'position' order by r.position) filter (
     where r.position > (b.current_page-1)*20 and r.position <= b.current_page*20
    ),'[]') rows
   from (values ('contract',p_contract_page),('rental',p_rental_page)) b(block,current_page)
   left join ranked r using (block)
   group by b.block
  )
  select jsonb_object_agg(b.block,jsonb_build_object(
   'count',b.count,'rows',b.rows,'project_numbers',b.project_numbers,'active_projects',b.active_projects,'latest_registration',b.latest_registration,
   'weekly',(select jsonb_agg(jsonb_build_object('week',current_week-d.days,'rows',coalesce(w.rows,0)) order by d.days desc)
    from generate_series(0,49,7) d(days) left join weekly w on w.block=b.block and w.week=current_week-d.days)
  )) from blocks b
 );
end $$;

create function private.hub_project_master_work_hours_v1(p_tenant uuid,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path=''
set statement_timeout='10s' set jit=off as $$
begin
 if auth.uid() is null or public.hub_has_permission(p_tenant,'kpi.manage') is not true then
  raise exception 'Åtkomst saknas' using errcode='42501';
 end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>1096 then
  raise exception 'Ogiltig period' using errcode='22023';
 end if;
 return (
  with latest as (
   select distinct on (r.project_reference) r.project_reference,b.id batch_id
   from public.kpi_import_rows r join public.kpi_import_batches b on b.tenant_id=r.tenant_id and b.id=r.batch_id
   where r.tenant_id=p_tenant and r.data_kind='next_historical_time' and r.is_valid
    and b.data_kind='next_historical_time' and b.status='completed'
    and r.project_reference ~ '^1[0-9]{4}$'
   order by r.project_reference,b.completed_at desc,b.id
  ), work_hours as (
   select r.project_reference,sum(r.paid_hours) hours
   from latest l join public.kpi_import_rows r on r.tenant_id=p_tenant and r.batch_id=l.batch_id and r.project_reference=l.project_reference
   where r.data_kind='next_historical_time' and r.is_valid and r.occurred_on between p_from and p_to
    and coalesce(upper(btrim(r.source_data->>'Tidkod')),'') in ('','ÖT1','ÖT2','ÖK1','ÖK2')
   group by r.project_reference
   having count(r.paid_hours)>0
  )
  select coalesce(jsonb_object_agg(project_reference,hours),'{}') from work_hours
 );
end $$;
revoke all on function private.hub_project_master_work_hours_v1(uuid,date,date) from public,anon;
grant execute on function private.hub_project_master_work_hours_v1(uuid,date,date) to authenticated;
create function public.hub_project_master_work_hours_v1(p_tenant uuid,p_from date,p_to date)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.hub_project_master_work_hours_v1(p_tenant,p_from,p_to)
$$;
revoke all on function public.hub_project_master_work_hours_v1(uuid,date,date) from public,anon;
grant execute on function public.hub_project_master_work_hours_v1(uuid,date,date) to authenticated;
notify pgrst,'reload schema';
