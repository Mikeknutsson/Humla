
create table public.hub_transport_document_archive (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.hub_tenants(id),
 created_by uuid references auth.users(id) on delete set null default auth.uid(),
 created_at timestamptz not null default now(),
 document_number text not null check(document_number ~ '^[0-9A-F]{12}$'),
 transport_date date,
 source text not null check(source in ('generated','imported','imported_manual')),
 registration text not null default '' check(length(registration)<=24),
 workify_order_number text not null default '' check(length(workify_order_number)<=50),
 delivery_number text not null default '' check(length(delivery_number)<=50),
 consignor text not null default '' check(length(consignor)<=110),
 receiver text not null default '' check(length(receiver)<=110),
 origin text not null default '' check(length(origin)<=240),
 destination text not null default '' check(length(destination)<=240),
 waste_summary text not null default '' check(length(waste_summary)<=22000),
 hazardous boolean,
 pdf bytea not null check(octet_length(pdf) between 6 and 3145728 and substring(pdf from 1 for 5)=decode('255044462d','hex')),
 sha256 text generated always as (encode(sha256(pdf),'hex')) stored,
 search_text text generated always as (
  document_number||' '||registration||' '||workify_order_number||' '||delivery_number||' '||consignor||' '||receiver||' '||origin||' '||destination||' '||waste_summary
 ) stored,
 unique(tenant_id,document_number,sha256),
 check(source<>'generated' or transport_date is not null)
);
create unique index hub_transport_document_generated_number on public.hub_transport_document_archive(tenant_id,document_number) where source='generated';
create index hub_transport_document_archive_date on public.hub_transport_document_archive(tenant_id,transport_date desc nulls last,created_at desc,id);
create index hub_transport_document_archive_number on public.hub_transport_document_archive(tenant_id,document_number);
alter table public.hub_transport_document_archive enable row level security;
revoke all on public.hub_transport_document_archive from public,anon,authenticated;
grant select on public.hub_transport_document_archive to authenticated;
grant insert(tenant_id,document_number,transport_date,source,registration,workify_order_number,delivery_number,consignor,receiver,origin,destination,waste_summary,hazardous,pdf) on public.hub_transport_document_archive to authenticated;
create policy hub_transport_document_archive_read on public.hub_transport_document_archive for select to authenticated using(
 public.hub_has_permission(tenant_id,'kpi.manage') or public.hub_has_permission(tenant_id,'transport.documents.use')
);
create policy hub_transport_document_archive_insert on public.hub_transport_document_archive for insert to authenticated with check(
 created_by=(select auth.uid()) and (public.hub_has_permission(tenant_id,'kpi.manage') or public.hub_has_permission(tenant_id,'transport.documents.use'))
);
