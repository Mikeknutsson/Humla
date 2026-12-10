-- Source observations from project address lists. The existing Next project register
-- supplies the source identity; a Humla object is linked only when resolved.
create table private.hub_next_project_address_observations (
 tenant_id uuid not null references public.hub_tenants(id),
 project_number text not null,
 project_id uuid references public.hub_objects(id),
 address text not null check (length(btrim(address)) between 4 and 240),
 alternative_address text check (length(btrim(alternative_address)) between 4 and 240),
 source_file text not null,
 source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
 imported_at timestamptz not null default now(),
 primary key (tenant_id, source_sha256, project_number)
);
alter table private.hub_next_project_address_observations enable row level security;
revoke all on private.hub_next_project_address_observations from public,anon,authenticated;

create view private.hub_next_project_addresses with (security_invoker=true) as
select distinct on (a.tenant_id,a.project_number)
 a.tenant_id,a.project_number,r.project_name,a.project_id,a.address,a.alternative_address,a.source_file
from private.hub_next_project_address_observations a
join public.kpi_next_project_register r on r.tenant_id=a.tenant_id and r.project_number=a.project_number
order by a.tenant_id,a.project_number,a.imported_at desc,a.source_sha256 desc;
revoke all on private.hub_next_project_addresses from public,anon,authenticated;

-- Keep the existing report and its archive/approval paths. Only apply the new source
-- to the unresolved side of a Flintab delivery. An exact cross-reference is a
-- candidate, since a project address does not establish a particular load's location.
do $migration$
declare definition text:=pg_get_functiondef('private.hub_sortergard_data(uuid,integer)'::regprocedure);
  anchor text;
