create or replace function private.hub_transport_document_customer(p_tenant uuid, p_name text)
returns table(name text, organisation text, address text, source text)
language sql stable security definer set search_path='' as $$
  with permitted as (
    select o.data->>'display_name' as name, o.data->>'organisation_number' as organisation,
      o.data->>'postal_address' as address, o.data->>'transport_contact_source_url' as source
    from public.hub_objects o
    where o.tenant_id=p_tenant and o.object_type='Customer' and o.status='active'
      and (select auth.uid()) is not null
      and (select public.hub_has_permission(p_tenant,'transport.documents.use')
               or public.hub_has_permission(p_tenant,'kpi.manage'))
      and (p_name is null or lower(o.data->>'display_name')=lower(btrim(p_name)))
  ), exact_match as (
    select p.name,p.organisation,p.address,p.source
    from permitted p where p_name is not null limit 2
  )
  select * from exact_match
  union all
  select min(p.name),null::text,null::text,null::text
  from permitted p
  where p_name is null and length(btrim(p.name)) between 1 and 110
  group by lower(btrim(p.name))
  having count(*)=1 and bool_and(coalesce(p.organisation ~ '[0-9]',false)
    and regexp_replace(p.organisation,'[[:space:]+.-]','','g') !~ '^0+$'
    and coalesce(length(btrim(p.address)) between 1 and 220,false))
$$;
