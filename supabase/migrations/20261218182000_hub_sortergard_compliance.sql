
-- Annual report evidence for decision MÖ-2022-8, point 7.
-- Keep original weighings intact; no waste code, treatment or end-of-waste is inferred.
create table private.hub_sortergard_reception_evidence (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.hub_tenants(id),
 event_id uuid not null references public.hub_weighing_events(id),
 classification text not null check(classification in ('waste','non_waste')),
 waste_code text check(waste_code ~ '^[0-9]{6}$'),
 last_handler text not null default '' check(length(last_handler)<=400),
 evidence text not null check(length(btrim(evidence)) between 1 and 1000),
 approval_ref text not null default '' check(length(approval_ref)<=400),
 recorded_by uuid not null,
 recorded_at timestamptz not null default now(),
 check((classification='waste' and waste_code is not null and length(btrim(last_handler))>0)
 or (classification='non_waste' and waste_code is null))
);
create index on private.hub_sortergard_reception_evidence(tenant_id,event_id,recorded_at desc,id);
create table private.hub_sortergard_treatment_journal (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.hub_tenants(id),
 treated_on date not null,
 waste_code text not null check(waste_code ~ '^[0-9]{6}$'),
 method text not null check(method in ('crushing','manual_sorting','mechanical_sorting','other')),
 other_method text not null default '' check(length(other_method)<=200),
 weight_kg numeric(15,3) not null check(weight_kg>0),
 ceased_kg numeric(15,3) check(ceased_kg>=0 and ceased_kg<=weight_kg),
 location text not null check(length(btrim(location)) between 1 and 400),
 evidence text not null check(length(btrim(evidence)) between 1 and 1000),
 approval_ref text not null default '' check(length(approval_ref)<=400),
 recorded_by uuid not null,
 recorded_at timestamptz not null default now(),
 voided_at timestamptz, voided_by uuid, void_reason text,
 check(method<>'other' or length(btrim(other_method))>0),
 check((voided_at is null and voided_by is null and void_reason is null) or
 (voided_at is not null and voided_by is not null and void_reason is not null and length(btrim(void_reason)) between 1 and 400))
);
create index on private.hub_sortergard_treatment_journal(tenant_id,treated_on,id);
alter table private.hub_sortergard_reception_evidence enable row level security;
alter table private.hub_sortergard_treatment_journal enable row level security;
revoke all on private.hub_sortergard_reception_evidence,private.hub_sortergard_treatment_journal from public,anon,authenticated;

create function private.hub_sortergard_compliance_snapshot(p_tenant uuid,p_year int)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'receptions',coalesce((
 select jsonb_agg(to_jsonb(x)-'tenant_id'-'recorded_by')
 from (
 select distinct on (r.event_id) r.*
 from private.hub_sortergard_reception_evidence r
 join public.hub_weighing_events e on e.id=r.event_id and e.tenant_id=r.tenant_id
 where r.tenant_id=p_tenant and e.source_system='elleholms_sortergard_excel'
 and e.occurred_at>=make_date(p_year,1,1)::timestamp at time zone 'Europe/Stockholm'
 and e.occurred_at<make_date(p_year+1,1,1)::timestamp at time zone 'Europe/Stockholm'
 order by r.event_id,r.recorded_at desc,r.id desc
 ) x),'[]'::jsonb),
 'treatments',coalesce((select jsonb_agg(to_jsonb(t)-'tenant_id'-'recorded_by'-'voided_by' order by t.treated_on,t.id)
 from private.hub_sortergard_treatment_journal t where t.tenant_id=p_tenant
 and t.treated_on>=make_date(p_year,1,1) and t.treated_on<make_date(p_year+1,1,1)),'[]'::jsonb)
 );
$$;
revoke all on function private.hub_sortergard_compliance_snapshot(uuid,int) from public,anon,authenticated;

-- Lock the new evidence together with the existing weighing archive; old versions remain untouched.
alter table private.hub_sortergard_reports add column compliance jsonb;
create function private.hub_sortergard_lock_compliance()
returns trigger language plpgsql set search_path='' as $$
begin
 new.compliance:=private.hub_sortergard_compliance_snapshot(new.tenant_id,new.year);
 -- A locked workbook is an evidence snapshot, not a declaration of full compliance.
 -- A separate final approval must be implemented after the treatment / inventory review process is agreed.
 new.incomplete:=true;
 return new;
end $$;
revoke all on function private.hub_sortergard_lock_compliance() from public,anon,authenticated;
create trigger hub_sortergard_lock_compliance before insert on private.hub_sortergard_reports
for each row execute function private.hub_sortergard_lock_compliance();

