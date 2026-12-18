
create table public.hub_fill_sites (
 id uuid primary key references public.hub_objects(id),
 tenant_id uuid not null references public.hub_tenants(id),
 name text not null, case_number text not null, decision_date date not null, valid_until date not null,
 volume_limit_m3 numeric(14,3) not null check(volume_limit_m3>0),
 previous_volume_m3 numeric(14,3) check(previous_volume_m3>=0),
 volume_basis_reference text not null default '',
 start_confirmed_on date, start_reference text not null default '',
 sampling_reference text not null default '',
 conditions jsonb not null default '[]'::jsonb check(jsonb_typeof(conditions)='array'),
 routine text not null default '',
 unique(tenant_id,id), unique(tenant_id,case_number)
);
create table public.hub_fill_stages (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, site_id uuid not null,
 name text not null check(length(btrim(name)) between 1 and 150),
 area_m2 numeric(12,2) not null check(area_m2>0 and area_m2<=10000),
 stripped_on date, started_on date not null, completed_on date, notified_on date,
 covered_during_season boolean not null default false,
 map_reference text not null default '', notes text not null default '',
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 foreign key(tenant_id,site_id) references public.hub_fill_sites(tenant_id,id), unique(tenant_id,site_id,id),
 check(completed_on is null or completed_on>=started_on),
 check(stripped_on is null or not (extract(month from stripped_on) between 4 and 6))
);
create unique index hub_fill_stage_active on public.hub_fill_stages(tenant_id,site_id) where completed_on is null;
create table public.hub_fill_analyses (
 id uuid primary key, tenant_id uuid not null, site_id uuid not null,
 project_id uuid references public.hub_objects(id), origin text not null check(length(btrim(origin)) between 1 and 500),
 sample_date date not null, report_ref text not null check(length(btrim(report_ref)) between 1 and 200),
 material text not null, lot text not null default '', lab text not null default '',
 accredited boolean not null default false, sampler text not null default '',
 method text not null default '', parameters text not null default '',
 result text not null default 'unreviewed' check(result in ('unreviewed','km','over_km','other')),
 consultation_on date, consultation_ref text not null default '', notes text not null default '',
 filename text not null, storage_path text not null unique,
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 foreign key(tenant_id,site_id) references public.hub_fill_sites(tenant_id,id),
 unique(tenant_id,site_id,id),
 check(storage_path=tenant_id::text||'/'||site_id::text||'/'||id::text||'.pdf'),
 check(length(filename) between 1 and 255),
 check(consultation_on is null or length(btrim(consultation_ref))>0)
);
create table public.hub_fill_deliveries (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, site_id uuid not null,
 stage_id uuid, analysis_id uuid, project_id uuid references public.hub_objects(id),
 delivered_on date not null, origin text not null check(length(btrim(origin)) between 1 and 500),
 material text not null check(material in ('schakt','betong','tegel','annat')),
 tonnes numeric(14,3) check(tonnes>=0), volume_m3 numeric(14,3) check(volume_m3>=0),
 volume_basis text not null default '', source_ref text not null default '',
 visual_check boolean not null default false, contamination_indicated boolean not null default false,
 disposition text not null check(disposition in ('received','placed','held','rejected','historical')),
 reclassification text not null default '', notes text not null default '',
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 foreign key(tenant_id,site_id) references public.hub_fill_sites(tenant_id,id),
 foreign key(tenant_id,site_id,analysis_id) references public.hub_fill_analyses(tenant_id,site_id,id),
 foreign key(tenant_id,site_id,stage_id) references public.hub_fill_stages(tenant_id,site_id,id),
 check(disposition<>'placed' or (volume_m3 is not null and volume_m3>0 and stage_id is not null and visual_check and not contamination_indicated and material<>'annat'))
);
create index hub_fill_deliveries_period on public.hub_fill_deliveries(tenant_id,site_id,delivered_on);
create index hub_fill_deliveries_analysis on public.hub_fill_deliveries(tenant_id,site_id,analysis_id);
create index hub_fill_analyses_period on public.hub_fill_analyses(tenant_id,site_id,sample_date);
alter table public.hub_fill_sites enable row level security;
alter table public.hub_fill_stages enable row level security;
alter table public.hub_fill_analyses enable row level security;
alter table public.hub_fill_deliveries enable row level security;
revoke all on public.hub_fill_sites,public.hub_fill_stages,public.hub_fill_analyses,public.hub_fill_deliveries from public,anon,authenticated;
grant select on public.hub_fill_sites,public.hub_fill_stages,public.hub_fill_analyses,public.hub_fill_deliveries to authenticated;
grant update(previous_volume_m3,volume_basis_reference,start_confirmed_on,start_reference,sampling_reference) on public.hub_fill_sites to authenticated;
grant insert,update on public.hub_fill_stages,public.hub_fill_analyses,public.hub_fill_deliveries to authenticated;
create policy hub_fill_sites_read on public.hub_fill_sites for select to authenticated using (public.hub_has_permission(tenant_id,'kpi.manage'));
create policy hub_fill_sites_update on public.hub_fill_sites for update to authenticated using (public.hub_has_permission(tenant_id,'kpi.manage')) with check (public.hub_has_permission(tenant_id,'kpi.manage'));
create policy hub_fill_stages_read on public.hub_fill_stages for select to authenticated using (public.hub_has_permission(tenant_id,'kpi.manage'));
create policy hub_fill_stages_insert on public.hub_fill_stages for insert to authenticated with check(public.hub_has_permission(tenant_id,'kpi.manage') and created_by=(select auth.uid()));
create policy hub_fill_stages_update on public.hub_fill_stages for update to authenticated using(public.hub_has_permission(tenant_id,'kpi.manage')) with check(public.hub_has_permission(tenant_id,'kpi.manage'));
create policy hub_fill_analyses_read on public.hub_fill_analyses for select to authenticated using(public.hub_has_permission(tenant_id,'kpi.manage'));
create policy hub_fill_analyses_insert on public.hub_fill_analyses for insert to authenticated with check(public.hub_has_permission(tenant_id,'kpi.manage') and created_by=(select auth.uid()) and (project_id is null or exists(select 1 from public.hub_objects o where o.id=project_id and o.tenant_id=hub_fill_analyses.tenant_id and o.object_type='Project')));
create policy hub_fill_analyses_update on public.hub_fill_analyses for update to authenticated using(public.hub_has_permission(tenant_id,'kpi.manage')) with check(public.hub_has_permission(tenant_id,'kpi.manage') and (project_id is null or exists(select 1 from public.hub_objects o where o.id=project_id and o.tenant_id=hub_fill_analyses.tenant_id and o.object_type='Project')));
create policy hub_fill_deliveries_read on public.hub_fill_deliveries for select to authenticated using(public.hub_has_permission(tenant_id,'kpi.manage'));
create policy hub_fill_deliveries_insert on public.hub_fill_deliveries for insert to authenticated with check(public.hub_has_permission(tenant_id,'kpi.manage') and created_by=(select auth.uid()) and (project_id is null or exists(select 1 from public.hub_objects o where o.id=project_id and o.tenant_id=hub_fill_deliveries.tenant_id and o.object_type='Project')));
create policy hub_fill_deliveries_update on public.hub_fill_deliveries for update to authenticated using(public.hub_has_permission(tenant_id,'kpi.manage')) with check(public.hub_has_permission(tenant_id,'kpi.manage') and (project_id is null or exists(select 1 from public.hub_objects o where o.id=project_id and o.tenant_id=hub_fill_deliveries.tenant_id and o.object_type='Project')));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('fill-analyses','fill-analyses',false,52428800,array['application/pdf']);
create policy fill_analysis_file_read on storage.objects for select to authenticated using (
 bucket_id='fill-analyses' and exists(select 1 from public.hub_fill_sites s
 where s.tenant_id::text=(storage.foldername(name))[1] and s.id::text=(storage.foldername(name))[2]
 and public.hub_has_permission(s.tenant_id,'kpi.manage'))
);
create policy fill_analysis_file_insert on storage.objects for insert to authenticated with check (
 bucket_id='fill-analyses' and storage.extension(name)='pdf' and cardinality(storage.foldername(name))=2
 and exists(select 1 from public.hub_fill_sites s where s.tenant_id::text=(storage.foldername(name))[1]
 and s.id::text=(storage.foldername(name))[2] and public.hub_has_permission(s.tenant_id,'kpi.manage'))
);
