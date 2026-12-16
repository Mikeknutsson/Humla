create table private.hub_next_workshop_resource_rows (
 tenant_id uuid not null references public.hub_tenants(id),
 file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
 file_name text not null,
 batch_id uuid references public.kpi_import_batches(id),
 imported_at timestamptz not null default now(),
 sheet text not null,
 source_row integer not null check (source_row>1),
 project text not null,
 work_order text not null,
 performed_on date not null,
 center text not null,
 customer text not null,
 billable boolean,
 value numeric,
 code text not null,
 article text not null,
 quantity numeric,
 unit text not null,
 primary key (tenant_id,file_sha256,sheet,source_row)
);
create index hub_next_workshop_resource_period
 on private.hub_next_workshop_resource_rows (tenant_id,performed_on,project,work_order,file_sha256);
alter table private.hub_next_workshop_resource_rows enable row level security;
revoke all on private.hub_next_workshop_resource_rows from public,anon,authenticated;

create table private.hub_workshop_resource_transfer_start (
 tenant_id uuid primary key references public.hub_tenants(id),
 starts_on date not null
);
alter table private.hub_workshop_resource_transfer_start enable row level security;
revoke all on private.hub_workshop_resource_transfer_start from public,anon,authenticated;


create function public.hub_next_article_upload_with_workshop_rows(
 t uuid,p_id uuid,p_file text,p_hash text,p_path text,p_rows jsonb,p_source_rows integer,
 p_from date,p_to date,p_workshop_rows jsonb
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; inserted_count integer;
begin
 if auth.uid() is null or public.hub_has_permission(t,'kpi.manage') is not true then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if jsonb_typeof(p_workshop_rows) is distinct from 'array' or jsonb_array_length(p_workshop_rows)>30000
   or exists (
    select 1 from jsonb_to_recordset(p_workshop_rows) as e(
     sheet text,source_row integer,project text,work_order text,performed_on date,center text,
     customer text,billable boolean,value numeric,code text,article text,quantity numeric,unit text)
    where e.sheet is null or length(e.sheet) not between 1 and 31 or e.source_row is null or e.source_row not between 2 and 30002
      or e.project is null or length(e.project) not between 1 and 70
      or e.work_order is null or length(e.work_order) not between 1 and 40
      or e.performed_on is null or p_from is null or p_to is null or e.performed_on not between p_from and p_to
      or e.center is null or length(e.center)>150 or e.customer is null or length(e.customer)>250
      or e.code is null or length(e.code)>100 or e.article is null or length(e.article)>250
      or e.unit is null or length(e.unit)>50
      or (e.value is not null and (e.value::text in ('NaN','Infinity','-Infinity') or abs(e.value)>=1e12))
      or (e.quantity is not null and (e.quantity::text in ('NaN','Infinity','-Infinity') or abs(e.quantity)>=1e12))
   ) then raise exception 'Invalid NEXT workshop rows' using errcode='22023';end if;

 result:=public.hub_next_article_upload(t,p_id,p_file,p_hash,p_path,p_rows,p_source_rows,p_from,p_to);
 insert into private.hub_next_workshop_resource_rows
  (tenant_id,file_sha256,file_name,batch_id,sheet,source_row,project,work_order,performed_on,center,customer,billable,value,code,article,quantity,unit)
 select t,p_hash,p_file,(result->>'batch_id')::uuid,e.sheet,e.source_row,
  btrim(e.project),btrim(e.work_order),e.performed_on,btrim(e.center),btrim(e.customer),e.billable,e.value,
  btrim(e.code),btrim(e.article),e.quantity,btrim(e.unit)
 from jsonb_to_recordset(p_workshop_rows) as e(
  sheet text,source_row integer,project text,work_order text,performed_on date,center text,
  customer text,billable boolean,value numeric,code text,article text,quantity numeric,unit text)
 on conflict do nothing;
 get diagnostics inserted_count = row_count;
 return result || jsonb_build_object('workshop_resource_rows',inserted_count);
end
$$;
revoke all on function public.hub_next_article_upload_with_workshop_rows(uuid,uuid,text,text,text,jsonb,integer,date,date,jsonb) from public,anon,authenticated;
grant execute on function public.hub_next_article_upload_with_workshop_rows(uuid,uuid,text,text,text,jsonb,integer,date,date,jsonb) to authenticated;

create function private.hub_workshop_resource_transfer_rows(
 p_tenant uuid,p_from date,p_to date,p_months integer[]
)
returns jsonb language sql stable set search_path='' as $$
 with source_rows as materialized (
  select r.*,
   dense_rank() over(partition by r.project,r.work_order,r.performed_on order by r.imported_at desc,r.file_sha256 desc) as snapshot
  from private.hub_next_workshop_resource_rows r
  where r.tenant_id=p_tenant and r.performed_on between p_from and p_to
   and (p_months is null or extract(month from r.performed_on)::integer=any(p_months))
 ), internal_rows as (
  select r.*,private.hub_next_workshop_center_code(r.center) as receiver
  from source_rows r where r.snapshot=1 and r.billable is true and r.value is distinct from 0
   and lower(regexp_replace(btrim(r.customer),'[[:space:]]+',' ','g')) in (
     'eget bolag','elleholms maskin ab','elleholms transport kst30','elleholms recycling kst20'
   )
 )
 select coalesce(jsonb_agg(jsonb_build_object(
   'source_key','next-workshop-resource:'||file_sha256||':'||sheet||':'||source_row,
   'row_id',file_sha256||':'||sheet||':'||source_row,'occurred_on',performed_on,'order',work_order,
   'project',project,'source_center','40','receiver_center',receiver,'category','workshop',
   'amount',value,'article',code,'description',article,'quantity',quantity,'unit',unit,
   'ready',false,'invoiced',false,'status','review',
   'review_reason',case when receiver is null then 'Kostnadsställe i NEXT behöver kontrolleras: '||center
     when value is null then 'Utf intäkt saknas i NEXT'
     else 'NEXT Resursuppföljning · Utf intäkt · '||file_name||', '||sheet||' rad '||source_row end
 )),'[]')
 from internal_rows where receiver is distinct from '40'
$$;
revoke all on function private.hub_workshop_resource_transfer_rows(uuid,date,date,integer[]) from public,anon,authenticated;

create function private.hub_workshop_transfer_by_source(
 p_tenant uuid,p_from date,p_to date,p_months integer[]
)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare starts_on date; result jsonb := '[]'::jsonb;
begin
 if auth.uid() is null or not coalesce(public.hub_has_permission(p_tenant,'kpi.read'),false) then
  raise exception 'KPI access required' using errcode='42501';
 end if;
 select s.starts_on into starts_on from private.hub_workshop_resource_transfer_start s where s.tenant_id=p_tenant;
 if starts_on is null then
  return private.hub_internal_workshop_transfer_rows_v1(p_tenant,p_from,p_to,p_months);
 end if;
 if p_from<starts_on then
  result:=private.hub_internal_workshop_transfer_rows_v1(p_tenant,p_from,least(p_to,starts_on-1),p_months);
 end if;
 if p_to>=starts_on then
  result:=result||private.hub_workshop_resource_transfer_rows(p_tenant,greatest(p_from,starts_on),p_to,p_months);
 end if;
 return result;
end
$$;
revoke all on function private.hub_workshop_transfer_by_source(uuid,date,date,integer[]) from public,anon,authenticated;
grant execute on function private.hub_workshop_transfer_by_source(uuid,date,date,integer[]) to authenticated;

create or replace function public.hub_kpi_internal_center_summary_v2(p_tenant_id uuid,p_from date,p_to date,p_months integer[] default null)
returns jsonb language plpgsql stable set search_path='' set statement_timeout='45s' set work_mem='64MB' set jit='off' as $$
declare workify_rows jsonb; workshop_rows jsonb;
begin
 if auth.uid() is null or not coalesce(public.hub_has_permission(p_tenant_id,'kpi.read'),false) then
  raise exception 'KPI access required' using errcode='42501';
 end if;
 workify_rows:=public.hub_kpi_internal_transfers_v1(p_tenant_id,p_from,p_to,p_months)->'rows';
 workshop_rows:=private.hub_workshop_transfer_by_source(p_tenant_id,p_from,p_to,p_months);
 return private.hub_internal_center_summary_engine_v2(workify_rows||workshop_rows);
end
$$;
