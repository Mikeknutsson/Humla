alter table public.kpi_import_batches drop constraint kpi_import_batches_data_kind_check;
alter table public.kpi_import_batches add constraint kpi_import_batches_data_kind_check
 check (data_kind in ('revenue','cost','fuel','vehicle_activity','driver_time','next_historical_time','next_projects','next_articles','next_invoices'));

create table private.hub_next_invoice_observations (
 tenant_id uuid not null,
 project_id uuid not null,
 batch_id uuid not null references public.kpi_import_batches(id) on delete cascade,
 row_number integer not null check (row_number between 1 and 10001),
 reference text not null check (reference ~ '^[0-9]{1,35}$'),
 external_number text check (external_number ~ '^[0-9]{1,35}$'),
 invoice_date date,
 state text not null check (state in ('draft','invoiced','cancelled')),
 amount numeric(14,2) not null,
 task_scope text not null check (task_scope in ('contract','variation','unknown')),
 check (state <> 'invoiced' or (invoice_date is not null and external_number is not null)),
 foreign key (project_id) references public.hub_objects(id) on delete restrict,
 primary key (batch_id,row_number),
 unique (batch_id,project_id,reference),
 unique (batch_id,project_id,external_number)
);
alter table private.hub_next_invoice_observations enable row level security;
revoke all on private.hub_next_invoice_observations from public,anon,authenticated;
create index hub_next_invoices_project_idx on private.hub_next_invoice_observations(tenant_id,project_id,reference);

create function private.hub_next_invoice_upload(t uuid,p_id uuid,p_file text,p_hash text,p_path text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare existing uuid; row_count integer; inserted integer;
begin
 if auth.uid() is null or public.hub_has_permission(t,'kpi.manage') is not true then
  raise exception 'Importbehörighet saknas.' using errcode='42501';
 end if;
 if p_id is null or p_file is null or length(p_file) not between 1 and 200
  or p_hash is null or p_hash !~ '^[0-9a-f]{64}$'
  or p_path is null or split_part(p_path,'/',1)<>t::text or split_part(p_path,'/',2)<>p_id::text
  or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 10000
 then raise exception 'Ogiltigt fakturaunderlag.' using errcode='22023';end if;
 if not exists(select 1 from storage.objects where bucket_id='kpi-imports' and name=p_path) then
  raise exception 'Originalfilen saknas.' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('next-invoice-upload:'||t::text,0));
 select id into existing from public.kpi_import_batches
 where tenant_id=t and data_kind='next_invoices' and file_hash=p_hash and status='completed' limit 1;
 if existing is not null then return jsonb_build_object('duplicate',true,'batch_id',existing);end if;
 row_count:=jsonb_array_length(p_rows);
 insert into public.kpi_import_batches(id,tenant_id,source_type,data_kind,file_name,file_hash,storage_path,status,
  row_count,valid_row_count,invalid_row_count,period_start,period_end,created_by,completed_at,provenance)
 select p_id,t,case when lower(p_file) like '%.pdf' then 'manual_pdf' else 'manual_excel' end,
  'next_invoices',p_file,p_hash,p_path,'completed',row_count,row_count,0,min(r.invoice_date),max(r.invoice_date),
  auth.uid(),now(),jsonb_build_object('channel','manual_upload','original_preserved',true,'export','next_invoice_register')
 from jsonb_to_recordset(p_rows) r(invoice_date date);
 insert into private.hub_next_invoice_observations(tenant_id,project_id,batch_id,row_number,reference,external_number,invoice_date,state,amount,task_scope)
 select t,identity.object_id,p_id,r.row_number,r.reference,r.external_number,r.invoice_date,r.state,r.amount,
  private.hub_project_activity_scope_v1(r.ao)
 from jsonb_to_recordset(p_rows) r(row_number integer,project_number text,reference text,external_number text,invoice_date date,state text,amount numeric,ao text)
 cross join lateral (
  select min(public.hub_resolve_canonical_object_v1(t,k.object_id)::text)::uuid object_id
  from public.hub_identity_keys k where k.tenant_id=t and k.identity_type='next_project_number'
   and k.object_type='Project' and k.confidence=1 and k.identity_value=r.project_number
  having count(distinct public.hub_resolve_canonical_object_v1(t,k.object_id))=1
 ) identity;
 get diagnostics inserted=row_count;
 if inserted<>jsonb_array_length(p_rows) then
  raise exception 'Minst ett projektnummer saknar en entydig koppling i Humla. Kontrollera projektregistret.' using errcode='22023';
 end if;
 if exists(
  select 1 from private.hub_next_invoice_observations n
  join private.hub_next_invoice_observations p on (p.tenant_id,p.project_id)=(n.tenant_id,n.project_id)
   and p.batch_id<>p_id and (p.reference=n.reference or p.external_number=n.external_number)
  where n.batch_id=p_id and n.state='invoiced' and p.state='invoiced'
   and (n.reference,n.external_number,n.invoice_date,n.amount) is distinct from (p.reference,p.external_number,p.invoice_date,p.amount)
 ) then raise exception 'Fakturan finns redan med andra uppgifter. Kontrollera fakturan eller kreditposten i NeXT.' using errcode='22023';end if;
 return jsonb_build_object('duplicate',false,'batch_id',p_id,'rows',inserted);
