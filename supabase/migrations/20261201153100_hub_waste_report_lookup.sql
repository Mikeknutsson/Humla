create table private.hub_waste_report_sources (
  tenant_id uuid not null references public.hub_tenants(id),
  project_object_id uuid not null references public.hub_objects(id),
  source_library_id text not null check (source_library_id ~ '^libfile[_-][a-f0-9]+$'),
  source_sha256 text not null check (source_sha256 ~ '^[a-f0-9]{64}$'),
  report_date date not null,
  report_version text not null,
  report_fields jsonb not null,
  report_rows jsonb not null check (jsonb_typeof(report_rows) = 'array' and jsonb_array_length(report_rows) > 0),
  imported_at timestamptz not null default now(),
  primary key (tenant_id, project_object_id, source_sha256)
);
alter table private.hub_waste_report_sources enable row level security;
revoke all on private.hub_waste_report_sources from public, anon, authenticated;

create function private.hub_waste_report_lookup(p_tenant uuid, p_project_number text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  project_id uuid;
  project_name text;
  project_data jsonb;
  source private.hub_waste_report_sources%rowtype;
  matched_rows jsonb;
begin
  if auth.uid() is null or not (
    public.hub_has_permission(p_tenant, 'kpi.manage')
    or (
      public.hub_has_permission(p_tenant, 'transport.workspace.manage')
      and public.hub_has_permission(p_tenant, 'transport.documents.use')
    )
  ) then
    raise exception 'Behörighet för Transportledning krävs.' using errcode = '42501';
  end if;
  if p_project_number is null or p_project_number !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,34}$' then
    raise exception 'Ogiltigt projektnummer.' using errcode = '22023';
  end if;

  select o.id, o.data into project_id, project_data
  from public.hub_identity_keys k
  join public.hub_objects o on o.tenant_id = k.tenant_id
    and o.id = public.hub_resolve_canonical_object_v1(k.tenant_id, k.object_id)
    and o.object_type = 'Project'
  where k.tenant_id = p_tenant and k.object_type = 'Project'
    and k.identity_type = 'next_project_number' and k.confidence = 1
    and k.identity_value = p_project_number;

  select r.project_name into project_name from public.kpi_next_project_register r
  where r.tenant_id = p_tenant and r.project_number = p_project_number;

  project_name := coalesce(nullif(project_data->>'display_name',''), project_name);
  if project_name is null then return null; end if;

  if project_id is not null then
    select s.* into source from private.hub_waste_report_sources s
    where s.tenant_id = p_tenant and s.project_object_id = project_id
    order by s.report_date desc, s.imported_at desc, s.source_sha256 desc limit 1;

    if found then
      return jsonb_build_object('source','archive','libraryId',source.source_library_id,
        'fields', jsonb_build_object('projectName',project_name,'projectNumber',p_project_number,
          'date',source.report_date,'version',source.report_version) || source.report_fields,
        'rows',source.report_rows);
    end if;
  end if;

  -- Only use explicitly confirmed project links, never a coinciding order number.
  select coalesce(jsonb_agg(jsonb_build_object(
    'date',(e.occurred_at at time zone 'Europe/Stockholm')::date,
    'fraction',e.material_name,
    'code',coalesce(e.raw_payload->>'ewc_code', e.raw_payload->>'avfallskod', e.material_code),
    'weight',e.net_weight_kg::text,'receiver',e.facility_name,
    'registration',e.vehicle_registration,'reference',e.ticket_number
  ) order by e.occurred_at,e.id),'[]'::jsonb) into matched_rows
  from public.hub_weighing_events e
  where project_id is not null and e.tenant_id = p_tenant
    and e.direction = 'in' and e.net_weight_kg > 0
    and e.measurement_status in ('observed','verified','corrected')
    and coalesce(e.source_metadata->>'review_required','false') <> 'true'
    and exists (
      select 1 from public.hub_weighing_matches m
      where m.tenant_id = e.tenant_id and m.weighing_event_id = e.id
        and m.target_type = 'Project' and m.match_status = 'matched' and m.confidence = 1
        and public.hub_resolve_canonical_object_v1(m.tenant_id,m.target_object_id) = project_id
    );

  return jsonb_build_object('source','weighing',
    'fields', jsonb_build_object('projectNumber',p_project_number,'projectName',project_name,
      'customer',coalesce(project_data->>'customer_name',''),'address',coalesce(project_data->>'worksite_address','')),
    'rows',matched_rows);
end;
$$;

create function public.hub_waste_report_lookup(p_tenant uuid, p_project_number text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.hub_waste_report_lookup(p_tenant,p_project_number);
$$;
revoke all on function private.hub_waste_report_lookup(uuid,text), public.hub_waste_report_lookup(uuid,text)
  from public, anon, authenticated;
grant execute on function private.hub_waste_report_lookup(uuid,text), public.hub_waste_report_lookup(uuid,text)
  to authenticated;
