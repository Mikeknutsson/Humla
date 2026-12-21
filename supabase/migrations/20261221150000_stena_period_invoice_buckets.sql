CREATE OR REPLACE FUNCTION public.hub_stena_period_buckets(p_tenant uuid, p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '25s'
 SET jit TO 'off'
AS $function$
declare
 next_month date;
 active_report uuid;
 result jsonb;
begin
 if auth.uid() is null or not public.hub_can_manage_transport(p_tenant) then
  raise exception 'Access denied' using errcode = '42501';
 end if;
 if p_month is null or extract(day from p_month) <> 1 then
  raise exception 'Invalid period or page' using errcode = '22023';
 end if;
 next_month := (p_month + interval '1 month')::date;

 select s.active_generation into active_report
 from private.hub_kpi_report_state s where s.tenant_id = p_tenant;

 with source_rows as materialized (
  select distinct on (r.revenue_object_id, f.source_kind)
   r.revenue_object_id, r.booking, r.occurred_on, r.registration,
   r.amount, f.source_kind, f.file_name
  from private.hub_stena_rows_v1 r
  join private.hub_stena_files_v1 f using (tenant_id, file_hash)
  where r.tenant_id = p_tenant and f.complete
   and r.revenue_object_id in (select k.revenue_object_id from private.hub_stena_rows_v1 k where k.tenant_id=p_tenant and k.occurred_on>=p_month and k.occurred_on<next_month)
  order by r.revenue_object_id, f.source_kind, f.uploaded_at desc, f.file_hash
 ), bookings as materialized (
  select distinct on (s.revenue_object_id)
   s.revenue_object_id, s.booking, s.occurred_on, s.registration, s.source_kind, s.amount
  from source_rows s
  order by s.revenue_object_id, (s.source_kind = 'settled') desc
 ), active_matches as materialized (
  select a.fact_id, a.before_fact, a.portal_ids
  from private.hub_stena_projection_audit_v1 a
  left join bookings b on cardinality(a.portal_ids) = 1 and b.revenue_object_id = a.portal_ids[1]
  left join lateral (
   select true as retained from private.hub_kpi_prepared_facts f
   where f.tenant_id = p_tenant and f.generation_id = active_report and f.fact_id = a.fact_id
   limit 1
  ) current_fact on true
  where a.tenant_id = p_tenant and a.generation_id = active_report
    and current_fact.retained is null
    and case when cardinality(a.portal_ids) = 1
         then b.occurred_on >= p_month and b.occurred_on < next_month
         else (a.before_fact->>'occurred_on')::date >= p_month
           and (a.before_fact->>'occurred_on')::date < next_month
        end
 ), matches as (
  select a.portal_ids[1] as booking_id, sum((a.before_fact->>'amount')::numeric) as amount,
   array_agg(distinct nullif(btrim(a.before_fact#>>'{original,Ordernummer}'),'') order by nullif(btrim(a.before_fact#>>'{original,Ordernummer}'),''))
    filter(where nullif(btrim(a.before_fact#>>'{original,Ordernummer}'),'') is not null) as workify_orders
  from active_matches a
  where cardinality(a.portal_ids) = 1
  group by a.portal_ids[1]
 ), workify_rows as materialized (
  select f.fact_id, f.occurred_on, f.vehicle, f.amount,
   coalesce(f.original->>'Littranummer','') as reference,
   array_remove(array[nullif(btrim(f.original->>'Ordernummer'),'')],null) as workify_orders,
   regexp_replace(upper(coalesce(nullif(f.original->>'RegNr',''),f.vehicle)), '[^A-Z0-9]', '', 'g') as registration,
   array(select (number)[1] from regexp_matches(coalesce(f.original->>'Littranummer','') || ' ' ||
    coalesce(f.original->>'ArtikelKommentar',''), '(?<![0-9])[0-9]{8}(?![0-9])', 'g') number) as booking_numbers
  from private.hub_kpi_prepared_facts f
  where f.tenant_id = p_tenant and f.generation_id = active_report
    and f.occurred_on >= p_month and f.occurred_on < next_month and f.kind = 'revenue' and f.source = 'Workify'
    and f.original->>'Kundnamn' in ('Elleholms Maskin (STENA)', 'Stena Recycling AB')
    and not coalesce((f.original->>'_humla_excluded_from_kpi')::boolean,false)
 ), reserved_bookings as (
  select unnest(a.portal_ids) as id from active_matches a
  union
  select b.revenue_object_id from bookings b
  join (select distinct unnest(booking_numbers) as booking from workify_rows) w using (booking)
 ), fallback_candidates as (
  select b.revenue_object_id as booking_id, w.fact_id, w.amount,
   count(*) over(partition by b.revenue_object_id) as by_booking,
   count(*) over(partition by w.fact_id) as by_workify
  from bookings b
  join workify_rows w on w.occurred_on = b.occurred_on
   and w.registration = regexp_replace(upper(b.registration), '[^A-Z0-9]', '', 'g')
   and w.amount = b.amount
  where b.occurred_on >= p_month and b.occurred_on < next_month
   and w.registration ~ '^[A-Z]{3}[0-9]{2}[A-Z0-9]$' and w.amount <> 0
   and cardinality(w.booking_numbers) = 0
   and not exists(select 1 from reserved_bookings r where r.id = b.revenue_object_id)
 ), fallback as materialized (
  select c.booking_id,c.fact_id,c.amount,w.workify_orders
  from fallback_candidates c join workify_rows w using(fact_id)
  where c.by_booking = 1 and c.by_workify = 1
 ), comparison as (
  select b.revenue_object_id::text as id, b.booking, b.occurred_on as date,
   b.registration, coalesce(m.amount,a.amount) as workify, h.amount as history, s.amount as settled,
   h.file_name as history_file, s.file_name as settled_file,
   s.amount - h.amount as settlement_difference, coalesce(m.amount,a.amount) - coalesce(o.amount,b.amount) as workify_difference,
   case
    when coalesce(o.amount,b.amount) is null then 'missing_amount'
    when abs(coalesce(m.amount,a.amount) - coalesce(o.amount,b.amount)) >= 1 or abs(s.amount - h.amount) >= 1 then 'difference'
    when active_report is not null and coalesce(m.amount,a.amount) is null then 'portal_only'
    when s.amount is null then 'open'
    else 'matched'
   end as status,
   case when a.fact_id is not null then 'registration_date_amount' when m.booking_id is not null then 'booking' end as match_method,
   a.fact_id as fallback_fact_id, coalesce(m.workify_orders,a.workify_orders,array[]::text[]) as workify_orders
  from bookings b
  left join source_rows h on h.revenue_object_id = b.revenue_object_id and h.source_kind = 'history'
  left join source_rows s on s.revenue_object_id = b.revenue_object_id and s.source_kind = 'settled'
  left join matches m on m.booking_id = b.revenue_object_id
  left join fallback a on a.booking_id = b.revenue_object_id
  left join private.hub_stena_amount_overrides_v1 o on o.tenant_id = p_tenant and o.revenue_object_id = b.revenue_object_id
  where b.occurred_on >= p_month and b.occurred_on < next_month
  union all
  select 'workify:' || w.fact_id, w.reference, w.occurred_on, w.vehicle, w.amount,
   null, null, null, null, null, null, 'workify_only', null, null, w.workify_orders
  from workify_rows w where not exists(select 1 from fallback a where a.fact_id=w.fact_id)
  union all
  select 'workify:' || a.fact_id, coalesce(a.before_fact#>>'{original,Littranummer}',''),
   (a.before_fact->>'occurred_on')::date, a.before_fact->>'vehicle', (a.before_fact->>'amount')::numeric,
   null, null, null, null, null, null, 'multiple_bookings', null, null, array_remove(array[nullif(btrim(a.before_fact#>>'{original,Ordernummer}'),'')],null)
  from active_matches a
  where cardinality(a.portal_ids) > 1
 ), fingerprints as (
  select c.*, md5(jsonb_build_array(c.booking,c.date,c.registration,c.workify,c.history,c.settled,
   c.workify_difference,c.settlement_difference,c.status)::text || coalesce(':' || c.fallback_fact_id,'')) as fingerprint
  from comparison c
 ), prioritized as (
  select c.*,
   c.workify - c.settled as shortfall,
   case when c.settled is null then c.workify - c.history end as history_shortfall,
   coalesce(c.settled is null and c.workify >= 200 and c.workify - c.history < 200,false) as awaiting_settlement,
   c.workify is null and c.settled is not null and active_report is not null as settled_only,
   case
    when c.workify is null then null
    when c.settled is not null then case when c.workify - c.settled >= 200 then 'underpaid' end
    when c.workify < 200 then null
    when c.status in ('workify_only','multiple_bookings') then 'needs_match'
    when c.history is null then 'missing_history_amount'
    when c.workify - c.history >= 200 then 'history_difference'
   end as review_reason
  from fingerprints c
 ), reviewed as materialized (
  select c.*, coalesce(e.revision,0) as revision, e.note, e.updated_at,
   case when e.fingerprint is distinct from c.fingerprint then 'todo' else e.state end as review_state,
   coalesce(e.fingerprint <> c.fingerprint,false) as changed_since_review,
   c.review_reason is not null and
   (e.state is distinct from 'reviewed' or e.fingerprint is distinct from c.fingerprint) as needs_review
  from prioritized c
  left join lateral (
   select revision, note, state, fingerprint, updated_at from private.hub_stena_review_events e
   where e.tenant_id=p_tenant and e.row_id=c.id order by revision desc limit 1
  ) e on true
 ),
 evidence as materialized (
  select distinct on(a.sha256) a.id,a.sha256,a.filename,a.received_at,e.payment_date,e.net_amount,e.lines,e.error
  from public.hub_gmail_attachments a join private.hub_stena_pdf_evidence e on e.tenant_id=a.tenant_id and e.sha256=a.sha256
  where a.tenant_id=p_tenant and a.status='stored' and a.filename ~ '^[0-9]{5,16}\.pdf$' and a.subject ilike '%Stena Recycling%'
  and e.processed_at is not null and e.error is null
  order by a.sha256,a.received_at desc,a.id
 ), pdf_lines as materialized (
  select e.id invoice_id,e.sha256,e.filename,x.booking,x.date,x.registration,sum(x.amount) as amount
  from evidence e cross join lateral jsonb_to_recordset(e.lines) x(booking text,date date,registration text,amount numeric)
  where x.date>=p_month and x.date<next_month
  group by 1,2,3,4,5,6
 ), pdf_candidates as materialized (
  select p.*,count(*) over(partition by p.booking,p.date,p.registration) as invoice_matches,
   exists(select 1 from public.hub_gmail_attachments a where a.tenant_id=p_tenant and a.status='stored' and a.subject ilike '%Stena Recycling%' and a.filename=p.filename and a.sha256<>p.sha256) as duplicate_version
  from pdf_lines p
 ), canonical as materialized (
  select c.*,count(*) over(partition by c.booking,c.date,c.registration) as canonical_matches
  from reviewed c where c.id not like 'workify:%'
 ), links as materialized (
  select c.id,p.invoice_id,p.amount p_amount
  from canonical c join pdf_candidates p on p.booking=c.booking and p.date=c.date and p.registration=c.registration
  where c.canonical_matches=1 and p.invoice_matches=1 and not p.duplicate_version
 ), classified as materialized (
  select c.*,l.invoice_id,l.p_amount,
   case when l.invoice_id is not null then 'invoice'
    when exists(select 1 from pdf_candidates p where p.booking=c.booking and p.date=c.date and p.registration=c.registration) then 'uncertain'
    when c.settled is not null then 'portal'
    when c.workify is not null then 'remaining'
    else 'other' end bucket
  from reviewed c left join links l using(id)
 ), invoice_lines as materialized (
  select p.invoice_id,p.booking,p.date,p.registration,p.amount pdf_amount,
   p.invoice_matches>1 or p.duplicate_version as conflict,
   c.id,c.workify,c.workify_orders,c.history,c.settled,c.workify-p.amount as difference,
   case when p.invoice_matches>1 or p.duplicate_version then 'conflict'
     when c.id is null or c.workify is null then 'missing'
     when abs(c.workify-p.amount)>=200 then 'difference'
     when coalesce(c.settled,c.history) is distinct from p.amount then 'portal_difference'
     else 'matched' end as status
  from pdf_candidates p left join classified c on c.invoice_id=p.invoice_id and c.booking=p.booking and c.date=p.date and c.registration=p.registration
 ), invoice_groups as (
  select e.id,e.filename,e.received_at,e.payment_date,e.net_amount,
   count(*) line_count,count(*) filter(where l.status<>'matched') issue_count,
   sum(l.pdf_amount) pdf_amount,sum(l.workify) workify,
   sum(greatest(l.difference,0)) filter(where l.difference>=200) shortfall,
   jsonb_agg(to_jsonb(l)-'invoice_id' order by l.date,l.booking,l.registration) lines
  from evidence e join invoice_lines l on l.invoice_id=e.id
  group by e.id,e.filename,e.received_at,e.payment_date,e.net_amount
 ), remaining_groups as (
  select bucket,count(*) row_count,sum(workify) workify,sum(settled) settled,
   jsonb_agg(to_jsonb(c)-'bucket'-'invoice_id'-'p_amount' order by date,booking,id) rows
  from classified c where bucket in ('remaining','portal','uncertain') and (workify is not null or bucket='uncertain')
  group by bucket
 )
 select jsonb_build_object(
  'report_available',active_report is not null,
  'period',p_month,
  'workify_total',(select sum(workify) from reviewed),
  'invoices',coalesce((select jsonb_agg(to_jsonb(i) order by i.received_at desc,i.id) from invoice_groups i),'[]'::jsonb),
  'groups',coalesce((select jsonb_object_agg(g.bucket,to_jsonb(g)-'bucket') from remaining_groups g),'{}'::jsonb),
  'linked_workify',(select sum(workify) from classified where bucket='invoice'),
  'unallocated_workify',(select sum(workify) from classified where bucket<>'invoice'),
  'pdf_period_total',(select sum(amount) from pdf_lines),
  'conflict_lines',(select count(*) from invoice_lines where status='conflict')
 ) into result;
 return result;
end;
$function$;
revoke all on function public.hub_stena_period_buckets(uuid,date) from public,anon;
grant execute on function public.hub_stena_period_buckets(uuid,date) to authenticated;