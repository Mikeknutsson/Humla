create table private.hub_workshop_stock_imports (
 tenant_id uuid not null,
 id uuid not null default gen_random_uuid(),
 supplier text not null,
 document_ref text not null,
 file_name text not null,
 created_by uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 row_count integer not null check (row_count between 1 and 200),
 primary key (tenant_id,id)
);

create unique index hub_workshop_stock_imports_document
 on private.hub_workshop_stock_imports(tenant_id,lower(supplier),lower(document_ref));

alter table private.hub_workshop_stock_imports enable row level security;
revoke all on private.hub_workshop_stock_imports from public, anon, authenticated;

alter table private.hub_workshop_stock_movements
 add column import_id uuid,
 add column import_line integer,
 add foreign key (tenant_id,import_id) references private.hub_workshop_stock_imports(tenant_id,id);

create function public.hub_workshop_stock_import_v1(
 p_tenant_id uuid,p_supplier text,p_document_ref text,p_file_name text,p_rows jsonb
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 supplier_name text:=regexp_replace(trim(p_supplier),'[[:space:]]+',' ','g');
 document_number text:=trim(p_document_ref);
 import_key uuid;
 movement uuid;
 row_data record;
begin
 if auth.uid() is null or not coalesce(public.hub_has_permission(p_tenant_id,'kpi.read'),false) or not exists(
  select 1 from public.hub_tenant_members where tenant_id=p_tenant_id and user_id=auth.uid()
    and role='owner' and status='active'
 ) then
  raise exception 'Workshop stock write access required' using errcode='42501';
 end if;
 if not coalesce(length(supplier_name) between 1 and 65,false)
  or not coalesce(length(document_number) between 1 and 75,false)
  or not coalesce(length(trim(p_file_name)) between 1 and 180,false)
  or jsonb_typeof(p_rows) is distinct from 'array' then
  raise exception 'Invalid stock import' using errcode='22023';
 end if;
 if jsonb_array_length(p_rows) not between 1 and 200 then
  raise exception 'Invalid stock import row count' using errcode='22023';
 end if;

 insert into private.hub_workshop_stock_imports(tenant_id,supplier,document_ref,file_name,created_by,row_count)
 values(p_tenant_id,supplier_name,document_number,trim(p_file_name),auth.uid(),jsonb_array_length(p_rows))
 on conflict do nothing returning id into import_key;
 if import_key is null then
  return jsonb_build_object('duplicate',true);
 end if;

 -- Stable order ensures concurrent receipts lock stock items in the same order.
 for row_data in
  select row_json->>'sku' sku,row_json->>'label' label,row_json->>'unit' unit,
   (row_json->>'quantity')::numeric quantity,(row_json->>'unitCost')::numeric unit_cost,
   (row_json->>'line')::integer source_line
  from jsonb_array_elements(p_rows) with ordinality as rows(row_json,position)
  order by upper(trim(row_json->>'sku')),position
 loop
  if row_data.source_line is null or row_data.source_line<1 or row_data.unit is null or row_data.unit_cost is null then
   raise exception 'Missing stock import fields' using errcode='22023';
  end if;
  movement:=gen_random_uuid();
  perform public.hub_workshop_stock_post_v1(p_tenant_id,movement,'receipt',row_data.sku,
   row_data.label,row_data.unit,row_data.quantity,row_data.unit_cost,null,null,supplier_name||' · '||document_number);
  update private.hub_workshop_stock_movements set import_id=import_key,import_line=row_data.source_line
   where tenant_id=p_tenant_id and request_id=movement;
 end loop;
 return jsonb_build_object('duplicate',false,'rows',jsonb_array_length(p_rows));
end $$;

revoke all on function public.hub_workshop_stock_import_v1(uuid,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.hub_workshop_stock_import_v1(uuid,text,text,text,jsonb) to authenticated;
