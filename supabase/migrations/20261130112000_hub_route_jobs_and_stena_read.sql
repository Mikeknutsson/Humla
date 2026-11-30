
-- Gemensam körningsbank: manuella/kända och fasta uppdrag.
-- Varje körning ägs av ett kanoniskt objekt i Hub (CORE-001).
create table if not exists public.hub_route_jobs (
 object_id uuid primary key references public.hub_objects(id) on delete cascade,
 tenant_id uuid not null,
 kind text not null check (kind in ('known','fixed')),
 title text not null,
 customer text,
 origin text not null,
 destination text not null,
 first_date date not null,
 last_date date not null,
 weekdays integer[] not null default '{}',
 start_time text,
 end_time text,
 equipment text,
 vehicle text,
 quantity integer,
 notes text,
 status text not null default 'planned' check (status in ('available','planned','reserved','cancelled')),
 source_system text not null default 'humla',
 source_reference text,
 created_by uuid,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint hub_route_jobs_dates_chk check (first_date <= last_date and last_date - first_date <= 366),
 constraint hub_route_jobs_quantity_chk check (quantity is null or (quantity between 1 and 999)),
 constraint hub_route_jobs_times_chk check (
   (start_time is null or start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') and
   (end_time is null or end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
 )
);
create index if not exists hub_route_jobs_tenant_dates_idx on public.hub_route_jobs(tenant_id,first_date,last_date);
alter table public.hub_route_jobs enable row level security;
drop policy if exists hub_route_jobs_transport_read on public.hub_route_jobs;
create policy hub_route_jobs_transport_read on public.hub_route_jobs
 for select to authenticated
 using (exists(select 1 from public.hub_tenant_members m
   where m.tenant_id=hub_route_jobs.tenant_id and m.user_id=(select auth.uid())
   and m.status='active' and m.role in ('owner','supervisor','transport_admin')));
grant select on public.hub_route_jobs to authenticated;

-- Läsbehörighet endast för Stenas anbudsrapporter i Gmail-inkorgen.
drop policy if exists hub_gmail_stena_route_read on public.hub_gmail_attachments;
create policy hub_gmail_stena_route_read on public.hub_gmail_attachments
 for select to authenticated
 using (filename='Rapport.xlsx'
   and lower(coalesce(subject,'')) like '%nbud%'
   and status='stored'
   and exists(select 1 from public.hub_tenant_members m
     where m.tenant_id=hub_gmail_attachments.tenant_id and m.user_id=(select auth.uid())
       and m.status='active' and m.role in ('owner','supervisor','transport_admin')));

-- Supabase Storage: medlemmar får endast öppna rapportfilerna, inte alla mejlbilagor.
drop policy if exists hub_route_stena_report_object_read on storage.objects;
create policy hub_route_stena_report_object_read on storage.objects
 for select to authenticated
 using (bucket_id='hub-documents' and exists(
   select 1 from public.hub_documents d
   join public.hub_gmail_attachments a on a.document_id=d.id and a.tenant_id=d.tenant_id
   join public.hub_tenant_members m on m.tenant_id=d.tenant_id
   where d.storage_reference=storage.objects.name
     and a.filename='Rapport.xlsx' and lower(coalesce(a.subject,'')) like '%nbud%'
     and a.status='stored' and m.user_id=(select auth.uid())
     and m.status='active' and m.role in ('owner','supervisor','transport_admin')
 ));

-- Skrivningar sker i en enda transaktion via en rättighetskontrollerad RPC.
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
 if p_kind not in ('known','fixed') or p_status not in ('available','planned','reserved','cancelled')
    or nullif(btrim(coalesce(p_title,'')),'') is null
    or nullif(btrim(coalesce(p_origin,'')),'') is null
    or nullif(btrim(coalesce(p_destination,'')),'') is null
    or p_first_date is null or p_last_date is null
    or p_last_date < p_first_date or p_last_date - p_first_date > 366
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
