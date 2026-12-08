create table public.hub_vehicle_card_profiles (
  tenant_id uuid not null references public.hub_tenants(id),
  name text not null check (length(name) between 1 and 80),
  options jsonb not null check (jsonb_typeof(options)='object'),
  updated_by uuid not null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id,name)
);

create table public.hub_vehicle_card_corrections (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.hub_tenants(id),
  object_id uuid not null references public.hub_objects(id),
  field text not null check (field in ('internal','make','model','type','year','euro','fuel','vin','inspection','inspectionResult','inspectionDue','protocolDate','brake','brakeDue','interlock','interlockDue')),
  value text not null check (length(value) between 1 and 140),
  evidence text not null check (length(evidence) between 3 and 240),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.hub_vehicle_card_corrections (tenant_id,object_id,field,id desc);

create table public.hub_vehicle_card_exports (
  tenant_id uuid not null references public.hub_tenants(id),
  id uuid not null,
  customer text not null check (length(customer) between 1 and 140),
  project text not null,
  reference text not null,
  vehicles jsonb not null check (jsonb_typeof(vehicles)='array'),
  version integer not null check (version>0),
  issued_at timestamptz not null default now(),
  issued_by uuid not null default auth.uid(),
  files jsonb not null check (jsonb_typeof(files)='array' and pg_column_size(files)<=24000000),
  primary key (tenant_id,id)
);
create index on public.hub_vehicle_card_exports (tenant_id,issued_at desc);

create table public.hub_vehicle_registry_snapshots (
  tenant_id uuid not null references public.hub_tenants(id),
  object_id uuid not null references public.hub_objects(id),
  connection_id uuid not null references public.hub_connections(id),
  fields jsonb not null check (jsonb_typeof(fields)='object'),
  synced_at timestamptz not null,
  primary key (tenant_id,object_id)
);
create table public.hub_vehicle_registry_runs (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.hub_tenants(id),
  connection_id uuid not null references public.hub_connections(id),
  started_at timestamptz not null default now(),
  state text not null check (state in ('ok','partial','error')),
  summary jsonb not null
);
create index on public.hub_vehicle_registry_runs (tenant_id,started_at desc);

alter table public.hub_vehicle_card_profiles enable row level security;
alter table public.hub_vehicle_card_corrections enable row level security;
alter table public.hub_vehicle_card_exports enable row level security;
alter table public.hub_vehicle_registry_snapshots enable row level security;
alter table public.hub_vehicle_registry_runs enable row level security;

revoke all on public.hub_vehicle_card_profiles,public.hub_vehicle_card_corrections,public.hub_vehicle_card_exports,
  public.hub_vehicle_registry_snapshots,public.hub_vehicle_registry_runs from public,anon,authenticated;
grant select,insert,update on public.hub_vehicle_card_profiles to authenticated;
grant select,insert on public.hub_vehicle_card_corrections,public.hub_vehicle_card_exports to authenticated;
grant select on public.hub_vehicle_registry_runs to authenticated;
grant select,insert,update on public.hub_vehicle_registry_snapshots to service_role;
grant select,insert on public.hub_vehicle_registry_runs to service_role;

create policy vehicle_card_profile_read on public.hub_vehicle_card_profiles for select to authenticated
  using (public.hub_can_use_vehicle_weights(tenant_id));
create policy vehicle_card_profile_insert on public.hub_vehicle_card_profiles for insert to authenticated
  with check (public.hub_can_use_vehicle_weights(tenant_id) and updated_by=(select auth.uid()));
create policy vehicle_card_profile_update on public.hub_vehicle_card_profiles for update to authenticated
  using (public.hub_can_use_vehicle_weights(tenant_id))
  with check (public.hub_can_use_vehicle_weights(tenant_id) and updated_by=(select auth.uid()));
create policy vehicle_card_correction_read on public.hub_vehicle_card_corrections for select to authenticated
  using (public.hub_can_use_vehicle_weights(tenant_id));
create policy vehicle_card_correction_insert on public.hub_vehicle_card_corrections for insert to authenticated
  with check (public.hub_has_permission(tenant_id,'kpi.manage') and created_by=(select auth.uid()) and exists (
    select 1 from public.hub_objects o where o.tenant_id=hub_vehicle_card_corrections.tenant_id
      and o.id=hub_vehicle_card_corrections.object_id and o.object_type='Vehicle'));
create policy vehicle_card_export_read on public.hub_vehicle_card_exports for select to authenticated
  using (public.hub_can_use_vehicle_weights(tenant_id));
create policy vehicle_card_export_insert on public.hub_vehicle_card_exports for insert to authenticated
  with check (public.hub_can_use_vehicle_weights(tenant_id) and issued_by=(select auth.uid()));
create policy vehicle_registry_runs_read on public.hub_vehicle_registry_runs for select to authenticated
  using (public.hub_has_permission(tenant_id,'hub.connections.manage') or public.hub_has_permission(tenant_id,'kpi.manage'));

-- Keep each observed field and its timestamp. A partial response never erases an earlier observation.
create function public.hub_merge_vehicle_registry(p_tenant uuid,p_connection uuid,p_rows jsonb,p_observed timestamptz)
returns void language sql set search_path='' as $$
  insert into public.hub_vehicle_registry_snapshots as s (tenant_id,object_id,connection_id,fields,synced_at)
  select p_tenant,o.id,p_connection,r.fields,p_observed
  from jsonb_to_recordset(p_rows) r(object_id uuid,fields jsonb)
  join public.hub_objects o on o.id=r.object_id and o.tenant_id=p_tenant and o.object_type='Vehicle'
  join public.hub_connections c on c.id=p_connection and c.tenant_id=p_tenant and c.connector_type='fordonskontrollen'
  on conflict (tenant_id,object_id) do update
    set fields=s.fields||excluded.fields, synced_at=excluded.synced_at,connection_id=excluded.connection_id
    where excluded.synced_at>=s.synced_at
$$;
revoke all on function public.hub_merge_vehicle_registry(uuid,uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.hub_merge_vehicle_registry(uuid,uuid,jsonb,timestamptz) to service_role;

create function private.hub_vehicle_card_catalog(p_tenant uuid,p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare weights jsonb;
begin
  if auth.uid() is null or not coalesce(public.hub_can_use_vehicle_weights(p_tenant),false) then
    raise exception 'permission_denied' using errcode='42501';
  end if;
  weights:=private.hub_vehicle_weight_workspace(p_tenant);
  return jsonb_build_object('weights',weights,'assets',(
    select coalesce(jsonb_agg(jsonb_build_object('id',c.object_id,'reg',c.data->>'registration_number',
      'internal',c.data->>'internal_ref','make',c.data->>'make','model',c.data->>'model','type',c.data->>'vehicle_type',
      'vin',c.data->>'vin',
      'basicAt',coalesce(c.data->'fordonskontroll'->>'updated_at',c.last_observed_at::text),
      'syncedAt',s.synced_at,'registry',coalesce(s.fields,'{}'),
      'manual',coalesce(m.fields,'{}'),'documents',coalesce(d.documents,'[]'))
      order by c.data->>'registration_number'),'[]')
    from public.hub_fleet_asset_cards c
    left join public.hub_vehicle_registry_snapshots s on s.tenant_id=c.tenant_id and s.object_id=c.object_id
    left join lateral (
      select jsonb_object_agg(f.field,jsonb_build_object('value',f.value,'source',f.evidence,'at',f.created_at)) fields
      from (select distinct on (h.field) h.field,h.value,h.evidence,h.created_at
        from public.hub_vehicle_card_corrections h where h.tenant_id=c.tenant_id and h.object_id=c.object_id
        order by h.field,h.id desc) f
    ) m on true
    left join lateral (
      select jsonb_agg(jsonb_build_object('id',x.id,'name',x.filename,'type',x.document_type) order by x.created_at desc) documents
      from public.hub_documents x where x.tenant_id=c.tenant_id and x.object_id=c.object_id
        and x.mime_type='application/pdf' and x.storage_provider='supabase'
        and x.document_type in ('inspection_protocol','brake_test','interlock_certificate','registration_certificate','technical_vehicle_document','vehicle_certificate')
    ) d on true
    where c.tenant_id=p_tenant and c.status='active' and c.asset_type='Vehicle'
      and c.data->>'registration_number' ~ '^[A-Z]{3}[0-9]{2}[A-Z0-9]$'
      and c.data->>'active' is distinct from 'false' and c.data->>'in_use' is distinct from 'false'
      and c.data->'fordonskontroll'->>'archived' is distinct from 'true'
  ),'units',(
    select coalesce(jsonb_agg(jsonb_build_object('truck',p.payload->>'main_vehicle',
      'registrations',p.payload->'registrations','area',case
        when p.payload->>'main_vehicle' in ('WCF22U','LZP91Z','HGL39H') and g.name='Bygg & Anläggning'
          then 'Asfaltskörning'
        else g.name end)),'[]')
    from public.kpi_unit_periods p
    left join public.kpi_business_groups g on g.tenant_id=p.tenant_id and g.id::text=p.payload->>'business_group_id'
    where p.tenant_id=p_tenant and p_day between p.valid_from and coalesce(p.valid_to,'infinity'::date)
      and p.payload->>'enabled'='true' and p.payload->>'unit_type' in ('vehicle','compound')
  ));
end $$;
create function public.hub_vehicle_card_catalog(p_tenant uuid,p_day date)
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.hub_vehicle_card_catalog(p_tenant,p_day)
$$;
revoke all on function private.hub_vehicle_card_catalog(uuid,date),public.hub_vehicle_card_catalog(uuid,date) from public,anon,authenticated;
grant execute on function private.hub_vehicle_card_catalog(uuid,date),public.hub_vehicle_card_catalog(uuid,date) to authenticated;

create function private.hub_vehicle_registry_tick(p_force boolean default false,p_asset_ids uuid[] default null)
returns bigint[] language plpgsql security definer set search_path='' as $$
declare c record; k text; requests bigint[]:='{}'; request_id bigint;
begin
  if not p_force and extract(hour from now() at time zone 'Europe/Stockholm')<>3 then return requests; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name='humla_worker_key' limit 1;
  if nullif(k,'') is null then raise exception 'Worker key unavailable'; end if;
  for c in select h.id,h.tenant_id from public.hub_connections h
    where h.connector_type='fordonskontrollen' and h.status in ('active','error')
      and not exists(select 1 from public.hub_connection_sync_settings s where s.connection_id=h.id and not s.enabled)
      and (p_force or not exists(select 1 from public.hub_vehicle_registry_runs r where r.connection_id=h.id
        and (r.started_at at time zone 'Europe/Stockholm')::date=(now() at time zone 'Europe/Stockholm')::date
        and coalesce(r.summary->>'manual','false')='false'))
  loop
    select net.http_post(
      url:='https://vuurtaafxvevbhdzgttq.supabase.co/functions/v1/fordonskontrollen-technical-weights',
      headers:=jsonb_build_object('Content-Type','application/json','x-humla-worker-key',k),
      body:=jsonb_strip_nulls(jsonb_build_object('tenantId',c.tenant_id,'persist',true,'assetIds',p_asset_ids)),
      timeout_milliseconds:=65000
    ) into request_id;
    requests:=array_append(requests,request_id);
  end loop;
  return requests;
end $$;
revoke all on function private.hub_vehicle_registry_tick(boolean,uuid[]) from public,anon,authenticated;

select cron.schedule('humla-fordonskontrollen-technical','15 * * * *','select private.hub_vehicle_registry_tick();');

alter table public.hub_vehicle_card_exports add column file_names text[] not null default '{}';
create function private.hub_vehicle_card_version()
returns trigger language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.tenant_id::text||lower(new.customer)||lower(new.project)||lower(new.reference)||new.vehicles::text,0));
  select coalesce(max(x.version),0)+1 into new.version
  from public.hub_vehicle_card_exports x where x.tenant_id=new.tenant_id
    and lower(x.customer)=lower(new.customer) and lower(x.project)=lower(new.project)
    and lower(x.reference)=lower(new.reference) and x.vehicles=new.vehicles;
  select array_agg(v->>'name' order by i) into new.file_names from jsonb_array_elements(new.files) with ordinality f(v,i);
  return new;
end $$;
revoke all on function private.hub_vehicle_card_version() from public,anon,authenticated;
create trigger hub_vehicle_card_version before insert on public.hub_vehicle_card_exports
for each row execute function private.hub_vehicle_card_version();

create function private.hub_vehicle_registry_weights(p_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.hub_can_use_vehicle_weights(p_tenant),false) then
    raise exception 'permission_denied' using errcode='42501';
  end if;
  return coalesce((
    select jsonb_object_agg(r.object_id::text,r.fields)
    from public.hub_vehicle_registry_snapshots r where r.tenant_id=p_tenant
  ),'{}'::jsonb);
end $$;
create function public.hub_vehicle_registry_weights(p_tenant uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.hub_vehicle_registry_weights(p_tenant)
$$;
revoke all on function private.hub_vehicle_registry_weights(uuid),public.hub_vehicle_registry_weights(uuid) from public,anon,authenticated;
grant execute on function private.hub_vehicle_registry_weights(uuid),public.hub_vehicle_registry_weights(uuid) to authenticated;

-- Move the registration and its cost-driving project together in the normal authenticated
-- unit writer. Both changes roll back if either revision has changed.
create function private.hub_move_standalone_trailer(p_tenant uuid,p_source uuid,p_target uuid,p_day date)
returns void language plpgsql security definer set search_path='' as $$
declare src public.kpi_units; dst public.kpi_units; a public.kpi_unit_periods; b public.kpi_unit_periods;
  trailer text; truck text; projects jsonb;
begin
  if auth.uid() is null or not public.hub_has_permission(p_tenant,'kpi.manage') then
    raise exception 'KPI-administratör krävs' using errcode='42501';
  end if;
  if p_source=p_target or p_day is null or p_day<(now() at time zone 'Europe/Stockholm')::date then
    raise exception 'Välj två olika enheter och ett giltigt ändringsdatum';
  end if;
  perform 1 from public.kpi_units where tenant_id=p_tenant and id in (p_source,p_target) order by id for update;
  select * into src from public.kpi_units where tenant_id=p_tenant and id=p_source;
  select * into dst from public.kpi_units where tenant_id=p_tenant and id=p_target;
  select * into a from public.kpi_unit_periods where tenant_id=p_tenant and unit_id=p_source order by valid_from desc limit 1;
  select * into b from public.kpi_unit_periods where tenant_id=p_tenant and unit_id=p_target order by valid_from desc limit 1;
  if src.id is null or dst.id is null or a.id is null or b.id is null
    or a.valid_from>=p_day or b.valid_from>=p_day or a.valid_to is not null or b.valid_to is not null
    or a.payload->>'enabled' is distinct from 'true' or b.payload->>'enabled' is distinct from 'true'
    or jsonb_array_length(a.payload->'registrations')<>1 or jsonb_array_length(b.payload->'registrations')<>1
    or jsonb_array_length(a.payload->'employees')<>0 or a.payload->>'unit_type' is distinct from 'vehicle'
    or b.payload->>'unit_type' is distinct from 'vehicle' then
    raise exception 'Flytten kräver en separat aktiv släpenhet och en aktiv enkelbil utan framtida ändringar';
  end if;
  trailer:=a.payload->'registrations'->>0;
  truck:=b.payload->'registrations'->>0;
  if (select count(*) from public.hub_fleet_asset_cards c where c.tenant_id=p_tenant and c.status='active' and c.asset_type='Vehicle'
      and c.data->>'registration_number'=trailer and c.data->>'vehicle_type'='Släpvagn')<>1
    or (select count(*) from public.hub_fleet_asset_cards c where c.tenant_id=p_tenant and c.status='active' and c.asset_type='Vehicle'
      and c.data->>'registration_number'=truck and c.data->>'vehicle_type'='Lastbil')<>1 then
    raise exception 'Bilens eller släpets Humla-identitet är inte entydig';
  end if;
  if exists(select 1 from public.kpi_unit_periods x where x.tenant_id=p_tenant
    and x.unit_id not in (p_source,p_target) and coalesce(x.valid_to,'infinity')>=p_day
    and x.payload->>'enabled'='true' and (x.payload->'registrations' ?| array[trailer,truck]
      or exists(select 1 from jsonb_array_elements_text(a.payload->'projects') z(project) where x.payload->'projects' ? z.project))) then
    raise exception 'Släpet, bilen eller släpets projekt har en överlappande aktiv enhetskoppling';
  end if;
  select coalesce(jsonb_agg(distinct v order by v),'[]') into projects
  from jsonb_array_elements_text((a.payload->'projects')||(b.payload->'projects')) v;
  perform public.hub_kpi_save_unit_v2(p_tenant,a.payload||jsonb_build_object('valid_from',p_day,'valid_to',null,'enabled',false,
    'trailer_moved_to',dst.id),src.id,src.revision);
  perform public.hub_kpi_save_unit_v2(p_tenant,b.payload||jsonb_build_object('valid_from',p_day,'valid_to',null,'unit_type','compound',
    'registrations',jsonb_build_array(truck,trailer),'projects',projects,'trailer_moved_from',src.id),dst.id,dst.revision);
end $$;
create function public.hub_move_standalone_trailer(p_tenant uuid,p_source uuid,p_target uuid,p_day date)
returns void language sql set search_path='' as $$
  select private.hub_move_standalone_trailer(p_tenant,p_source,p_target,p_day)
$$;
revoke all on function private.hub_move_standalone_trailer(uuid,uuid,uuid,date),public.hub_move_standalone_trailer(uuid,uuid,uuid,date) from public,anon,authenticated;
grant execute on function private.hub_move_standalone_trailer(uuid,uuid,uuid,date),public.hub_move_standalone_trailer(uuid,uuid,uuid,date) to authenticated;
