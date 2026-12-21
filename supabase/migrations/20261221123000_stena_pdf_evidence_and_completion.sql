create table if not exists private.hub_stena_pdf_evidence(
 tenant_id uuid not null, sha256 text not null, attachment_id uuid not null references public.hub_gmail_attachments(id),
 invoice_number text not null, payment_date date, net_amount numeric, lines jsonb not null default '[]', error text, processed_at timestamptz not null default now(),
 primary key(tenant_id,sha256)
);
alter table private.hub_stena_pdf_evidence enable row level security;
revoke all on private.hub_stena_pdf_evidence from public,anon,authenticated;
create or replace function public.hub_stena_verify_pdf_worker(p_key text) returns boolean language sql stable security definer set search_path='' as $$select public.hub_verify_worker_key(p_key)$$;
revoke all on function public.hub_stena_verify_pdf_worker(text) from public;
grant execute on function public.hub_stena_verify_pdf_worker(text) to anon,service_role;
create or replace function public.hub_stena_pdf_pending() returns table(id uuid,tenant_id uuid,sha256 text,filename text,storage_reference text) language sql security definer set search_path='' as $$
 select distinct on(a.tenant_id,a.sha256) a.id,a.tenant_id,a.sha256,a.filename,d.storage_reference from public.hub_gmail_attachments a join public.hub_documents d on d.id=a.document_id and d.tenant_id=a.tenant_id
 where a.status='stored' and a.filename ~ '^[0-9]{5,16}\.pdf$' and a.subject ilike '%Stena Recycling%' and a.sha256 is not null and d.storage_provider='supabase' and not exists(select 1 from private.hub_stena_pdf_evidence e where e.tenant_id=a.tenant_id and e.sha256=a.sha256)
 order by a.tenant_id,a.sha256,a.received_at desc limit 12
$$;
revoke all on function public.hub_stena_pdf_pending() from public,anon,authenticated;
grant execute on function public.hub_stena_pdf_pending() to service_role;
create or replace function public.hub_stena_pdf_store(p_id uuid,p_date date,p_net numeric,p_lines jsonb,p_error text) returns void language plpgsql security definer set search_path='' as $$
declare a public.hub_gmail_attachments%rowtype; inv text;
begin
 select * into strict a from public.hub_gmail_attachments where id=p_id and status='stored' and subject ilike '%Stena Recycling%' and filename ~ '^[0-9]{5,16}\.pdf$';
 inv:=split_part(a.filename,'.',1);
 if p_error is null and (p_date is null or p_net is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 or (select sum(x.amount) from jsonb_to_recordset(p_lines)x(amount numeric)) is distinct from p_net) then raise exception 'Unbalanced PDF';end if;
 insert into private.hub_stena_pdf_evidence(tenant_id,sha256,attachment_id,invoice_number,payment_date,net_amount,lines,error) values(a.tenant_id,a.sha256,a.id,inv,p_date,p_net,coalesce(p_lines,'[]'),p_error) on conflict do nothing;
end$$;
revoke all on function public.hub_stena_pdf_store(uuid,date,numeric,jsonb,text) from public,anon,authenticated;
grant execute on function public.hub_stena_pdf_store(uuid,date,numeric,jsonb,text) to service_role;
create or replace function public.hub_stena_pdf_overview(p_tenant uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.hub_can_manage_transport(p_tenant) then raise exception 'Access denied' using errcode='42501';end if;
 with evidence as materialized(select distinct on(a.sha256) a.id,a.filename,a.received_at,a.sha256,e.invoice_number,e.payment_date,e.net_amount,e.lines,e.error,e.processed_at from public.hub_gmail_attachments a left join private.hub_stena_pdf_evidence e on e.tenant_id=a.tenant_id and e.sha256=a.sha256 where a.tenant_id=p_tenant and a.status='stored' and a.filename ~ '^[0-9]{5,16}\.pdf$' and a.subject ilike '%Stena Recycling%' order by a.sha256,a.received_at desc),
 pdf as materialized(select e.sha256,x.booking,x.date,x.registration,sum(x.amount) amount from evidence e cross join lateral jsonb_to_recordset(e.lines)x(booking text,date date,registration text,amount numeric) group by 1,2,3,4),
 portal as materialized(select distinct on(r.revenue_object_id) r.revenue_object_id,r.booking,r.occurred_on,r.registration,r.amount from private.hub_stena_rows_v1 r join private.hub_stena_files_v1 f using(tenant_id,file_hash) where r.tenant_id=p_tenant and f.complete and f.source_kind='settled' order by r.revenue_object_id,f.uploaded_at desc,f.file_hash),
 wf as materialized(select a.portal_ids[1] object_id,sum((a.before_fact->>'amount')::numeric) amount from private.hub_stena_projection_audit_v1 a join private.hub_kpi_report_state s on s.tenant_id=a.tenant_id and s.active_generation=a.generation_id where a.tenant_id=p_tenant and cardinality(a.portal_ids)=1 group by 1),
 matched as(select pdf.*,count(p.revenue_object_id) matches,min(p.amount) portal_amount,min(w.amount) workify_amount from pdf left join portal p on p.booking=pdf.booking and p.occurred_on=pdf.date and p.registration=pdf.registration left join wf w on w.object_id=p.revenue_object_id group by pdf.sha256,pdf.booking,pdf.date,pdf.registration,pdf.amount),
 stats as(select sha256,count(*) bookings,count(*) filter(where matches=1 and portal_amount=amount) portal_matched,count(*) filter(where matches=1 and portal_amount=amount and workify_amount is not null and abs(workify_amount-amount)<200) cleared,count(*) filter(where workify_amount is not null and abs(workify_amount-amount)>=200) deviations from matched group by 1)
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'filename',e.filename,'received_at',e.received_at,'payment_date',e.payment_date,'net_amount',e.net_amount,'bookings',coalesce(s.bookings,0),'cleared',coalesce(s.cleared,0),'portal_matched',coalesce(s.portal_matched,0),'deviations',coalesce(s.deviations,0),'error',e.error,'status',case when e.processed_at is null then 'pending' when e.error is not null then 'review' when exists(select 1 from evidence x where x.filename=e.filename and x.sha256<>e.sha256) then 'review' when s.bookings>0 and s.cleared=s.bookings then 'complete' when s.deviations>0 then 'review' else 'waiting' end) order by e.received_at desc),'[]') into result from evidence e left join stats s using(sha256);
 return result;
end$$;
revoke all on function public.hub_stena_pdf_overview(uuid) from public,anon;
grant execute on function public.hub_stena_pdf_overview(uuid) to authenticated;
