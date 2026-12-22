create table public.hub_vehicle_card_documents (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.hub_tenants(id),
 object_id uuid not null references public.hub_objects(id),
 document_type text not null check (document_type in ('inspection_protocol','brake_test','interlock_certificate','registration_certificate','technical_vehicle_document','vehicle_certificate')),
 filename text not null check (length(filename) between 1 and 180),
 pdf_base64 text not null check (length(pdf_base64) between 12 and 5400000 and left(pdf_base64,7)='JVBERi0'),
 sha256 text generated always as (encode(sha256(decode(pdf_base64,'base64')),'hex')) stored,
 source_name text not null check(length(source_name) between 1 and 180),
 source_sha256 text check(source_sha256 is null or source_sha256 ~ '^[0-9a-f]{64}$'),
 source_page integer check(source_page is null or source_page>0),
 service_date date,
 next_due date,
 created_at timestamptz not null default now(),
 created_by uuid default auth.uid(),
 check (next_due is null or (service_date is not null and next_due>=service_date)),
 unique(tenant_id,object_id,sha256)
);
alter table public.hub_vehicle_card_documents enable row level security;
revoke all on public.hub_vehicle_card_documents from anon, authenticated;
grant select,insert on public.hub_vehicle_card_documents to authenticated;
create policy vehicle_card_document_read on public.hub_vehicle_card_documents for select to authenticated using (public.hub_can_use_vehicle_weights(tenant_id));
create policy vehicle_card_document_insert on public.hub_vehicle_card_documents for insert to authenticated with check (
  public.hub_has_permission(tenant_id,'kpi.manage') and public.hub_can_use_vehicle_weights(tenant_id)
  and created_by=(select auth.uid()) and exists(select 1 from public.hub_objects o where o.tenant_id=hub_vehicle_card_documents.tenant_id and o.id=hub_vehicle_card_documents.object_id and o.object_type='Vehicle')
);
create index hub_vehicle_card_documents_object_idx on public.hub_vehicle_card_documents(tenant_id,object_id,service_date desc);
