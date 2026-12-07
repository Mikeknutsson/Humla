-- Workify used 3-30 for both Lövflis and MB Tippavgift KM Schakt.
-- Mike confirmed 3-33 for the latter on 2026-12-07. Keep imported rows intact.
create or replace function private.hub_workify_article_code_v1(p_tenant uuid, p_source jsonb)
returns text language sql immutable set search_path = '' as $fn$
  select case when p_tenant = '944597b6-9c46-4bef-998d-f19e23c4245b'::uuid
    and nullif(btrim(p_source->>'Ordernummer'),'') is not null
    and btrim(p_source->>'Artikelnummer') = '3-30'
    and lower(regexp_replace(btrim(p_source->>'Artikelnamn'),'[[:space:]]+',' ','g')) = 'mb tippavgift km schakt'
   then '3-33' else p_source->>'Artikelnummer' end
$fn$;
revoke all on function private.hub_workify_article_code_v1(uuid,jsonb) from public, anon, authenticated;

create or replace function private.hub_workify_project_article_source_v1(p_tenant uuid,p_source jsonb)
returns jsonb language sql immutable set search_path = '' as $fn$
  select case when article_code is distinct from p_source->>'Artikelnummer'
   then p_source||jsonb_build_object('Artikelnummer',article_code,'_humla_original_article_number',p_source->>'Artikelnummer')
   else p_source end
  from (select private.hub_workify_article_code_v1(p_tenant,p_source) article_code) normalized
$fn$;
revoke all on function private.hub_workify_project_article_source_v1(uuid,jsonb) from public, anon, authenticated;

-- The financial readers share the same rule lookup and output article number.
-- Leave status, amounts, row identity and the raw source used for duplicate detection intact.
do $migration$
declare signature text; definition text; revised text;
begin
 foreach signature in array array[
  'private.hub_kpi_financial_facts_v1(uuid,date,date)',
  'private.hub_kpi_financial_month_facts_v1(uuid,date,date,integer[])',
  'private.hub_kpi_financial_source_facts_v1(uuid,date,date,integer[],text[])'
 ] loop
  definition := pg_get_functiondef(signature::regprocedure);
  revised := replace(definition,$old$a.article_number=coalesce(x.source_data->>'Artikelnummer','')$old$,
    $new$a.article_number=coalesce(private.hub_workify_article_code_v1(x.tenant_id,x.source_data),'')$new$);
  if revised=definition then raise exception 'Missing Workify rule lookup in %',signature; end if;
  definition := revised;
  revised := replace(definition,
    'private.hub_workify_reporting_source_v1(x.id,x.source_data,x.is_valid)',
    'private.hub_workify_project_article_source_v1(x.tenant_id,private.hub_workify_reporting_source_v1(x.id,x.source_data,x.is_valid))');
  if revised=definition then raise exception 'Missing Workify source projection in %',signature; end if;
  execute revised;
 end loop;

 definition := pg_get_functiondef('public.hub_workify_review_v1(uuid,integer,text)'::regprocedure);
 revised := replace(definition, 'select c.*,b.file_name from compared c',
   'select c.*,b.file_name,private.hub_workify_project_article_source_v1(p_tenant_id,c.source_data) as effective_source from compared c');
 if revised=definition then raise exception 'Missing Workify review projection'; end if;
 definition := revised;
 revised := replace(definition,$old$(to_jsonb(i)-'amount'-'prepared_amount')||jsonb_build_object('amount',i.amount::text,'prepared_amount',i.prepared_amount::text)$old$,
  $new$(to_jsonb(i)-'amount'-'prepared_amount'-'effective_source')||jsonb_build_object(
   'amount',i.amount::text,'prepared_amount',i.prepared_amount::text,'source_data',i.effective_source,
   'validation_errors',case when i.effective_source->>'_humla_original_article_number'='3-30'
    then coalesce((select jsonb_agg(case when e.message='Ej mappad Workify-artikel: 3-30' then 'Ej mappad Workify-artikel: 3-33' else e.message end order by e.position)
     from jsonb_array_elements_text(i.validation_errors) with ordinality as e(message,position)),'[]'::jsonb)
    else i.validation_errors end)$new$);
 if revised=definition then raise exception 'Missing Workify review item serialization'; end if;
 execute revised;

 definition := pg_get_functiondef('public.hub_kpi_resolve_workify_import_v1(uuid,uuid)'::regprocedure);
 revised := regexp_replace(definition,$pattern$a\.article_number\s*=\s*r\.source_data\s*->>\s*'Artikelnummer'$pattern$,
    'a.article_number=private.hub_workify_article_code_v1(r.tenant_id,r.source_data)','g');
 if revised=definition then raise exception 'Missing Workify import resolver lookup'; end if;
 execute revised;
end $migration$;

update private.hub_kpi_report_state set status='queued',requested_at=clock_timestamp(),error_code=null
where tenant_id='944597b6-9c46-4bef-998d-f19e23c4245b' and status<>'queued' and requested_by is not null;
