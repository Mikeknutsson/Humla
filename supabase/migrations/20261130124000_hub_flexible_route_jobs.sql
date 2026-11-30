alter table public.hub_route_jobs drop constraint hub_route_jobs_kind_check;
alter table public.hub_route_jobs add constraint hub_route_jobs_kind_check check (kind in ('known','fixed','flexible'));
alter table public.hub_route_jobs drop constraint hub_route_jobs_dates_chk;
alter table public.hub_route_jobs add constraint hub_route_jobs_dates_chk check (first_date <= last_date and (kind='flexible' or last_date-first_date<=366));
create or replace function public.hub_route_job_save_v1(
 p_tenant uuid,p_kind text,p_title text,p_customer text,p_origin text,p_destination text,
 p_first_date date,p_last_date date,p_weekdays integer[],p_start_time text,p_end_time text,
 p_equipment text,p_vehicle text,p_quantity integer,p_notes text,p_status text,
 p_object_id uuid default null
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare v_id uuid;
begin
 if auth.uid() is null or not exists(
   select 1 from public.hub_tenant_members m where m.user_id=auth.uid()
    and m.tenant_id=p_tenant and m.status='active' and m.role in ('owner','supervisor','transport_admin')
 ) then raise exception 'Behörighet saknas för körningsbanken'; end if;
 if p_kind not in ('known','fixed','flexible') or p_status not in ('available','planned','reserved','cancelled')
    or nullif(btrim(coalesce(p_title,'')),'') is null
    or nullif(btrim(coalesce(p_origin,'')),'') is null
    or nullif(btrim(coalesce(p_destination,'')),'') is null
    or p_first_date is null or p_last_date is null
    or p_last_date < p_first_date or (p_kind<>'flexible' and p_last_date - p_first_date > 366)
    or length(p_title)>160 or length(p_origin)>160 or length(p_destination)>160
    or length(coalesce(p_notes,''))>2500 or length(coalesce(p_customer,''))>160
    or length(coalesce(p_equipment,''))>80 or length(coalesce(p_vehicle,''))>32
    or (p_quantity is not null and (p_quantity<1 or p_quantity>999))
    or exists(select 1 from unnest(coalesce(p_weekdays,ARRAY[]::integer[])) x where x<1 or x>7)
    or (p_kind='fixed' and cardinality(coalesce(p_weekdays,ARRAY[]::integer[]))=0)
    or (p_kind='known' and p_first_date<>p_last_date)
    or (nullif(p_start_time,'') is not null and p_start_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    or (nullif(p_end_time,'') is not null and p_end_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
 then raise exception 'Ogiltiga uppgifter om körningen'; end if;
 v_id:=coalesce(p_object_id,gen_random_uuid());
 if p_object_id is null then
   insert into public.hub_objects(id,tenant_id,object_type,status,data,source_of_truth)
   values(v_id,p_tenant,'RouteJob','active',jsonb_build_object('title',p_title,'source','humla'),'humla');
 else
   if not exists(select 1 from public.hub_route_jobs j
      where j.object_id=p_object_id and j.tenant_id=p_tenant and j.source_system='humla') then
     raise exception 'Körningen saknas eller kan inte ändras'; end if;
   update public.hub_objects set data=jsonb_build_object('title',p_title,'source','humla'),
      version=version+1,updated_at=now() where id=v_id and tenant_id=p_tenant and object_type='RouteJob';
 end if;
 insert into public.hub_route_jobs
    (object_id,tenant_id,kind,title,customer,origin,destination,first_date,last_date,weekdays,
     start_time,end_time,equipment,vehicle,quantity,notes,status,created_by)
 values(v_id,p_tenant,p_kind,btrim(p_title),nullif(btrim(coalesce(p_customer,'')),''),
   btrim(p_origin),btrim(p_destination),p_first_date,p_last_date,coalesce(p_weekdays,ARRAY[]::integer[]),
   nullif(p_start_time,''),nullif(p_end_time,''),nullif(btrim(coalesce(p_equipment,'')),''),
   nullif(btrim(coalesce(p_vehicle,'')),''),
   p_quantity,nullif(btrim(coalesce(p_notes,'')),''),p_status,auth.uid())
 on conflict (object_id) do update set
   kind=excluded.kind,title=excluded.title,customer=excluded.customer,origin=excluded.origin,
   destination=excluded.destination,first_date=excluded.first_date,last_date=excluded.last_date,
   weekdays=excluded.weekdays,start_time=excluded.start_time,end_time=excluded.end_time,
   equipment=excluded.equipment,vehicle=excluded.vehicle,quantity=excluded.quantity,
   notes=excluded.notes,status=excluded.status,updated_at=now();
 return v_id;
end $$;
revoke all on function public.hub_route_job_save_v1(uuid,text,text,text,text,text,date,date,integer[],text,text,text,text,integer,text,text,uuid) from public,anon;
grant execute on function public.hub_route_job_save_v1(uuid,text,text,text,text,text,date,date,integer[],text,text,text,text,integer,text,text,uuid) to authenticated;
