CREATE OR REPLACE FUNCTION public.hub_save_stena_review_search(p_tenant uuid, p_month date, p_page integer, p_only_review boolean, p_row_id text, p_fingerprint text, p_revision integer, p_state text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '15s'
AS $function$
declare
 current_row jsonb;
 note text := btrim(coalesce(p_note,''));
begin
 if auth.uid() is null or not public.hub_can_manage_transport(p_tenant) then
  raise exception 'Access denied' using errcode = '42501';
 end if;
 if p_row_id is null or char_length(p_row_id) not between 1 and 200
    or p_revision is null or p_revision < 0
    or p_state is null or p_state not in ('todo','in_progress','reviewed')
    or char_length(note) > 1000 then
  raise exception 'Invalid review' using errcode = '22023';
 end if;

 perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || ':stena-review:' || p_row_id,0));
 select r into current_row
 from jsonb_array_elements(public.hub_stena_settlement_workspace_search(p_tenant,p_month,0,false,'',p_row_id)->'rows') r
 where r->>'id'=p_row_id;
 if current_row is null or current_row->>'fingerprint' is distinct from p_fingerprint
    or (current_row->>'revision')::integer is distinct from p_revision then
  raise exception 'Review or source changed' using errcode = '40001';
 end if;

 insert into private.hub_stena_review_events(tenant_id,row_id,revision,fingerprint,state,note,updated_by)
 values(p_tenant,p_row_id,p_revision+1,p_fingerprint,p_state,note,auth.uid());
end;
$function$;

CREATE OR REPLACE FUNCTION public.hub_save_workify_weekly_review(p_tenant uuid, p_partner text, p_row_id text, p_fingerprint text, p_revision integer, p_day date, p_state text, p_note text, p_registration text, p_reference text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '30s'
 SET jit TO 'off'
AS $function$
declare
 current_fingerprint text;
 current_revision integer;
 note text := btrim(coalesce(p_note,''));
 registration text := nullif(regexp_replace(upper(coalesce(p_registration,'')), '[[:space:]-]', '', 'g'),'');
 reference text := nullif(btrim(coalesce(p_reference,'')),'');
begin
 if auth.uid() is null or public.hub_can_manage_transport(p_tenant) is not true then
  raise exception 'Transportadministration krävs' using errcode='42501';
 end if;
 if p_partner is null or p_partner not in ('stena','bjorklunds-grus','flexilast')
  or p_row_id is null or char_length(p_row_id) not between 1 and 200
  or p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{32}$'
  or p_day is null or p_revision is null or p_revision not between 0 and 2147483646
  or p_state is null or p_state not in ('todo','in_progress','reviewed')
  or char_length(note)>1000 or char_length(reference)>100
  or (registration is not null and registration !~ '^[A-Z]{3}[0-9]{2}[A-Z0-9]$') then
  raise exception 'Kontrollera status, registreringsnummer eller referens' using errcode='22023';
 end if;

 if p_partner='stena' then
  perform public.hub_save_stena_review_search(p_tenant,date_trunc('month',p_day)::date,0,false,
   p_row_id,p_fingerprint,p_revision,p_state,note);
 else
  perform pg_advisory_xact_lock(hashtextextended(p_tenant||':'||p_partner||':'||p_row_id,0));
  select r.fingerprint into current_fingerprint
  from private.hub_workify_weekly_partner_rows(p_tenant,p_partner) r
  where r.id=p_row_id and r.day=p_day;
  select coalesce(max(revision),0) into current_revision
  from private.hub_workify_weekly_review_events
  where tenant_id=p_tenant and partner=p_partner and row_id=p_row_id;
  if current_fingerprint is distinct from p_fingerprint or current_revision<>p_revision then
   raise exception 'Granskningen eller underlaget har ändrats' using errcode='40001';
  end if;
 end if;
 insert into private.hub_workify_weekly_review_events
  (tenant_id,partner,row_id,revision,fingerprint,state,note,corrected_registration,corrected_reference,updated_by)
 values (p_tenant,p_partner,p_row_id,p_revision+1,p_fingerprint,p_state,note,registration,reference,auth.uid());
end $function$;
