alter table private.hub_waste_report_sources add column receipt_bundle jsonb;

create table private.hub_waste_report_receipt_parts (
  tenant_id uuid not null,
  project_object_id uuid not null,
  source_sha256 text not null,
  sequence int not null check (sequence >= 0),
  content bytea not null check (octet_length(content) between 1 and 196608),
  primary key (tenant_id, project_object_id, source_sha256, sequence),
  foreign key (tenant_id, project_object_id, source_sha256)
    references private.hub_waste_report_sources(tenant_id, project_object_id, source_sha256) on delete cascade
);
alter table private.hub_waste_report_receipt_parts enable row level security;
revoke all on private.hub_waste_report_receipt_parts from public, anon, authenticated;

create function private.hub_waste_report_receipts(
  p_tenant uuid, p_project_number text, p_library_id text, p_digest text, p_batch int
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  source private.hub_waste_report_sources%rowtype;
  report jsonb;
  chunk bytea;
begin
  -- Apply the report's existing tenant and Transportledning checks first.
  report := private.hub_waste_report_lookup(p_tenant, p_project_number);
  if report->>'source' is distinct from 'archive'
    or report->>'libraryId' is distinct from p_library_id then return null; end if;

  select s.* into source
  from public.hub_identity_keys k
  join private.hub_waste_report_sources s on s.tenant_id = k.tenant_id
    and s.project_object_id = public.hub_resolve_canonical_object_v1(k.tenant_id,k.object_id)
  where k.tenant_id = p_tenant and k.object_type = 'Project' and k.confidence = 1
    and k.identity_type = 'next_project_number' and k.identity_value = p_project_number
    and s.source_library_id = p_library_id
  order by s.report_date desc,s.imported_at desc,s.source_sha256 desc limit 1;

  if source.receipt_bundle is null or p_batch is null then return source.receipt_bundle; end if;
  if p_digest is distinct from source.receipt_bundle->>'sha256'
    or p_batch < 0 or p_batch >= (source.receipt_bundle->>'batches')::int then return null; end if;

  select string_agg(p.content,''::bytea order by p.sequence) into chunk
  from private.hub_waste_report_receipt_parts p
  where p.tenant_id = source.tenant_id and p.project_object_id = source.project_object_id
    and p.source_sha256 = source.source_sha256 and p.sequence >= p_batch * 6 and p.sequence < (p_batch + 1) * 6;
  return to_jsonb(encode(chunk,'base64'));
end;
$$;

create function public.hub_waste_report_receipts(
  p_tenant uuid, p_project_number text, p_library_id text, p_digest text default null, p_batch int default null
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.hub_waste_report_receipts(p_tenant,p_project_number,p_library_id,p_digest,p_batch);
$$;
revoke all on function private.hub_waste_report_receipts(uuid,text,text,text,int),
  public.hub_waste_report_receipts(uuid,text,text,text,int) from public, anon, authenticated;
grant execute on function private.hub_waste_report_receipts(uuid,text,text,text,int),
  public.hub_waste_report_receipts(uuid,text,text,text,int) to authenticated;
