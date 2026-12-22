-- Check the invoice's exact project number against canonical Hub identity and
-- the imported register. The preview is read only.
create function private.hub_next_invoice_project_status_v1(t uuid,p_numbers text[])
returns table(project_number text,project_name text,status text)
language sql stable security definer set search_path='' as $$
 select requested.number,r.project_name,
  case when links.confirmed=1 then 'linked'
   when links.candidates>0 then 'review'
   when r.project_number is not null then 'register'
   when exists(select 1 from public.kpi_next_project_register other
    where other.tenant_id=t and lower(trim(other.project_number))=lower(requested.number)) then 'review'
   else 'missing' end
 from (select distinct unnest(p_numbers) number) requested
 left join public.kpi_next_project_register r on r.tenant_id=t and r.project_number=requested.number
 cross join lateral (
  select count(*) candidates,count(distinct o.id) filter(where k.confidence=1 and k.object_type='Project' and k.identity_value=requested.number) confirmed
  from public.hub_identity_keys k
  left join public.hub_objects o on o.tenant_id=k.tenant_id and o.object_type='Project'
   and o.id=public.hub_resolve_canonical_object_v1(t,k.object_id)
  where k.tenant_id=t and k.identity_type='next_project_number'
   and lower(trim(k.identity_value))=lower(requested.number)
 ) links
 where auth.uid() is not null and public.hub_has_permission(t,'kpi.manage')
 order by requested.number
$$;
revoke all on function private.hub_next_invoice_project_status_v1(uuid,text[]) from public,anon,authenticated;
grant execute on function private.hub_next_invoice_project_status_v1(uuid,text[]) to authenticated;

create function public.hub_next_invoice_project_status_v1(t uuid,p_numbers text[])
returns table(project_number text,project_name text,status text)
language sql stable security invoker set search_path='' as $$
 select * from private.hub_next_invoice_project_status_v1(t,p_numbers)
$$;
revoke all on function public.hub_next_invoice_project_status_v1(uuid,text[]) from public,anon,authenticated;
grant execute on function public.hub_next_invoice_project_status_v1(uuid,text[]) to authenticated;

-- An administrator who recognizes the exact NeXT number on the invoice can
-- register it with an explicit name. Record provenance on the Hub identity.
create function private.hub_next_invoice_add_project_v1(t uuid,p_number text,p_name text)
returns text language plpgsql security definer set search_path='' as $$
declare project_status text; object_id uuid;
begin
 if auth.uid() is null or public.hub_has_permission(t,'kpi.manage') is not true then
  raise exception 'Importbehörighet saknas.' using errcode='42501';
 end if;
 if p_number is null or p_number !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,34}$'
  or nullif(btrim(p_name),'') is null or length(btrim(p_name))>200 then
  raise exception 'Ange projektnamnet från NeXT, högst 200 tecken.' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('next-project-upload:'||t::text,0));
 select status into project_status from private.hub_next_invoice_project_status_v1(t,array[p_number]);
 if project_status in ('linked','register') then return project_status;end if;
 if project_status is distinct from 'missing' then
  raise exception 'Projekt % har en befintlig koppling som behöver granskas.',p_number using errcode='22023';
 end if;
 select i.canonical_object_id into object_id
 from public.hub_identity_ingest_v1(t,'Project','next_project_number',p_number,btrim(p_name),
  jsonb_build_object('source','NEXT','evidence','invoice_import_user_confirmed','project_number',p_number,'confirmed_by',auth.uid()),1) i;
 select status into project_status from private.hub_next_invoice_project_status_v1(t,array[p_number]);
 if object_id is null or project_status is distinct from 'linked' then
  raise exception 'Projekt % kunde inte kopplas entydigt.',p_number using errcode='22023';
 end if;
 insert into public.kpi_next_project_register(tenant_id,project_number,project_name)
 values(t,p_number,btrim(p_name))
 on conflict(tenant_id,project_number) do nothing;
 return 'linked';
end
$$;
revoke all on function private.hub_next_invoice_add_project_v1(uuid,text,text) from public,anon,authenticated;
grant execute on function private.hub_next_invoice_add_project_v1(uuid,text,text) to authenticated;

create function public.hub_next_invoice_add_project_v1(t uuid,p_number text,p_name text)
returns text language sql security invoker set search_path='' as $$
 select private.hub_next_invoice_add_project_v1(t,p_number,p_name)
$$;
revoke all on function public.hub_next_invoice_add_project_v1(uuid,text,text) from public,anon,authenticated;
grant execute on function public.hub_next_invoice_add_project_v1(uuid,text,text) to authenticated;

-- The existing invoice transaction creates verified links to existing NeXT
-- register entries before inserting any invoices.
do $migration$
declare
 definition text:=pg_get_functiondef('private.hub_next_invoice_upload(uuid,uuid,text,text,text,jsonb)'::regprocedure);
 anchor text:=' row_count:=jsonb_array_length(p_rows);';
begin
 if strpos(definition,anchor)=0 or strpos(definition,'inserted integer;')=0 then
  raise exception 'Unexpected NeXT invoice upload definition';
 end if;
 definition:=replace(definition,'inserted integer;','inserted integer; project_numbers text[]; project text; blocked text;');
 definition:=replace(definition,anchor,$body$
 select array_agg(distinct r->>'project_number') into project_numbers from jsonb_array_elements(p_rows) r;
 for project in
  select project_number from private.hub_next_invoice_project_status_v1(t,project_numbers) where status='register'
 loop
  perform private.hub_project_report_register_identity_v1(t,project);
 end loop;
 select string_agg(p.project_number,', ' order by p.project_number) into blocked
 from (select project_number from private.hub_next_invoice_project_status_v1(t,project_numbers)
  where status<>'linked' order by project_number limit 15) p;
 if blocked is not null then
  raise exception 'Projekt som behöver åtgärdas i förhandsgranskningen: %.',blocked using errcode='22023';
 end if;
 row_count:=jsonb_array_length(p_rows);$body$);
 execute definition;
end
$migration$;

notify pgrst,'reload schema';
