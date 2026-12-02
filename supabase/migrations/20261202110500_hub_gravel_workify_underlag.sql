create or replace function private.hub_gravel_report(p_tenant uuid, p_number text, p_from date, p_to date)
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
      case
        when lower(trim(r.source_data->>'Artikelnamn')) in ('annan','övrigt')
          and title.value ~* '^leverans +[0-9]{1,3} *[-–/] *[0-9]{1,3}( +mm)?$'
        then 'Grusmaterial ' || regexp_replace(substring(title.value from '[0-9]{1,3} *[-–/] *[0-9]{1,3}'), ' *[-–/] *','-')
        else trim(r.source_data->>'Artikelnamn')
      end material,
      lower(trim(r.source_data->>'Orderstatus')) order_status,
      replace(regexp_replace(r.source_data->>'Kvantitet','[[:space:]]','','g'),',','.') qty,
      lower(trim(r.source_data->>'Enhet')) unit
    from public.kpi_import_rows r
    cross join lateral (select trim(r.source_data->>'Rubrik') value) title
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
  ), material_candidates as (
    select r.*,
      case when qty ~ '^-?[0-9]{1,10}(\.[0-9]{1,6})?$' then round(qty::numeric * case when unit in ('t','ton') then 1000 else 1 end,3) end kg,
      case when trim(source_data->>'ExterntDokumentnummer') ~ '^[A-Za-z0-9._/-]{1,45}$'
        then trim(source_data->>'ExterntDokumentnummer') end invoice_reference,
      row_number() over (
        partition by batch_id,order_number,occurred_on,material,qty,unit,coalesce(vehicle_registration,'')
        order by row_number,id
      ) occurrence
    from order_rows r
    where order_status in ('invoiced','readyforinvoicing','reported')
      and occurred_on is not null and unit in ('kg','t','ton')
      and material ~* material_pattern
      and material !~* '(tippavgift|deponi|mottagning|inköp|avfall|transportavgift|frakttillägg)'
  ), material_rows as (
    select distinct on (order_number,occurred_on,material,kg,coalesce(vehicle_registration,''),occurrence) *
    from material_candidates
    where kg is not null and kg <> 0
    order by order_number,occurred_on,material,kg,coalesce(vehicle_registration,''),occurrence,
      (case order_status when 'invoiced' then 1 when 'readyforinvoicing' then 2 else 3 end),invoice_reference nulls last,id
  ), receipt_rows as (
    select e.id,e.ticket_number,e.order_reference,e.vehicle_registration,e.facility_name,e.material_name,e.net_weight_kg,
      (e.occurred_at at time zone 'Europe/Stockholm')::date occurred_on,
      a.page_index,s.source_library_id,s.receipt_bundle,d.id document_id,d.sha256 receipt_hash
    from public.hub_weighing_events e
    left join private.hub_gravel_archive_receipts a on a.tenant_id=e.tenant_id and a.project_object_id=project_id
      and a.weighing_event_id=e.id
    left join private.hub_waste_report_sources s on s.tenant_id=a.tenant_id and s.project_object_id=a.project_object_id
      and s.source_sha256=a.source_sha256 and s.receipt_bundle is not null
    left join lateral (
      select doc.id,doc.sha256 from public.hub_documents doc where doc.tenant_id=e.tenant_id and (
        doc.object_id=e.humla_object_id or (doc.storage_provider='workify' and e.source_system='workify_weighing_receipt'
          and doc.sha256=e.source_metadata->>'receipt_sha256'))
        and doc.document_type in ('weigh_ticket','weighing_ticket','delivery_receipt','delivery_note')
        and doc.mime_type in ('application/pdf','image/jpeg','image/png')
        and ((doc.storage_provider='supabase' and doc.storage_reference like p_tenant::text || '/%')
          or (doc.storage_provider='workify' and doc.mime_type in ('image/jpeg','image/png')
            and doc.sha256 ~ '^[0-9a-f]{64}$'
            and doc.storage_reference ~ '^https://app[.]workifyit[.]com/uploads/orderfiles/[A-Za-z0-9_-]+[.](jpg|jpeg|png)$'))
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
    ) order by i.occurred_on,i.order_number,i.material,i.occurrence) from material_rows i where i.order_status='invoiced'),'[]'::jsonb),
    'registered',coalesce((select jsonb_agg(jsonb_build_object(
      'date',i.occurred_on,'order',i.order_number,'material',left(i.material,130),
      'kg',i.kg::text,'registration',left(coalesce(i.source_data->>'RegNr',i.vehicle_registration,''),20),
      'reference',null,'status',i.order_status
    ) order by i.occurred_on,i.order_number,i.material,i.occurrence) from material_rows i
      where i.order_status<>'invoiced' and i.kg>0),'[]'::jsonb),
    'weighings',coalesce((select jsonb_agg(jsonb_build_object(
      'date',w.occurred_on,'order',w.order_reference,'material',left(w.material_name,130),
      'kg',w.net_weight_kg::text,'registration',left(w.vehicle_registration,20),'reference',w.ticket_number,
      'facility',left(w.facility_name,100),'documentId',w.document_id,'receiptKey',w.receipt_hash,
      'archive',case when w.receipt_bundle is not null then jsonb_build_object(
        'bundle',w.receipt_bundle,'libraryId',w.source_library_id,'page',w.page_index) end
    ) order by w.occurred_on,w.ticket_number) from receipt_rows w),'[]'::jsonb)
  ) into result;
  return result;
end;
$$;


create policy hub_gravel_workify_receipt_metadata on public.hub_documents for select to authenticated using (
  storage_provider='workify' and document_type='weigh_ticket' and object_id is not null
  and (public.hub_has_permission(tenant_id,'kpi.manage') or (
    public.hub_has_permission(tenant_id,'transport.workspace.manage')
    and public.hub_has_permission(tenant_id,'transport.documents.use')
  ))
);