create function private.hub_sortergard_compliance_v1(p_tenant uuid,p_year int,p_action text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare event_ids uuid[]; day date; result jsonb; code text; method text; class text; handler text;
 proof text; approval text; loc text; mass numeric; ceased numeric; other text; n int;
begin
 if auth.uid() is null or public.hub_has_permission(p_tenant,'kpi.manage') is not true then
  raise exception 'Behörighet saknas' using errcode='42501';
 end if;
 if p_year is null or p_year not between 2026 and 2100 then raise exception 'Ogiltigt rapportår'; end if;
 if p_action='read' then
  if nullif(p_args->>'version','') is not null then
   select coalesce(r.compliance,jsonb_build_object('receptions','[]'::jsonb,'treatments','[]'::jsonb,'legacy',true)) into result
   from private.hub_sortergard_reports r where r.tenant_id=p_tenant and r.year=p_year and r.id=(p_args->>'version')::uuid;
   if not found then raise exception 'Rapportversion saknas'; end if;
   return result;
  end if;
  return private.hub_sortergard_compliance_snapshot(p_tenant,p_year);
 end if;
 perform pg_advisory_xact_lock(hashtextextended('sortergard:'||p_tenant::text||':'||p_year,0));
 if p_action='reception' then
  if jsonb_typeof(p_args->'event_ids') is distinct from 'array' or jsonb_array_length(p_args->'event_ids') not between 1 and 150 then raise exception 'Välj 1–150 vägningar'; end if;
  select array_agg(distinct value::uuid) into event_ids from jsonb_array_elements_text(p_args->'event_ids');
  if cardinality(event_ids)<>(select count(*) from public.hub_weighing_events e where e.tenant_id=p_tenant and e.id=any(event_ids)
    and e.source_system='elleholms_sortergard_excel' and e.direction='in' and e.measurement_status<>'void'
    and coalesce(e.source_metadata->>'external_delivery','false')<>'true'
    and e.occurred_at>=make_date(p_year,1,1)::timestamp at time zone 'Europe/Stockholm'
    and e.occurred_at<make_date(p_year+1,1,1)::timestamp at time zone 'Europe/Stockholm') then
   raise exception 'Urvalet innehåller en ogiltig inleverans';
  end if;
  class:=p_args->>'classification'; code:=nullif(regexp_replace(coalesce(p_args->>'waste_code',''),'[[:space:]]','','g'),'');
  handler:=btrim(coalesce(p_args->>'last_handler','')); proof:=btrim(coalesce(p_args->>'evidence','')); approval:=btrim(coalesce(p_args->>'approval_ref',''));
  if class='non_waste' then code:=null; end if;
  insert into private.hub_sortergard_reception_evidence(tenant_id,event_id,classification,waste_code,last_handler,evidence,approval_ref,recorded_by)
  select p_tenant,u.event_id,class,code,handler,proof,approval,auth.uid() from unnest(event_ids) as u(event_id);
  get diagnostics n=row_count;
  return jsonb_build_object('saved',n);
 elsif p_action='treatment' then
  day:=(p_args->>'treated_on')::date;
  if day is null or extract(year from day)<>p_year or day>(now() at time zone 'Europe/Stockholm')::date then raise exception 'Ogiltigt behandlingsdatum'; end if;
  code:=regexp_replace(coalesce(p_args->>'waste_code',''),'[[:space:]]','','g');
  method:=p_args->>'method'; other:=btrim(coalesce(p_args->>'other_method','')); loc:=btrim(coalesce(p_args->>'location',''));
  proof:=btrim(coalesce(p_args->>'evidence','')); approval:=btrim(coalesce(p_args->>'approval_ref',''));
  mass:=(p_args->>'weight_kg')::numeric; ceased:=nullif(p_args->>'ceased_kg','')::numeric;
  if mass is null or mass::text in ('NaN','Infinity','-Infinity') or (ceased is not null and ceased::text in ('NaN','Infinity','-Infinity')) then raise exception 'Ogiltig vikt'; end if;
  insert into private.hub_sortergard_treatment_journal(tenant_id,treated_on,waste_code,method,other_method,weight_kg,ceased_kg,location,evidence,approval_ref,recorded_by)
  values(p_tenant,day,code,method,other,mass,ceased,loc,proof,approval,auth.uid());
  return jsonb_build_object('saved',1);
 elsif p_action='void' then
  if coalesce(length(btrim(p_args->>'reason')),0) not between 1 and 400 then raise exception 'Ange makuleringsorsak'; end if;
  update private.hub_sortergard_treatment_journal set voided_at=now(),voided_by=auth.uid(),void_reason=btrim(p_args->>'reason')
  where tenant_id=p_tenant and id=(p_args->>'id')::uuid and extract(year from treated_on)=p_year and voided_at is null;
  if not found then raise exception 'Behandlingsposten saknas eller är redan makulerad'; end if;
  return jsonb_build_object('saved',1);
 end if;
 raise exception 'Okänd åtgärd';
end $$;
revoke all on function private.hub_sortergard_compliance_v1(uuid,int,text,jsonb) from public,anon;
grant execute on function private.hub_sortergard_compliance_v1(uuid,int,text,jsonb) to authenticated;
create function public.hub_sortergard_compliance_v1(p_tenant uuid,p_year int,p_action text,p_args jsonb)
returns jsonb language sql set search_path='' as $$
 select private.hub_sortergard_compliance_v1(p_tenant,p_year,p_action,p_args)
$$;
revoke all on function public.hub_sortergard_compliance_v1(uuid,int,text,jsonb) from public,anon;
grant execute on function public.hub_sortergard_compliance_v1(uuid,int,text,jsonb) to authenticated;
