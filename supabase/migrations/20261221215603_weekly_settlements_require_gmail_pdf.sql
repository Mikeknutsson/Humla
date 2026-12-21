create function public.hub_weekly_verified_partner_pdfs(p_tenant uuid,p_partner text)
returns text[] language plpgsql stable security definer set search_path=''
set statement_timeout='15s' set jit=off as $$
declare verified text[];
begin
 if auth.uid() is null or public.hub_can_manage_transport(p_tenant) is not true then
  raise exception 'Transportadministration krävs' using errcode='42501';
 end if;
 if p_partner is null or p_partner not in ('bjorklunds-grus','flexilast') then
  raise exception 'Ogiltig avräkningspartner' using errcode='22023';
 end if;
 with docs as materialized (
  select distinct a.sha256 from public.hub_gmail_attachments a
  join public.hub_documents d on d.tenant_id=a.tenant_id and d.id=a.document_id and d.sha256=a.sha256
  where a.tenant_id=p_tenant and a.status='stored' and a.filename ~* '[.]pdf$'
   and public.hub_partner_settlement_mail_kind(a.filename,a.subject)=p_partner
   and not exists(
    select 1 from public.hub_gmail_attachments v where v.tenant_id=a.tenant_id and v.status='stored'
     and v.filename=a.filename and v.sha256<>a.sha256
     and public.hub_partner_settlement_mail_kind(v.filename,v.subject)=p_partner
   )
 ), rows as (
  select invoice,order_number,transport_day,registration
  from private.hub_partner_settlement_lines l left join docs d using(sha256)
  where l.tenant_id=p_tenant and l.partner=p_partner
  group by invoice,order_number,transport_day,registration
  having count(distinct l.sha256)=1 and bool_and(d.sha256 is not null)
 )
 select coalesce(array_agg('s:'||md5(jsonb_build_array(invoice,order_number,transport_day,registration)::text)),'{}')
 into verified from rows;
 return verified;
end $$;
revoke all on function public.hub_weekly_verified_partner_pdfs(uuid,text) from public,anon;
grant execute on function public.hub_weekly_verified_partner_pdfs(uuid,text) to authenticated;
notify pgrst,'reload schema';
