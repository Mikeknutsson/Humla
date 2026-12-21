create or replace function public.hub_partner_settlement_mail_kind(p_filename text,p_subject text)
returns text language sql immutable set search_path='' as $$
 select case
  when p_filename ~* '^avräkning_20004_[0-9]{4}-(0[1-9]|1[0-2])_[0-9]+[.](pdf|xlsx?|csv)$'
   and p_subject ~* 'bj[öo]rklunds grus' then 'bjorklunds-grus'
  when p_filename ~* '^avräkning_201836_[0-9]{4}-(0[1-9]|1[0-2])_[0-9]+[.](pdf|xlsx?|csv)$'
   and p_subject ~* 'avräkning från flexilast' then 'flexilast'
 end
$$;
revoke all on function public.hub_partner_settlement_mail_kind(text,text) from public,anon;
grant execute on function public.hub_partner_settlement_mail_kind(text,text) to authenticated;

-- Existing transport administrators may read these settlement documents through the same download path as Stena.
create policy hub_gmail_partner_settlement_attachment_read on public.hub_gmail_attachments
 for select to authenticated using (
  status='stored' and public.hub_has_permission(tenant_id,'transport.workspace.manage')
  and public.hub_partner_settlement_mail_kind(filename,subject) is not null
 );

create or replace function public.hub_partner_settlement_mail_v1(p_tenant uuid,p_partner text)
returns table(id uuid,filename text,received_at timestamptz,period text)
language plpgsql stable security invoker set search_path='' as $$
begin
 if auth.uid() is null or public.hub_can_manage_transport(p_tenant) is not true then
  raise exception 'Transportadministration krävs' using errcode='42501';
 end if;
 if p_partner is null or p_partner not in ('bjorklunds-grus','flexilast') then
  raise exception 'Ogiltig avräkningspartner' using errcode='22023';
 end if;
 return query
 select d.id,d.filename,d.received_at,substring(d.filename from '[0-9]{4}-[0-9]{2}')
 from (
  select distinct on (a.sha256) a.id,a.filename,a.received_at
  from public.hub_gmail_attachments a
  where a.tenant_id=p_tenant and a.status='stored' and a.sha256 is not null and a.document_id is not null
   and public.hub_partner_settlement_mail_kind(a.filename,a.subject)=p_partner
  order by a.sha256,a.received_at desc,a.id
 ) d order by d.received_at desc,d.id limit 250;
end $$;
revoke all on function public.hub_partner_settlement_mail_v1(uuid,text) from public,anon;
grant execute on function public.hub_partner_settlement_mail_v1(uuid,text) to authenticated;
notify pgrst,'reload schema';
