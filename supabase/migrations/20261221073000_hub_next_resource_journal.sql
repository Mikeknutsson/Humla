-- NeXT resource exports are immutable batch snapshots, not additive accounting events.
create table private.hub_next_resource_journal(
 tenant_id uuid not null references public.hub_tenants(id),
 batch_id uuid not null references public.kpi_import_batches(id),
 sheet text not null, source_row integer not null check(source_row>1),
 center text not null, project text not null, work_order text not null, code text not null,
 article text not null, account text not null, unit text not null, performed_on date,
 quantity numeric, value numeric, actual_cost numeric, price numeric, cost numeric,
 billable boolean, invoiced boolean, raw jsonb not null check(jsonb_typeof(raw)='array'),
 cost_center text generated always as (case lower(btrim(center))
 when 'entreprenad' then '10' when 'sortergården' then '20' when 'sortergård' then '20'
 when 'transport' then '30' when 'verkstad' then '40' when 'verkstaden' then '40'
 when 'fastigheter' then '50' when 'skåne' then '60' when 'maskin' then '70'
 when 'maskinuthyrning' then '70' when 'övrigt' then '90'
 when '10' then '10' when '20' then '20' when '30' then '30' when '40' then '40' when '50' then '50' when '60' then '60' when '70' then '70' when '90' then '90' else null end) stored,
 primary key(batch_id,sheet,source_row)
);
create index on private.hub_next_resource_journal(tenant_id,batch_id,cost_center,performed_on);
alter table private.hub_next_resource_journal enable row level security;
revoke all on private.hub_next_resource_journal from public,anon,authenticated;

create function private.hub_next_resource_save_v1(p_tenant uuid,p_batch uuid,p_hash text,p_rows jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare expected integer; n integer;
begin
 if auth.uid() is null or public.hub_has_permission(p_tenant,'kpi.manage') is not true then raise exception 'Access denied' using errcode='42501';end if;
 select row_count into expected from public.kpi_import_batches where id=p_batch and tenant_id=p_tenant and data_kind='next_articles' and status='completed' and file_hash=p_hash;
 if expected is null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'Invalid resource batch';end if;
 perform pg_advisory_xact_lock(hashtextextended('resource-journal:'||p_batch::text,0));
 insert into private.hub_next_resource_journal(tenant_id,batch_id,sheet,source_row,center,project,work_order,code,article,account,unit,performed_on,quantity,value,actual_cost,price,cost,billable,invoiced,raw)
 select p_tenant,p_batch,r.sheet,r.source_row,r.center,r.project,r.work_order,r.code,r.article,r.account,r.unit,r.performed_on,r.quantity,r.value,r.actual_cost,r.price,r.cost,r.billable,r.invoiced,r.raw
 from jsonb_to_recordset(p_rows) r(sheet text,source_row int,center text,project text,work_order text,code text,article text,account text,unit text,performed_on date,quantity numeric,value numeric,actual_cost numeric,price numeric,cost numeric,billable boolean,invoiced boolean,raw jsonb)
 on conflict(batch_id,sheet,source_row) do nothing;
 select count(*) into n from private.hub_next_resource_journal where tenant_id=p_tenant and batch_id=p_batch;
 if n>expected then raise exception 'Resource row count exceeds original export';end if;
 return n;
end $$;
revoke all on function private.hub_next_resource_save_v1(uuid,uuid,text,jsonb) from public,anon;
grant execute on function private.hub_next_resource_save_v1(uuid,uuid,text,jsonb) to authenticated;
create function public.hub_next_resource_save_v1(p_tenant uuid,p_batch uuid,p_hash text,p_rows jsonb)
returns integer language sql set search_path='' as $$select private.hub_next_resource_save_v1(p_tenant,p_batch,p_hash,p_rows)$$;
revoke all on function public.hub_next_resource_save_v1(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.hub_next_resource_save_v1(uuid,uuid,text,jsonb) to authenticated;

create function private.hub_next_resource_read_v1(p_tenant uuid,p_batch uuid,p_center text,p_page int)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare expected integer;
begin
 if auth.uid() is null or public.hub_has_permission(p_tenant,'kpi.manage') is not true then raise exception 'Access denied' using errcode='42501';end if;
 select row_count into expected from public.kpi_import_batches where id=p_batch and tenant_id=p_tenant and data_kind='next_articles' and status='completed';
 if expected is null or p_page not between 0 and 1000 then raise exception 'Invalid resource selection';end if;
 return (with base as materialized(select * from private.hub_next_resource_journal where tenant_id=p_tenant and batch_id=p_batch),
 grouped as(select coalesce(cost_center,'Ej mappat') cost_center,center,count(*) rows,sum(value) revenue,sum(actual_cost) cost,sum(quantity) filter(where unit in ('tim','h','timmar')) hours,count(*) filter(where value is null or actual_cost is null) missing_values from base group by 1,2),
 filtered as(select sheet,source_row,cost_center,center,project,work_order,code,article,account,unit,performed_on,quantity,value,actual_cost,price,cost,billable,invoiced from base where p_center='' or coalesce(cost_center,'Ej mappat')=p_center),
 pg as(select * from filtered order by sheet,source_row limit 100 offset 100*p_page)
 select jsonb_build_object('expected',expected,'saved',(select count(*) from base),'filtered',(select count(*) from filtered),'summary',coalesce((select jsonb_agg(to_jsonb(g) order by g.cost_center,g.center) from grouped g),'[]'::jsonb),'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.sheet,r.source_row) from pg r),'[]'::jsonb)));
end $$;
revoke all on function private.hub_next_resource_read_v1(uuid,uuid,text,int) from public,anon;
grant execute on function private.hub_next_resource_read_v1(uuid,uuid,text,int) to authenticated;
create function public.hub_next_resource_read_v1(p_tenant uuid,p_batch uuid,p_center text,p_page int)
returns jsonb language sql stable set search_path='' as $$select private.hub_next_resource_read_v1(p_tenant,p_batch,p_center,p_page)$$;
revoke all on function public.hub_next_resource_read_v1(uuid,uuid,text,int) from public,anon;
grant execute on function public.hub_next_resource_read_v1(uuid,uuid,text,int) to authenticated;
