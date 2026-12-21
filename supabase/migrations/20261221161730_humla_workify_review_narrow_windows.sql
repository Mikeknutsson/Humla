-- Keep source JSON out of the expensive ranking sorts; restore it on the final row ID.
CREATE OR REPLACE FUNCTION private.hub_workify_review_rows_v1(p_tenant uuid)
 RETURNS TABLE(row_id uuid, batch_id uuid, row_number integer, occurred_on date, amount numeric, currency text, order_number text, original_status text, effective_status text, review_state text, reason text, canonical_row_id uuid, allocation_review boolean, source_data jsonb, validation_errors jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with source as materialized (
  select r.id,r.batch_id,r.row_number,r.occurred_on,r.amount,r.quantity,coalesce(nullif(r.currency,''),'SEK') currency,
   r.is_valid,r.created_at,r.source_fingerprint,
   private.hub_workify_effective_source_v1(r.id,r.source_data) observed,
   private.hub_workify_financially_eligible_v1(r.is_valid,r.validation_errors) financially_eligible
  from public.kpi_import_rows r where r.tenant_id=p_tenant and r.data_kind='revenue' and r.source_data ? 'Ordernummer'
 ), signatures as materialized (
  select s.*,private.hub_workify_content_key_v2(occurred_on,amount,quantity,observed-'ExterntDokumentnummer')||':'||currency||':'||financially_eligible::text sig
  from source s
 ), refs as (
  select sig,max(nullif(observed->>'ExterntDokumentnummer','')) doc,
   max(private.hub_workify_status_rank_v1(observed->>'Orderstatus'))filter(where nullif(observed->>'ExterntDokumentnummer','') is not null) status_rank
  from signatures group by sig having count(distinct nullif(observed->>'ExterntDokumentnummer',''))=1
 ), completed as materialized (
  select s.*,case when nullif(observed->>'ExterntDokumentnummer','') is null
    and private.hub_workify_status_rank_v1(observed->>'Orderstatus')<r.status_rank
    then observed||jsonb_build_object('ExterntDokumentnummer',r.doc) else observed end projected
  from signatures s left join refs r using(sig)
 ), keyed as (
  select c.id,c.batch_id,c.row_number,c.occurred_on,c.amount,c.currency,c.is_valid,c.created_at,
   c.source_fingerprint,c.financially_eligible,projected->>'Orderstatus' as projected_status,
   private.hub_workify_content_key_v2(occurred_on,amount,quantity,projected)||':'||currency||':'||financially_eligible::text fp
  from completed c
 ), numbered as (
  select k.*,case when source_fingerprint ~ '^workify-file-v[12]:[a-f0-9]+:[0-9]+$'
   then split_part(source_fingerprint,':',3)::bigint
   else row_number()over(partition by fp,batch_id order by row_number,id) end occurrence
  from keyed k
 ), ranked as materialized (
  select n.*,first_value(id)over(partition by fp,occurrence order by is_valid desc,created_at,row_number,id) canonical_id,
   first_value(projected_status)over(partition by fp,occurrence
    order by private.hub_workify_status_rank_v1(projected_status) desc,created_at desc,id) latest_status
  from numbered n
 ), classified as (
  select r.*,original.source_data,original.validation_errors,case
   when amount=0 then 'ignored_zero'
   when amount is null or amount::text in ('NaN','Infinity','-Infinity') or occurred_on is null then 'invalid'
   when nullif(trim(source_data->>'Ordernummer'),'') is null then 'review_required'
   when coalesce(validation_errors,'[]') ? 'Importen återtagen eller ersatt; ingår inte i beräkningar' then 'excluded_withdrawn'
   when coalesce(validation_errors,'[]') ? 'Fakturan finns i NeXT intäktsbokföring; fakturaunderlag räknas inte som ytterligare intäkt' then 'excluded_accounted_elsewhere'
   when not financially_eligible then 'review_required'
   when id<>canonical_id then 'candidate_duplicate'
   when coalesce(latest_status,'') not in ('Reported','ReadyForInvoicing','Invoiced') then 'excluded_status'
   else 'candidate_include' end state
  from ranked r join (select id as original_id,source_data,validation_errors from public.kpi_import_rows where tenant_id=p_tenant) original on original.original_id=r.id
 )
 select id,batch_id,row_number,occurred_on,amount,currency,source_data->>'Ordernummer',source_data->>'Orderstatus',latest_status,state,
  case state when 'candidate_include' then 'content_occurrence_requires_approval'
   when 'candidate_duplicate' then 'same_content_occurrence_across_imports'
   when 'excluded_status' then 'outside_three_eligible_statuses'
   when 'review_required' then 'identity_or_financial_validation_unresolved'
   else state end,
  canonical_id,not coalesce(is_valid,false),source_data,validation_errors from classified;
$function$;