end
$$;
revoke all on function private.hub_next_invoice_upload(uuid,uuid,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function private.hub_next_invoice_upload(uuid,uuid,text,text,text,jsonb) to authenticated;

create function public.hub_next_invoice_upload(t uuid,p_id uuid,p_file text,p_hash text,p_path text,p_rows jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select private.hub_next_invoice_upload(t,p_id,p_file,p_hash,p_path,p_rows)
$$;
revoke all on function public.hub_next_invoice_upload(uuid,uuid,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.hub_next_invoice_upload(uuid,uuid,text,text,text,jsonb) to authenticated;

-- One row per active NeXT invoice reference. A repeated draft cannot displace a final invoice.
create function private.hub_next_project_invoices_v1(p_tenant uuid,p_project uuid)
returns table (external_number text,invoice_date date,state text,amount numeric,task_scope text)
language sql stable set search_path='' as $$
 select distinct on (r.reference) r.external_number,r.invoice_date,r.state,r.amount,r.task_scope
 from private.hub_next_invoice_observations r
 join public.kpi_import_batches b on b.tenant_id=r.tenant_id and b.id=r.batch_id and b.status='completed'
 where r.tenant_id=p_tenant and r.project_id=p_project
 order by r.reference,(r.state<>'draft') desc,b.completed_at desc,b.id desc,r.row_number desc
$$;
revoke all on function private.hub_next_project_invoices_v1(uuid,uuid) from public,anon,authenticated;

do $migration$
declare
 definition text := pg_get_functiondef('private.hub_kpi_project_report_v5(uuid,date,date,text,text,uuid,integer,text,text[],integer[])'::regprocedure);
 cte_anchor text := ' ), project_trends as (';
 payload_anchor text := '  ''balance_trends'',';
begin
 if strpos(definition, cte_anchor)=0 or strpos(definition, payload_anchor)=0 then
  raise exception 'Unexpected project trend definition';
 end if;
 definition := replace(definition, cte_anchor, $body$
 ), imported_invoices as materialized (
  select i.* from private.hub_next_project_invoices_v1(p_tenant_id,p_project) i
  where p_project is not null
 ), booked_invoices as materialized (
  select e.amount,private.hub_project_activity_scope_v1(raw.source_data->>'AO/ÄTA') task_scope,
   ltrim(btrim(raw.source_data->>'Faktura nr'),'0') external_number
  from next_evidence e
  join public.kpi_import_rows raw on raw.tenant_id=p_tenant_id and raw.id=e.id::uuid
  where p_project is not null and e.kind='revenue' and btrim(raw.source_data->>'Faktura nr') ~ '^[0-9]+$'
 ), imported_with_scope as (
  select i.amount,coalesce(case when i.task_scope<>'unknown' then i.task_scope end,matched.task_scope,'unknown') task_scope
  from imported_invoices i
  left join lateral (
   select min(b.task_scope) task_scope from booked_invoices b where b.external_number=i.external_number
   having count(distinct b.task_scope)=1
  ) matched on true
  where i.state='invoiced' and i.invoice_date between p_from and p_to
   and (v_months is null or extract(month from i.invoice_date)::integer=any(v_months))
 ), billing_values as (
  select amount,task_scope,'invoice' origin from imported_with_scope
  union all
  select b.amount,b.task_scope,'booked' from booked_invoices b where not exists(
   select 1 from imported_invoices i where i.external_number=b.external_number and i.state='invoiced'
  )
 ), billed as (
  select case when grouping(task_scope)=1 then 'all' else task_scope end task_scope,
   sum(amount) invoiced,count(*) filter(where origin='invoice') invoice_rows,count(*) filter(where origin='booked') booked_rows
  from billing_values group by grouping sets ((),(task_scope))
 ), invoice_drafts as (
  select case when grouping(task_scope)=1 then 'all' else task_scope end task_scope,
   sum(amount) draft,count(*) draft_rows from imported_invoices where state='draft'
  group by grouping sets ((),(task_scope))
 ), project_billing as (
  select selected_scope.task_scope,jsonb_build_object(
   'invoiced',round(b.invoiced,2),'balance',round(b.invoiced-c.cost,2),'draft',round(d.draft,2),
   'invoice_rows',coalesce(b.invoice_rows,0),'booked_rows',coalesce(b.booked_rows,0),'draft_rows',coalesce(d.draft_rows,0)
  ) metrics
  from (values('all'),('contract'),('variation'),('unknown')) selected_scope(task_scope)
  left join billed b using(task_scope)
  left join invoice_drafts d using(task_scope)
  left join lateral (
   select cost from project_cumulative c where c.task_scope=selected_scope.task_scope order by date desc limit 1
  ) c on true
  where p_project is not null
 ), project_trends as ($body$);
 definition := replace(definition, payload_anchor, $payload$
  'billing',case when p_project is not null then (select jsonb_object_agg(task_scope,metrics) from project_billing) end,
  'balance_trends',$payload$);
 execute definition;
end
$migration$;

notify pgrst,'reload schema';
