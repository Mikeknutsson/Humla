create table if not exists private.hub_stena_invoice_review_events(
 tenant_id uuid not null, sha256 text not null, revision integer not null check(revision>0), fingerprint text not null,
 state text not null check(state in ('todo','in_progress','waiting_reply','reviewed')), note text not null check(length(note)<=1000),
 updated_by uuid not null, updated_at timestamptz not null default now(), primary key(tenant_id,sha256,revision)
);
alter table private.hub_stena_invoice_review_events enable row level security;
revoke all on private.hub_stena_invoice_review_events from public, anon, authenticated;
CREATE OR REPLACE FUNCTION public.hub_stena_invoice_workspace(p_tenant uuid, p_invoice uuid DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 if auth.uid() is null or not public.hub_can_manage_transport(p_tenant) then raise exception 'Access denied' using errcode='42501';end if;
 with evidence as materialized(select distinct on(a.sha256) a.id,a.filename,a.received_at,a.sha256,e.invoice_number,e.payment_date,e.net_amount,e.lines,e.error,e.processed_at from public.hub_gmail_attachments a left join private.hub_stena_pdf_evidence e on e.tenant_id=a.tenant_id and e.sha256=a.sha256 where a.tenant_id=p_tenant and a.status='stored' and a.filename ~ '^[0-9]{5,16}\.pdf$' and a.subject ilike '%Stena Recycling%' order by a.sha256,a.received_at desc),
 pdf as materialized(select e.sha256,x.booking,x.date,x.registration,sum(x.amount) amount from evidence e cross join lateral jsonb_to_recordset(e.lines)x(booking text,date date,registration text,amount numeric) group by 1,2,3,4),
 portal as materialized(select distinct on(r.revenue_object_id) r.revenue_object_id,r.booking,r.occurred_on,r.registration,r.amount from private.hub_stena_rows_v1 r join private.hub_stena_files_v1 f using(tenant_id,file_hash) where r.tenant_id=p_tenant and f.complete order by r.revenue_object_id,(r.amount is not null) desc,(f.source_kind='settled') desc,f.uploaded_at desc,f.file_hash),
 wf as materialized(select a.portal_ids[1] object_id,sum((a.before_fact->>'amount')::numeric) amount,array_remove(array_agg(distinct nullif(btrim(a.before_fact#>>'{original,Ordernummer}'),'')),null) orders from private.hub_stena_projection_audit_v1 a join private.hub_kpi_report_state s on s.tenant_id=a.tenant_id and s.active_generation=a.generation_id where a.tenant_id=p_tenant and cardinality(a.portal_ids)=1 group by 1),
 matched as(select pdf.*,count(p.revenue_object_id) matches,min(p.amount) portal_amount,min(w.amount) workify_amount, min(w.orders::text)::text[] workify_orders from pdf left join portal p on p.booking=pdf.booking and p.occurred_on=pdf.date and p.registration=pdf.registration left join wf w on w.object_id=p.revenue_object_id group by pdf.sha256,pdf.booking,pdf.date,pdf.registration,pdf.amount),
 details as (select m.*,case when matches<>1 then 'waiting' when portal_amount is distinct from amount then 'portal_difference' when workify_amount is null then 'waiting' when abs(workify_amount-amount)>=200 then 'review' else 'complete' end line_status from matched m),
 stats as(select sha256,count(*) bookings,count(*) filter(where matches=1 and portal_amount=amount) portal_matched,count(*) filter(where matches=1 and portal_amount=amount and workify_amount is not null and abs(workify_amount-amount)<200) cleared,count(*) filter(where workify_amount is not null and abs(workify_amount-amount)>=200) deviations, jsonb_agg(jsonb_build_object('booking',booking,'date',date,'registration',registration,'amount',amount,'portal_amount',case when matches=1 then portal_amount end,'workify_amount',case when matches=1 then workify_amount end,'workify_orders',case when matches=1 then workify_orders end,'difference',case when matches=1 then workify_amount-amount end,'status',line_status) order by date,booking,registration) lines, array_agg(distinct registration) registrations,array_agg(distinct booking) booking_numbers from details group by 1),
 invoices as (select e.*,coalesce(s.bookings,0) bookings,coalesce(s.cleared,0) cleared,coalesce(s.portal_matched,0) portal_matched,coalesce(s.deviations,0) deviations,s.lines detail_lines,s.registrations,s.booking_numbers,
 case when e.processed_at is null then 'pending' when e.error is not null then 'review' when exists(select 1 from evidence x where x.filename=e.filename and x.sha256<>e.sha256) then 'review' when exists(select 1 from pdf a join pdf b on a.booking=b.booking and a.sha256<>b.sha256 where a.sha256=e.sha256) then 'review' when s.bookings>0 and s.cleared=s.bookings then 'complete' when s.deviations>0 then 'review' else 'waiting' end status,
 case when e.error is not null then e.error when exists(select 1 from evidence x where x.filename=e.filename and x.sha256<>e.sha256) then 'Flera versioner av fakturan' when exists(select 1 from pdf a join pdf b on a.booking=b.booking and a.sha256<>b.sha256 where a.sha256=e.sha256) then 'Bokning finns på flera fakturor' end reason
 from evidence e left join stats s using(sha256)), fingerprints as (select i.*,md5(jsonb_build_array(sha256,payment_date,net_amount,status,reason,detail_lines)::text) fingerprint from invoices i)
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'filename',e.filename,'received_at',e.received_at,'payment_date',e.payment_date,'net_amount',e.net_amount,'bookings',e.bookings,'cleared',e.cleared,'portal_matched',e.portal_matched,'deviations',e.deviations,'error',e.reason,'status',e.status,'registrations',e.registrations,'booking_numbers',e.booking_numbers,'fingerprint',e.fingerprint,'revision',coalesce(r.revision,0),'review_state',case when r.fingerprint=e.fingerprint then r.state else 'todo' end,'changed_since_review',coalesce(r.fingerprint<>e.fingerprint,false),'note',r.note,'updated_at',r.updated_at,'lines',case when p_invoice is not null then e.detail_lines end) order by e.received_at desc),'[]') into result from fingerprints e left join lateral(select revision,fingerprint,state,note,updated_at from private.hub_stena_invoice_review_events r where r.tenant_id=p_tenant and r.sha256=e.sha256 order by revision desc limit 1) r on true where p_invoice is null or e.id=p_invoice;
 return result;
end$function$;
revoke all on function public.hub_stena_invoice_workspace(uuid,uuid) from public,anon;
grant execute on function public.hub_stena_invoice_workspace(uuid,uuid) to authenticated;
create or replace function public.hub_save_stena_invoice_review(p_tenant uuid,p_invoice uuid,p_fingerprint text,p_revision integer,p_state text,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare current_row jsonb; hash text; 
begin
 if auth.uid() is null or not public.hub_can_manage_transport(p_tenant) then raise exception 'Access denied' using errcode='42501';end if;
 if p_state is null or p_state not in ('todo','in_progress','waiting_reply','reviewed') or length(coalesce(p_note,''))>1000 or (p_state='reviewed' and btrim(coalesce(p_note,''))='') or p_revision is null then raise exception 'Invalid review' using errcode='22023';end if;
 select a.sha256 into hash from public.hub_gmail_attachments a where a.id=p_invoice and a.tenant_id=p_tenant and a.status='stored';
 if hash is null then raise exception 'Invoice not found' using errcode='40001';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text||':'||hash,0));
 current_row:=public.hub_stena_invoice_workspace(p_tenant,p_invoice)->0;
 if current_row is null or current_row->>'fingerprint' is distinct from p_fingerprint or (current_row->>'revision')::int is distinct from p_revision then raise exception 'Invoice changed' using errcode='40001';end if;
 insert into private.hub_stena_invoice_review_events(tenant_id,sha256,revision,fingerprint,state,note,updated_by) values (p_tenant,hash,p_revision+1,p_fingerprint,p_state,btrim(coalesce(p_note,'')),auth.uid());
end $$;
revoke all on function public.hub_save_stena_invoice_review(uuid,uuid,text,integer,text,text) from public,anon;
grant execute on function public.hub_save_stena_invoice_review(uuid,uuid,text,integer,text,text) to authenticated;