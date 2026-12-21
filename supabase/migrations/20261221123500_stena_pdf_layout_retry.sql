create or replace function public.hub_stena_pdf_pending() returns table(id uuid,tenant_id uuid,sha256 text,filename text,storage_reference text) language sql security definer set search_path='' as $$
 select distinct on(a.tenant_id,a.sha256) a.id,a.tenant_id,a.sha256,a.filename,d.storage_reference from public.hub_gmail_attachments a join public.hub_documents d on d.id=a.document_id and d.tenant_id=a.tenant_id
 where a.status='stored' and a.filename ~ '^[0-9]{5,16}\.pdf$' and a.subject ilike '%Stena Recycling%' and a.sha256 is not null and d.storage_provider='supabase' and not exists(select 1 from private.hub_stena_pdf_evidence e where e.tenant_id=a.tenant_id and e.sha256=a.sha256 and (e.error is null or e.processed_at>now()-interval '1 day'))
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
 insert into private.hub_stena_pdf_evidence(tenant_id,sha256,attachment_id,invoice_number,payment_date,net_amount,lines,error) values(a.tenant_id,a.sha256,a.id,inv,p_date,p_net,coalesce(p_lines,'[]'),p_error) on conflict(tenant_id,sha256) do update set payment_date=excluded.payment_date,net_amount=excluded.net_amount,lines=excluded.lines,error=excluded.error,processed_at=now() where hub_stena_pdf_evidence.error is not null;
end$$;
revoke all on function public.hub_stena_pdf_store(uuid,date,numeric,jsonb,text) from public,anon,authenticated;
grant execute on function public.hub_stena_pdf_store(uuid,date,numeric,jsonb,text) to service_role;

update private.hub_stena_pdf_evidence set processed_at=now()-interval '2 days' where error is not null;