begin
 anchor:=' case when applied.origin is not null or applied.destination is not null then';
 if strpos(definition,anchor)=0 then raise exception 'Unexpected Sortergården report definition';end if;
 definition:=replace(definition,anchor,' case when np.address is not null then ''likely''
  when applied.origin is not null or applied.destination is not null then');
 definition:=replace(definition,' address_result.origin,address_result.destination,',
 ' case when np.address is not null and delivery.kind=''Inleverans'' then coalesce(nc.selected_address,'''') else address_result.origin end,
 case when np.address is not null and delivery.kind=''Utleverans'' then coalesce(nc.selected_address,'''') else address_result.destination end,');
 definition:=replace(definition,'when applied.origin is not null or applied.destination is not null then ''Sparad adressregel''',
 'when applied.origin is not null or applied.destination is not null then ''Sparad adressregel''');
 definition:=replace(definition,'then ''likely''
  when applied.origin is not null or applied.destination is not null then ''Sparad adressregel''',
 'then ''Next · projektadresslista''
  when applied.origin is not null or applied.destination is not null then ''Sparad adressregel''');
 definition:=replace(definition,'then ''likely''
  when applied.origin is not null or applied.destination is not null then concat_ws',
 'then case when np.alternative_address is not null then ''Adresslistorna anger olika adresser. Kontrollera vägningen.''
            else ''Projektadress från ''||np.source_file||''. Kontrollera platsen för vägningen.'' end
  when applied.origin is not null or applied.destination is not null then concat_ws');
 definition:=replace(definition,' case when applied.destination is not null and delivery.kind=',
 ' case when np.address is not null then case when np.alternative_address is null then 91 else 0 end
  when applied.destination is not null and delivery.kind=');
 definition:=replace(definition,'then ''likely''
  when applied.origin is not null or applied.destination is not null then ''[]''::jsonb',
 'then nc.candidates
  when applied.origin is not null or applied.destination is not null then ''[]''::jsonb');
 anchor:=' where e.tenant_id=p_tenant and e.source_system=';
 if strpos(definition,anchor)=0 then raise exception 'Unexpected Sortergården report source';end if;
 definition:=replace(definition,anchor,$join$
 left join lateral (
  select min(p.address) address,min(p.alternative_address) alternative_address,
   min(p.source_file) source_file,min(p.project_number) project_number
  from private.hub_next_project_addresses p
  where p.tenant_id=e.tenant_id and p_year>=2026 and delivery.kind in ('Inleverans','Utleverans')
   and a.status is distinct from 'verified' and destination_rule.mode is distinct from 'confirmed'
   and p.project_number=any(case when nullif(btrim(e.raw_payload->>'Projekt'),'') is not null
     then array[btrim(e.raw_payload->>'Projekt')]
     else array[btrim(e.raw_payload->>'Ordernr'),btrim(e.raw_payload->>'Referens')] end)
  having count(*)=1
 ) np on true
 left join lateral (
  select case when np.alternative_address is null then np.address end selected_address,
   jsonb_build_array(jsonb_build_object('address',np.address,'source','Next · projektadresslista',
     'reference',np.project_number,'score',case when np.alternative_address is null then 91 else 0 end,
     'reason','Matchande projektnummer i Flintab · '||np.source_file))
    || case when np.alternative_address is null then '[]'::jsonb else
     jsonb_build_array(jsonb_build_object('address',np.alternative_address,'source','Tidigare Flintab-projektlista',
      'reference',np.project_number,'score',0,'reason','Tidigare adressuppgift för samma projekt')) end candidates
 ) nc on np.address is not null
 where e.tenant_id=p_tenant and e.source_system=$join$);
 if strpos(definition,'then nc.candidates')=0 or strpos(definition,'then ''Next · projektadresslista''')=0
  or strpos(definition,'then case when np.alternative_address is not null')=0 then
    raise exception 'Could not integrate the Next address source in all report fields';
 end if;
 execute definition;
end $migration$;

do $migration$
declare definition text:=pg_get_functiondef('private.hub_sortergard_report(uuid,integer,text,jsonb)'::regprocedure);
 anchor text:='select distinct payload->>''projectno'' reference,payload->>''name'' name,';
begin
 if strpos(definition,anchor)=0 then raise exception 'Unexpected Next project search definition';end if;
 -- Imported suggestions are computed from the current source, not necessarily
 -- persisted in the existing per-weighing candidate array.
 if strpos(definition,'where mode=''manual'' or (hub_sortergard_addresses.status=''likely''')=0 then
    raise exception 'Unexpected Sortergården approval guard';
 end if;
 definition:=replace(definition,'where mode=''manual'' or (hub_sortergard_addresses.status=''likely''',
 $approval$where mode='manual' or (entry.source='Next · projektadresslista' and hub_sortergard_addresses.status<>'verified')
    or (hub_sortergard_addresses.status='likely'$approval$);
 definition:=replace(definition,'source=excluded.source,reason=excluded.reason,confidence=100,reviewed_by=auth.uid(),updated_at=now()',
 $approval$source=excluded.source,reason=excluded.reason,confidence=100,reviewed_by=auth.uid(),updated_at=now(),
    candidates=case when entry.source='Next · projektadresslista' then excluded.candidates else hub_sortergard_addresses.candidates end$approval$);
 definition:=replace(definition,anchor,$search$
    select project_number reference,project_name name,candidate.address
    from private.hub_next_project_addresses p
    cross join lateral (values(p.address),(p.alternative_address)) candidate(address)
    where p.tenant_id=p_tenant and candidate.address is not null
     and strpos(lower(concat_ws(' ',p.project_number,p.project_name)),lower(supplied))>0
    union
    select payload->>'projectno' reference,payload->>'name' name,$search$);
 definition:=replace(definition,'and nullif(btrim(payload->>''workplaceaddress1''),'''') is not null
    order by 1,2 limit 20)x);',$search$and nullif(btrim(payload->>'workplaceaddress1'),'') is not null
     and not exists(select 1 from private.hub_next_project_addresses p
       where p.tenant_id=p_tenant and p.project_number=payload->>'projectno')
    order by 1,2,3 limit 20)x);$search$);
 execute definition;
end $migration$;
