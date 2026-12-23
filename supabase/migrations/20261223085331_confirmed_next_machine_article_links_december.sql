-- Verified against NeXT's article export and machine project register.
-- M1054 shares machine project 1054 with day article M1054D.
-- M1074D shares machine project 1074 with hour article M1074.
-- M1093 matches the EC230F in both registers, M1097 matches JCB 409 (BFS12T).
-- No financial transactions or project cost allocations are modified.
do $migration$
declare
 tenant constant uuid := '944597b6-9c46-4bef-998d-f19e23c4245b';
 item record;
 result_id uuid;
 target_id uuid;
 register_name text;
begin
 for item in
  select * from (values
   ('M1054','1054','avant lastare','avant lastare','M1054D'),
   ('M1074D','1074','hjullastare l70h','hjullastare l70h','M1074'),
   ('M1093','1093','volvo bandgrävare ec230f','volvo bandgrävare ec230f',null),
   ('M1097','1097','jcb hjullastare 409','jcb hjullastare 409 (bfs12t)',null)
  ) m(article,project,article_name,project_name,companion)
 loop
  select r.project_name into register_name
  from public.kpi_next_project_register r
  where r.tenant_id=tenant and r.project_number=item.project and lower(trim(r.project_name))=item.project_name;
  if register_name is null or not exists(
   select 1 from public.kpi_next_article_register a where a.tenant_id=tenant
    and a.code=item.article and lower(trim(a.name))=item.article_name
  ) or exists(
   select 1 from public.kpi_next_article_register a where a.tenant_id=tenant
    and a.code=item.article and lower(trim(a.name)) is distinct from item.article_name
  ) then raise exception 'NeXT evidence changed for %',item.article;end if;

  select i.canonical_object_id into result_id
  from public.hub_identity_ingest_v1(tenant,'Project','next_project_number',item.project,register_name,
   jsonb_build_object('source','NEXT','evidence','kpi_next_project_register','project_number',item.project),1) i;
  if result_id is null or not exists(
   select 1 from public.hub_identity_keys k join public.hub_objects o on o.id=k.object_id and o.tenant_id=k.tenant_id
   where k.tenant_id=tenant and k.object_id=result_id and k.object_type='Project' and o.object_type='Project'
    and k.identity_type='next_project_number' and k.identity_value=item.project and k.confidence=1
  ) then raise exception 'Unverified NeXT machine project %',item.project;end if;

  if item.companion is not null then
   select case when count(distinct k.object_id)=1 then min(k.object_id::text)::uuid end into target_id
   from public.hub_identity_keys k where k.tenant_id=tenant and k.identity_type='next_machine_article_number'
    and k.identity_value=item.companion and k.object_type='Project' and k.confidence=1;
   if target_id is distinct from result_id then raise exception 'Conflicting machine article %',item.companion;end if;
  end if;
  if exists(
   select 1 from public.hub_identity_keys k where k.tenant_id=tenant and k.identity_type='next_machine_article_number'
    and lower(trim(k.identity_value))=lower(item.article)
    and (k.object_id,k.object_type,k.identity_value,k.confidence) is distinct from (result_id,'Project',item.article,1::numeric)
  ) then raise exception 'Conflicting machine article %',item.article;end if;

  insert into public.hub_identity_keys(tenant_id,object_id,object_type,identity_type,identity_value,confidence)
  values(tenant,result_id,'Project','next_machine_article_number',item.article,1)
  on conflict do nothing;
 end loop;
end
$migration$;
