CREATE OR REPLACE FUNCTION private.hub_workify_name_fallback_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rule private.hub_workify_name_vehicle_rules; label text; article record; errors jsonb; canonical_hired uuid;
begin
 if new.validation_errors ? 'Importen återtagen eller ersatt; ingår inte i beräkningar' then return new; end if;
 if new.data_kind<>'revenue' or not(new.source_data ? 'Ordernummer') then return new;end if;
 if new.amount=0 or (new.amount is null and nullif(trim(new.source_data->>'Summa'),'') is null) then
  new.amount:=0;new.is_valid:=true;new.validation_errors:='[]';new.vehicle_registration:=null;new.vehicle_object_id:=null;
  new.allocation:=coalesce(new.allocation,'{}')||jsonb_build_object('target','ignored','resolution','workify_no_amount');return new;
 end if;
 -- Explicit assignments are immutable to automatic fallback.
 if coalesce(new.allocation->>'manual_override','false')='true' or coalesce(new.allocation->>'target','') in ('project','ignored') then return new;end if;
 -- A verified Workify placeholder is a vehicle identity even though it is not a registration plate.
 if new.vehicle_object_id is null and new.occurred_on is not null and new.amount is not null
  and upper(coalesce(nullif(trim(new.source_data->>'RegNr'),''),
     nullif(trim(new.source_data->>'Fordon'),''),nullif(trim(new.source_data->>'Fordonsbeteckning'),''),''))='LASTBIL' then
  select a.* into article from public.kpi_workify_article_rules a
   where a.tenant_id=new.tenant_id and a.enabled
    and a.article_number=private.hub_workify_article_code_v1(new.tenant_id,new.source_data)
    and new.occurred_on between a.valid_from and coalesce(a.valid_to,'infinity'::date)
   order by a.valid_from desc,a.id limit 1;
  if found and article.target_type='vehicle' and article.revenue_category<>'ignored' then
   select case when count(distinct o.id)=1 then min(o.id::text)::uuid end into canonical_hired
   from public.hub_identity_keys k join public.hub_objects o on o.id=k.object_id and o.tenant_id=k.tenant_id
   where k.tenant_id=new.tenant_id and k.identity_type='workify_vehicle_label'
    and upper(trim(k.identity_value))='LASTBIL' and k.confidence=1
    and o.object_type='Vehicle' and o.status='active';
   if canonical_hired is not null then
    select coalesce(jsonb_agg(e),'[]') into errors from jsonb_array_elements_text(coalesce(new.validation_errors,'[]')) e
    where e not in ('Workify-artikeln ska till fordon: registreringsnummer behöver mappas','Fordonsbeteckning saknar verifierad regnummerkoppling');
    new.vehicle_object_id:=canonical_hired;
    new.vehicle_registration:='LASTBIL';
    new.validation_errors:=errors;
    new.is_valid:=jsonb_array_length(errors)=0;
    new.allocation:=coalesce(new.allocation,'{}')||jsonb_build_object('target','vehicle','resolution','verified_workify_vehicle_label');
    return new;
   end if;
  end if;
 end if;
 if nullif(trim(new.source_data->>'RegNr'),'') is not null or nullif(trim(new.source_data->>'Fordon'),'') is not null or new.vehicle_object_id is not null or new.vehicle_registration is not null or new.occurred_on is null then return new;end if;
 select * into article from public.kpi_workify_article_rules where tenant_id=new.tenant_id and enabled and article_number=new.source_data->>'Artikelnummer' and new.occurred_on between valid_from and coalesce(valid_to,'infinity'::date) order by valid_from desc limit 1;
 if not found or article.target_type<>'vehicle' or article.revenue_category='ignored' then return new;end if;
 select * into rule from private.hub_workify_name_vehicle_rules where tenant_id=new.tenant_id and name_key=lower(regexp_replace(trim(coalesce(nullif(trim(new.source_data->>'Tilldelad'),''),new.source_data->>'Förare')),'[[:space:]]+',' ','g')) and new.occurred_on between valid_from and coalesce(valid_to,'infinity'::date);
 if not found then return new;end if;
 select coalesce(data->>'registration_number',data->>'name') into label from public.hub_objects where id=rule.vehicle_object_id and tenant_id=new.tenant_id and object_type='Vehicle';
 if nullif(label,'') is null then return new;end if;
 select coalesce(jsonb_agg(e),'[]') into errors from jsonb_array_elements_text(new.validation_errors)e where e not in ('Workify-artikeln ska till fordon: registreringsnummer behöver mappas','Fordonsbeteckning saknar verifierad regnummerkoppling');
 new.vehicle_object_id:=rule.vehicle_object_id;new.vehicle_registration:=case when label='INHYRDLASTBIL' then 'LASTBIL' else label end;new.project_reference:=case when label='INHYRDLASTBIL' then '9009' else null end;new.validation_errors:=errors;new.is_valid:=jsonb_array_length(errors)=0;
 new.allocation:=coalesce(new.allocation,'{}')-'project_carrier_reference'-'project_carrier_fallback'||jsonb_build_object('target','vehicle','resolution','confirmed_workify_name_fallback','name_rule_id',rule.id,'name_rule_valid_from',rule.valid_from,'resolved_name',rule.name);
 return new;
end $function$;


create function private.hub_backfill_workify_lastbil_v1(p_tenant_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
 if auth.uid() is null or not coalesce(public.hub_has_permission(p_tenant_id,'kpi.manage'),false) then
  raise exception 'KPI management access required' using errcode='42501';
 end if;
-- Apply the same trigger to existing eligible revenue carrying the verified placeholder.
with candidates as materialized (
 select r.id
 from public.kpi_import_rows r join lateral (
  select a.target_type,a.revenue_category from public.kpi_workify_article_rules a
  where a.tenant_id=r.tenant_id and a.enabled
   and a.article_number=private.hub_workify_article_code_v1(r.tenant_id,r.source_data)
   and r.occurred_on between a.valid_from and coalesce(a.valid_to,'infinity'::date)
  order by a.valid_from desc,a.id limit 1
 ) a on a.target_type='vehicle' and a.revenue_category<>'ignored'
 where r.data_kind='revenue' and r.source_data?'Ordernummer' and r.vehicle_object_id is null
  and r.amount is not null and r.amount<>0 and r.occurred_on is not null
  and not coalesce(r.validation_errors,'[]')?'Importen återtagen eller ersatt; ingår inte i beräkningar'
  and not coalesce(r.allocation->>'manual_override','false')='true'
  and coalesce(r.allocation->>'target','') not in ('project','ignored')
  and upper(coalesce(nullif(trim(r.source_data->>'RegNr'),''),nullif(trim(r.source_data->>'Fordon'),''),
    nullif(trim(r.source_data->>'Fordonsbeteckning'),''),''))='LASTBIL'
  and not exists(select from private.hub_workify_reconciliation_audit j where j.row_id=r.id and j.action='superseded_revision')
  and r.tenant_id=p_tenant_id
  and exists(select from public.hub_identity_keys k where k.tenant_id=r.tenant_id and k.identity_type='workify_vehicle_label'
    and upper(trim(k.identity_value))='LASTBIL' and k.confidence=1)
)
update public.kpi_import_rows r set allocation=coalesce(r.allocation,'{}')||jsonb_build_object('review_reason','Bekräftad Workify-beteckning LASTBIL: Inhyrd lastbil')
from candidates c where r.id=c.id;

 get diagnostics changed=row_count;
 return changed;
end $$;
revoke all on function private.hub_backfill_workify_lastbil_v1(uuid) from public, anon, authenticated;
