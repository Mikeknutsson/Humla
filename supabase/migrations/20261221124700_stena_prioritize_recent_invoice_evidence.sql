create or replace function public.hub_stena_pdf_pending() returns table(id uuid,tenant_id uuid,sha256 text,filename text,storage_reference text) language sql security definer set search_path='' as $$
 select q.id,q.tenant_id,q.sha256,q.filename,q.storage_reference from (
 select distinct on(a.tenant_id,a.sha256) a.id,a.tenant_id,a.sha256,a.filename,d.storage_reference,a.received_at from public.hub_gmail_attachments a join public.hub_documents d on d.id=a.document_id and d.tenant_id=a.tenant_id
 where a.status='stored' and a.filename ~ '^[0-9]{5,16}\.pdf$' and a.subject ilike '%Stena Recycling%' and a.sha256 is not null and d.storage_provider='supabase' and not exists(select 1 from private.hub_stena_pdf_evidence e where e.tenant_id=a.tenant_id and e.sha256=a.sha256 and (e.error is null or e.processed_at>now()-interval '1 day'))
 order by a.tenant_id,a.sha256,a.received_at desc
 )q order by q.received_at desc limit 12
$$;
revoke all on function public.hub_stena_pdf_pending() from public,anon,authenticated;
grant execute on function public.hub_stena_pdf_pending() to service_role;
update private.hub_stena_pdf_evidence set processed_at=now()-interval '2 days' where error is not null;
select cron.schedule('stena-pdf-import','2-59/5 * * * *',$job$select net.http_post(url:='https://vuurtaafxvevbhdzgttq.supabase.co/functions/v1/stena-pdf-import',headers:=jsonb_build_object('Content-Type','application/json','x-humla-worker-key',(select decrypted_secret from vault.decrypted_secrets where name='humla_worker_key' limit 1)),body:='{}'::jsonb,timeout_milliseconds:=120000);$job$);