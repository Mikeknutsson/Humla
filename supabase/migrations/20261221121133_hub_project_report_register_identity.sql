create or replace function private.hub_project_report_register_identity_v1(p_tenant uuid,p_number text)
returns text language plpgsql security definer set search_path to '' as $$
declare r public.kpi_next_project_register%rowtype; outcome text; obj uuid;
begin
 if auth.uid() is null or public.hub_has_permission(p_tenant,'kpi.manage') is not true then
  raise exception 'Åtkomst saknas' using errcode='42501';
 end if;
 if p_number is null or p_number !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,34}$' then return 'invalid'; end if;
 if exists (select 1 from public.hub_identity_keys k join public.hub_objects o on o.tenant_id=k.tenant_id and o.id=public.hub_resolve_canonical_object_v1(k.tenant_id,k.object_id) and o.object_type='Project' where k.tenant_id=p_tenant and k.object_type='Project' and k.identity_type='next_project_number' and k.identity_value=p_number and k.confidence=1) then return 'matched';end if;
 select * into r from public.kpi_next_project_register where tenant_id=p_tenant and project_number=p_number;
 if not found then return 'not_found'; end if;
 -- Never create competing aliases or promote an uncertain identity.
 if exists (select 1 from public.hub_identity_keys k where k.tenant_id=p_tenant and k.identity_type='next_project_number' and lower(btrim(k.identity_value))=lower(btrim(p_number))) then return 'review';end if;
 -- The imported NeXT project register is direct evidence of its own project number.
 select i.status,i.canonical_object_id into outcome,obj from public.hub_identity_ingest_v1(p_tenant,'Project','next_project_number',r.project_number,r.project_name,jsonb_build_object('source','NEXT','evidence','kpi_next_project_register','project_number',r.project_number,'register_imported_at',r.imported_at),1) i;
 if obj is not null and exists(select 1 from public.hub_identity_keys k where k.tenant_id=p_tenant and k.object_type='Project' and k.identity_type='next_project_number' and k.identity_value=p_number and k.confidence=1) then return outcome; end if;
 return 'review';
end $$;
revoke all on function private.hub_project_report_register_identity_v1(uuid,text) from public,anon;
grant execute on function private.hub_project_report_register_identity_v1(uuid,text) to authenticated;
create or replace function public.hub_project_report_register_identity_v1(p_tenant uuid,p_number text)
returns text language sql security invoker set search_path to '' as $$select private.hub_project_report_register_identity_v1(p_tenant,p_number)$$;
revoke all on function public.hub_project_report_register_identity_v1(uuid,text) from public,anon;
grant execute on function public.hub_project_report_register_identity_v1(uuid,text) to authenticated;