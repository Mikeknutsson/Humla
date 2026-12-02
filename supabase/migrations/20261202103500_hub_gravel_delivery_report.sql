create table private.hub_gravel_archive_receipts (
  tenant_id uuid not null,
  project_object_id uuid not null,
  source_sha256 text not null,
  weighing_event_id uuid not null references public.hub_weighing_events(id),
  page_index integer not null check (page_index >= 0),
  primary key (tenant_id, project_object_id, weighing_event_id),
  foreign key (tenant_id, project_object_id, source_sha256)
    references private.hub_waste_report_sources(tenant_id, project_object_id, source_sha256)
);
alter table private.hub_gravel_archive_receipts enable row level security;
revoke all on private.hub_gravel_archive_receipts from public, anon, authenticated;

create function private.hub_gravel_report(p_tenant uuid, p_number text, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  project_id uuid;
  project_name text;
  project_data jsonb;
  result jsonb;
  material_pattern constant text := '(^|[^[:alpha:]])(makadam|bärlager|slitlager|förstärkningslager|stenmjöl|bergkross|berglager|bärlgrus|grus|naturgrus|singel|grovfyll|finfyll|frånharp|fyllnadsmaterial|krossmaterial|asfaltskross|betongkross|råberg|sprängsten|sand|sättsand|fogsand|bollgrus|gårdsgrus|sättgrus|väggrus|grusmaterial|dräneringsgrus|grusfyll|stenkross|krossgrus|rörgravsgrus|siktgrus|gjutgrus|bergmaterial|vägmakadam|banmakadam)([^[:alpha:]]|$)';
begin
  if auth.uid() is null or not (
    public.hub_has_permission(p_tenant,'kpi.manage') or
    (public.hub_has_permission(p_tenant,'transport.workspace.manage')
    and public.hub_has_permission(p_tenant,'transport.documents.use'))
  ) then raise exception 'Behörighet för Transportledning krävs.' using errcode = '42501'; end if;
  if p_number is null or p_number !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,34}$'
    or (p_from is not null and p_to is not null and p_from > p_to)
  then raise exception 'Ogiltigt projekt eller period.' using errcode = '22023'; end if;

  select o.id,o.data into project_id,project_data
  from public.hub_identity_keys k join public.hub_objects o
    on o.tenant_id=k.tenant_id and o.id=public.hub_resolve_canonical_object_v1(k.tenant_id,k.object_id)
    and o.object_type='Project'
  where k.tenant_id=p_tenant and k.object_type='Project' and k.confidence=1
    and k.identity_type='next_project_number' and k.identity_value=p_number;
  select r.project_name into project_name from public.kpi_next_project_register r
  where r.tenant_id=p_tenant and r.project_number=p_number;
  project_name := coalesce(nullif(project_data->>'display_name',''),project_name);
  if project_name is null then return null; end if;

  with order_rows as materialized (
    select r.batch_id,r.row_number,r.id,r.occurred_on,r.vehicle_registration,r.source_data,
      trim(r.source_data->>'Ordernummer') order_number,
      trim(r.source_data->>'Artikelnamn') material,
      replace(regexp_replace(r.source_data->>'Kvantitet','[[:space:]]','','g'),',','.') qty,
      lower(trim(r.source_data->>'Enhet')) unit
    from public.kpi_import_rows r
    where r.tenant_id=p_tenant and r.data_kind='revenue' and r.source_data ? 'Ordernummer'
      and p_number in (
        split_part(regexp_replace(trim(r.source_data->>'Littranummer'),'[[:space:]]+[-–][[:space:]]+',' - '),' - ',1),
        split_part(regexp_replace(trim(r.source_data->>'Projekt'),'[[:space:]]+[-–][[:space:]]+',' - '),' - ',1)
      )
      and trim(r.source_data->>'Ordernummer') ~ '^[0-9]{1,16}$'
      and (p_from is null or r.occurred_on >= p_from) and (p_to is null or r.occurred_on <= p_to)
  ), orders as (
    select order_number,
      case when count(distinct nullif(trim(source_data->>'Kundnamn'),''))=1 then min(nullif(trim(source_data->>'Kundnamn'),'')) end customer
    from order_rows group by order_number
  ), invoice_candidates as (
    select r.*,
      case when qty ~ '^-?[0-9]{1,10}(\.[0-9]{1,6})?$' then round(qty::numeric * case when unit in ('t','ton') then 1000 else 1 end,3) end kg,
      case when trim(source_data->>'ExterntDokumentnummer') ~ '^[A-Za-z0-9._/-]{1,45}$'
        then trim(source_data->>'ExterntDokumentnummer') end invoice_reference,
      row_number() over (
        partition by batch_id,order_number,occurred_on,material,qty,unit,coalesce(vehicle_registration,'')
        order by row_number,id
      ) occurrence
    from order_rows r
    where lower(trim(source_data->>'Orderstatus'))='invoiced'
      and occurred_on is not null and unit in ('kg','t','ton')
      and material ~* material_pattern
      and material !~* '(tippavgift|deponi|mottagning|inköp|avfall|transportavgift|frakttillägg)'
  ), invoices as (
    select distinct on (order_number,occurred_on,material,kg,coalesce(vehicle_registration,''),occurrence) *
    from invoice_candidates
    where kg is not null and kg <> 0
    order by order_number,occurred_on,material,kg,coalesce(vehicle_registration,''),occurrence,
      invoice_reference nulls last,id
  ), receipt_rows as (
    select e.id,e.ticket_number,e.order_reference,e.vehicle_registration,e.facility_name,e.material_name,e.net_weight_kg,
      (e.occurred_at at time zone 'Europe/Stockholm')::date occurred_on,
      a.page_index,s.source_library_id,s.receipt_bundle,d.id document_id
    from public.hub_weighing_events e
    left join private.hub_gravel_archive_receipts a on a.tenant_id=e.tenant_id and a.project_object_id=project_id
      and a.weighing_event_id=e.id
    left join private.hub_waste_report_sources s on s.tenant_id=a.tenant_id and s.project_object_id=a.project_object_id
      and s.source_sha256=a.source_sha256 and s.receipt_bundle is not null
    left join lateral (
      select doc.id from public.hub_documents doc where doc.tenant_id=e.tenant_id and doc.object_id=e.humla_object_id
        and doc.document_type in ('weigh_ticket','weighing_ticket','delivery_receipt','delivery_note')
        and doc.storage_provider='supabase' and doc.mime_type in ('application/pdf','image/jpeg','image/png')
        and doc.storage_reference like p_tenant::text || '/%'
      order by doc.id limit 1
    ) d on true
    where e.tenant_id=p_tenant and e.direction='out' and e.net_weight_kg>0
      and e.ticket_number is not null and e.material_name ~* material_pattern
      and coalesce(e.source_metadata->>'review_required','false')<>'true'
      and e.measurement_status in ('observed','verified','corrected')
      and (p_from is null or e.occurred_at >= (p_from::timestamp at time zone 'Europe/Stockholm'))
      and (p_to is null or e.occurred_at < ((p_to+1)::timestamp at time zone 'Europe/Stockholm'))
      and (s.receipt_bundle is not null
        or exists (select 1 from public.hub_weighing_matches m where m.tenant_id=e.tenant_id
          and m.weighing_event_id=e.id and m.target_type='Project' and m.match_status='matched' and m.confidence=1
          and public.hub_resolve_canonical_object_v1(m.tenant_id,m.target_object_id)=project_id))
  )
  select jsonb_build_object(
    'number',p_number,'name',project_name,
    'customer',coalesce(project_data->>'customer_name',(select case when count(distinct customer)=1 then min(customer) end from orders),''),
    'address',coalesce(project_data->>'worksite_address',''),
    'invoices',coalesce((select jsonb_agg(jsonb_build_object(
      'date',i.occurred_on,'order',i.order_number,'material',left(i.material,130),
      'kg',i.kg::text,'registration',left(coalesce(i.source_data->>'RegNr',i.vehicle_registration,''),20),
      'reference',i.invoice_reference
    ) order by i.occurred_on,i.order_number,i.material,i.occurrence) from invoices i),'[]'::jsonb),
    'weighings',coalesce((select jsonb_agg(jsonb_build_object(
      'date',w.occurred_on,'order',w.order_reference,'material',left(w.material_name,130),
      'kg',w.net_weight_kg::text,'registration',left(w.vehicle_registration,20),'reference',w.ticket_number,
      'facility',left(w.facility_name,100),'documentId',w.document_id,
      'archive',case when w.receipt_bundle is not null then jsonb_build_object(
        'bundle',w.receipt_bundle,'libraryId',w.source_library_id,'page',w.page_index) end
    ) order by w.occurred_on,w.ticket_number) from receipt_rows w),'[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create function public.hub_gravel_report(p_tenant uuid, p_number text, p_from date, p_to date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.hub_gravel_report(p_tenant,p_number,p_from,p_to);
$$;
revoke all on function private.hub_gravel_report(uuid,text,date,date),public.hub_gravel_report(uuid,text,date,date)
  from public,anon,authenticated;
grant execute on function private.hub_gravel_report(uuid,text,date,date),public.hub_gravel_report(uuid,text,date,date) to authenticated;

create policy hub_gravel_delivery_receipts_read on storage.objects for select to authenticated using (
  bucket_id = 'hub-documents' and exists (
    select 1 from public.hub_documents doc
    where doc.storage_reference=objects.name and doc.storage_provider='supabase'
      and doc.document_type in ('weigh_ticket','weighing_ticket','delivery_receipt','delivery_note')
      and doc.object_id is not null and doc.storage_reference like doc.tenant_id::text || '/%'
      and (public.hub_has_permission(doc.tenant_id,'kpi.manage') or (
        public.hub_has_permission(doc.tenant_id,'transport.workspace.manage')
        and public.hub_has_permission(doc.tenant_id,'transport.documents.use')
      ))
  )
);
