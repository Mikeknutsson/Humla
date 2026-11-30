
-- Den befintliga generella dokumentpolicyn tillåter inte transport_admin/supervisor.
-- Ge endast rapportdokument som matchar den avgränsade Gmail-policyn läsåtkomst.
drop policy if exists hub_route_stena_report_document_read on public.hub_documents;
create policy hub_route_stena_report_document_read on public.hub_documents
 for select to authenticated
 using (filename='Rapport.xlsx' and document_type='email_attachment'
 and exists (
   select 1 from public.hub_gmail_attachments a
   where a.document_id=hub_documents.id and a.tenant_id=hub_documents.tenant_id
   and a.filename='Rapport.xlsx' and lower(coalesce(a.subject,'')) like '%nbud%'
   and a.status='stored'
 ));
