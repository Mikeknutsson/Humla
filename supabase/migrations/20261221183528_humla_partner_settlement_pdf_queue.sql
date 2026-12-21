alter table private.hub_partner_settlement_lines add column stored_at timestamptz not null default '-infinity';
alter table private.hub_partner_settlement_lines alter column stored_at set default now();

create table private.hub_partner_settlement_pdf_failures(
 attachment_id uuid primary key references public.hub_gmail_attachments(id),
 failed_at timestamptz not null default now()
);
revoke all on private.hub_partner_settlement_pdf_failures from public,anon,authenticated;

create or replace function public.hub_partner_settlement_pdf_failed_v1(p_attachment uuid)
returns void language sql security definer set search_path='' as $$
 insert into private.hub_partner_settlement_pdf_failures(attachment_id)
 select a.id from public.hub_gmail_attachments a where a.id=p_attachment
 and public.hub_partner_settlement_mail_kind(a.filename,a.subject) is not null
 on conflict(attachment_id) do update set failed_at=now()
$$;
revoke all on function public.hub_partner_settlement_pdf_failed_v1(uuid) from public,anon,authenticated;
grant execute on function public.hub_partner_settlement_pdf_failed_v1(uuid) to service_role;

create or replace function public.hub_partner_settlement_pdf_pending_v1()
returns table(id uuid,sha256 text,storage_reference text)
language sql stable security definer set search_path='' as $$
 select distinct on(a.tenant_id,a.sha256) a.id,a.sha256,d.storage_reference from public.hub_gmail_attachments a
 join public.hub_documents d on d.tenant_id=a.tenant_id and d.id=a.document_id and d.sha256=a.sha256
 where a.status='stored' and d.storage_provider='supabase' and a.filename ~* '[.]pdf$'
 and public.hub_partner_settlement_mail_kind(a.filename,a.subject) is not null
 and not exists(select 1 from private.hub_partner_settlement_pdf_failures failure where failure.attachment_id=a.id and failure.failed_at>now()-interval '1 day')
 and not exists(select 1 from private.hub_partner_settlement_lines l where l.tenant_id=a.tenant_id and l.sha256=a.sha256)
 order by a.tenant_id,a.sha256,a.received_at desc,a.id limit 5
$$;

create or replace function public.hub_partner_settlement_pdf_store_v1(p_attachment uuid,p_result jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare attachment record; inserted integer;
begin
 select a.tenant_id,a.sha256,public.hub_partner_settlement_mail_kind(a.filename,a.subject) partner into attachment
 from public.hub_gmail_attachments a join public.hub_documents d on d.tenant_id=a.tenant_id and d.id=a.document_id and d.sha256=a.sha256
 where a.id=p_attachment and a.status='stored' and a.filename ~* '[.]pdf$';
 if not found or attachment.partner is null then raise exception 'Verified settlement attachment required';end if;
 if coalesce(p_result->>'invoice','') !~ '^[0-9]{5,16}$' or jsonb_typeof(p_result->'lines') is distinct from 'array'
  or jsonb_array_length(p_result->'lines') not between 1 and 2000
  or (select sum((l->>'net')::bigint) from jsonb_array_elements(p_result->'lines') l) is distinct from (p_result->>'netTotal')::bigint
  or (select sum((l->>'gross')::bigint) from jsonb_array_elements(p_result->'lines') l) is distinct from (p_result->>'grossTotal')::bigint
 then raise exception 'Invalid settlement totals';end if;
 insert into private.hub_partner_settlement_lines(tenant_id,sha256,partner,invoice,line_number,order_number,transport_day,registration,description,gross_ore,net_ore)
 select attachment.tenant_id,attachment.sha256,attachment.partner,p_result->>'invoice',n,l->>'order',(l->>'day')::date,l->>'registration',l->>'description',(l->>'gross')::bigint,(l->>'net')::bigint
 from jsonb_array_elements(p_result->'lines') with ordinality as a(l,n)
 on conflict do nothing;
 get diagnostics inserted=row_count;
 return inserted;
end $$;

create or replace function public.hub_partner_settlement_queue_kpi_v1()
returns integer language plpgsql security definer set search_path='' as $$
declare queued integer;
begin
 with pending as (
  select s.tenant_id from private.hub_kpi_report_state s
  join private.hub_kpi_report_generations g on g.tenant_id=s.tenant_id and g.id=s.active_generation
  where s.status='ready' and exists(
   select 1 from private.hub_partner_settlement_lines l where l.tenant_id=s.tenant_id and l.stored_at>g.created_at)
  and exists(select 1 from public.hub_tenant_members m where m.tenant_id=s.tenant_id and m.user_id=s.requested_by and m.status='active')
  for update of s skip locked
 )
 update private.hub_kpi_report_state s set status='queued',requested_at=clock_timestamp(),error_code=null
 from pending p where s.tenant_id=p.tenant_id;
 get diagnostics queued=row_count;
 return queued;
end $$;

revoke all on function public.hub_partner_settlement_pdf_pending_v1() from public,anon,authenticated;
revoke all on function public.hub_partner_settlement_pdf_store_v1(uuid,jsonb) from public,anon,authenticated;
revoke all on function public.hub_partner_settlement_queue_kpi_v1() from public,anon,authenticated;
grant execute on function public.hub_partner_settlement_pdf_pending_v1() to service_role;
grant execute on function public.hub_partner_settlement_pdf_store_v1(uuid,jsonb) to service_role;
grant execute on function public.hub_partner_settlement_queue_kpi_v1() to service_role;
notify pgrst,'reload schema';
