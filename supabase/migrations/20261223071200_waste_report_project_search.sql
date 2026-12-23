create function private.hub_waste_report_search(p_tenant uuid, p_query text)
returns table(project_number text, project_name text)
language plpgsql stable security definer set search_path = '' as $$
declare
  search_text text := lower(btrim(p_query));
begin
  if auth.uid() is null or not (
    public.hub_has_permission(p_tenant, 'kpi.manage')
    or (
      public.hub_has_permission(p_tenant, 'transport.workspace.manage')
      and public.hub_has_permission(p_tenant, 'transport.documents.use')
    )
  ) then
    raise exception 'Behörighet för Transportledning krävs.' using errcode = '42501';
  end if;

  if search_text is null or char_length(search_text) not between 2 and 110 then
    raise exception 'Ange mellan 2 och 110 tecken.' using errcode = '22023';
  end if;

  return query
    with candidates as (
      select r.project_number::text as number, r.project_name::text as name, 1 as priority
      from public.kpi_next_project_register r
      where r.tenant_id = p_tenant
      union all
      select k.identity_value::text, o.data->>'display_name', 0
      from public.hub_identity_keys k
      join public.hub_objects o on o.tenant_id = k.tenant_id and o.object_type = 'Project'
        and o.id = public.hub_resolve_canonical_object_v1(k.tenant_id,k.object_id)
      where k.tenant_id = p_tenant and k.object_type = 'Project'
        and k.identity_type = 'next_project_number' and k.confidence = 1
    ), matching as (
      select distinct on (c.number) c.number, c.name
      from candidates c
      where c.number ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,34}$'
        and nullif(btrim(c.name), '') is not null
        and not exists (
          select 1 from regexp_split_to_table(search_text, '[[:space:]]+') as terms(word)
          where strpos(lower(c.number || ' ' || c.name), terms.word) = 0
        )
      order by c.number, c.priority, c.name
    )
    select m.number, m.name from matching m
    order by (lower(m.name) = search_text) desc, (strpos(lower(m.name),search_text) = 1) desc, lower(m.name), m.number
    limit 25;
end;
$$;

create function public.hub_waste_report_search(p_tenant uuid, p_query text)
returns table(project_number text, project_name text)
language sql stable set search_path = '' as $$
  select * from private.hub_waste_report_search(p_tenant,p_query);
$$;

revoke all on function private.hub_waste_report_search(uuid,text) from public, anon;
revoke all on function public.hub_waste_report_search(uuid,text) from public, anon;
grant execute on function private.hub_waste_report_search(uuid,text) to authenticated;
grant execute on function public.hub_waste_report_search(uuid,text) to authenticated;