create table private.hub_workshop_stock_items (
 tenant_id uuid not null,
 sku text not null,
 label text not null,
 unit text not null,
 quantity numeric(16,3) not null default 0 check (quantity>=0),
 stock_value numeric(18,2) not null default 0 check (stock_value>=0),
 primary key (tenant_id,sku),
 check (quantity<>0 or stock_value=0)
);

create table private.hub_workshop_stock_movements (
 tenant_id uuid not null,
 request_id uuid not null,
 sku text not null,
 kind text not null check (kind in ('receipt','issue','count')),
 quantity_delta numeric(16,3) not null,
 value_delta numeric(18,2) not null,
 quantity_after numeric(16,3) not null,
 value_after numeric(18,2) not null,
 recipient_center text,
 recipient_id uuid references public.hub_objects(id),
 reference text not null,
 created_by uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key (tenant_id,request_id),
 foreign key (tenant_id,sku) references private.hub_workshop_stock_items(tenant_id,sku)
);

create index hub_workshop_stock_movements_recent on private.hub_workshop_stock_movements(tenant_id,created_at desc,request_id);

alter table private.hub_workshop_stock_items enable row level security;
alter table private.hub_workshop_stock_movements enable row level security;
revoke all on private.hub_workshop_stock_items, private.hub_workshop_stock_movements from public, anon, authenticated;

create function public.hub_workshop_stock_report_v1(p_tenant_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.read') then
  raise exception 'KPI access required' using errcode='42501';
 end if;
 return jsonb_build_object(
  'can_edit',exists(select 1 from public.hub_tenant_members
    where tenant_id=p_tenant_id and user_id=auth.uid() and status='active' and role='owner'),
  'items',coalesce((
    select jsonb_agg(jsonb_build_object('sku',sku,'label',label,'unit',unit,
      'quantity',quantity,'value',stock_value) order by label,sku)
    from private.hub_workshop_stock_items where tenant_id=p_tenant_id
  ),'[]'::jsonb),
  'total_value',(select sum(stock_value) from private.hub_workshop_stock_items where tenant_id=p_tenant_id),
  'monthly',(
    select jsonb_build_object(
      'receipt',sum(value_delta)filter(where kind='receipt'),
      'issue',-sum(value_delta)filter(where kind='issue'),
      'count',sum(value_delta)filter(where kind='count')
    ) from private.hub_workshop_stock_movements
    where tenant_id=p_tenant_id and created_at>=
      (date_trunc('month',current_timestamp at time zone 'Europe/Stockholm') at time zone 'Europe/Stockholm')
  ),
  'movements',coalesce((
    select jsonb_agg(jsonb_build_object('id',m.request_id,'sku',m.sku,'kind',m.kind,
      'quantity',m.quantity_delta,'value',m.value_delta,'reference',m.reference,'created_at',m.created_at,
      'center',m.recipient_center,'recipient',r.data->>'name','recipient_ref',(
        select min(i.identity_value) from public.hub_identity_keys i
        where i.tenant_id=p_tenant_id and i.object_id=m.recipient_id
          and i.identity_type in ('registration_number','next_project_number')
      )) order by m.created_at desc,m.request_id)
    from (select * from private.hub_workshop_stock_movements
      where tenant_id=p_tenant_id order by created_at desc,request_id limit 100) m
    left join public.hub_objects r on r.id=m.recipient_id and r.tenant_id=p_tenant_id
  ),'[]'::jsonb)
 );
end $$;

create function public.hub_workshop_stock_post_v1(
 p_tenant_id uuid,p_request_id uuid,p_kind text,p_sku text,p_label text,p_unit text,
 p_quantity numeric,p_unit_cost numeric,p_recipient_center text,p_recipient_ref text,p_reference text
)
returns void language plpgsql security definer set search_path='' as $$
declare
 item private.hub_workshop_stock_items%rowtype;
 recipient uuid;
 matches integer;
 sku_key text:=upper(trim(p_sku));
 qty_delta numeric;
 new_quantity numeric;
 value_delta numeric;
 new_value numeric;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.read') or not exists(
  select 1 from public.hub_tenant_members where tenant_id=p_tenant_id and user_id=auth.uid()
    and role='owner' and status='active'
 ) then
  raise exception 'Workshop stock write access required' using errcode='42501';
 end if;

 if p_request_id is null or p_kind is null or p_kind not in ('receipt','issue','count')
  or coalesce(sku_key,'') !~ '^[A-Z0-9][A-Z0-9_.-]{0,39}$'
  or p_quantity is null or not (p_quantity between 0 and 1000000)
  or scale(p_quantity)>3 or (p_kind<>'count' and p_quantity=0)
  or (p_unit_cost is not null and (not (p_unit_cost between 0 and 1000000) or scale(p_unit_cost)>4))
  or length(trim(coalesce(p_reference,''))) not between 1 and 150 then
  raise exception 'Invalid stock inputs' using errcode='22023';
 end if;

 if p_kind='issue' then
  if p_recipient_center is null or p_recipient_center not in ('10','20','30','40','50','60','70','90') then
   raise exception 'Select receiving cost center' using errcode='22023';
  end if;
  if nullif(trim(p_recipient_ref),'') is not null then
   select count(distinct o.id),min(o.id::text)::uuid into matches,recipient
   from public.hub_identity_keys k join public.hub_objects o on o.id=k.object_id and o.tenant_id=k.tenant_id
   where k.tenant_id=p_tenant_id and (
    (k.identity_type='next_project_number' and o.object_type='Project' and upper(k.identity_value)=upper(trim(p_recipient_ref))) or
    (k.identity_type='registration_number' and o.object_type='Vehicle' and upper(k.identity_value)=upper(trim(p_recipient_ref)))
   );
   if matches<>1 then raise exception 'Unknown or ambiguous recipient' using errcode='P0002'; end if;
  elsif p_recipient_center<>'40' then
   raise exception 'Recipient reference required' using errcode='P0002';
  end if;
 end if;

 if p_kind<>'issue' and length(trim(coalesce(p_label,''))) between 1 and 100 and p_unit in ('st','liter','kg','m') then
  insert into private.hub_workshop_stock_items(tenant_id,sku,label,unit)
  values(p_tenant_id,sku_key,trim(p_label),p_unit) on conflict do nothing;
 end if;
 select * into item from private.hub_workshop_stock_items where tenant_id=p_tenant_id and sku=sku_key for update;
 if not found then raise exception 'Stock item missing' using errcode='P0003'; end if;
 if exists(select 1 from private.hub_workshop_stock_movements where tenant_id=p_tenant_id and request_id=p_request_id) then return; end if;
 if p_unit is not null and item.unit<>p_unit then raise exception 'Stock unit mismatch' using errcode='22023'; end if;

 qty_delta:=case p_kind when 'receipt' then p_quantity when 'issue' then -p_quantity else p_quantity-item.quantity end;
 new_quantity:=item.quantity+qty_delta;
 if new_quantity<0 then raise exception 'Insufficient stock' using errcode='P0004'; end if;
 if qty_delta>0 then
  if p_unit_cost is null then raise exception 'Unit cost required' using errcode='P0005'; end if;
  value_delta:=round(qty_delta*p_unit_cost,2);
 elsif new_quantity=0 then
  value_delta:=-item.stock_value;
 elsif qty_delta=0 then
  value_delta:=0;
 else
  value_delta:=round(qty_delta*item.stock_value/item.quantity,2);
 end if;
 new_value:=item.stock_value+value_delta;

 insert into private.hub_workshop_stock_movements(tenant_id,request_id,sku,kind,quantity_delta,value_delta,
   quantity_after,value_after,recipient_center,recipient_id,reference,created_by)
 values(p_tenant_id,p_request_id,sku_key,p_kind,qty_delta,value_delta,new_quantity,new_value,
   case when p_kind='issue' then p_recipient_center end,recipient,trim(p_reference),auth.uid());
 update private.hub_workshop_stock_items set quantity=new_quantity,stock_value=new_value
 where tenant_id=p_tenant_id and sku=sku_key;
end $$;

revoke all on function public.hub_workshop_stock_report_v1(uuid) from public, anon, authenticated;
revoke all on function public.hub_workshop_stock_post_v1(uuid,uuid,text,text,text,text,numeric,numeric,text,text,text) from public, anon, authenticated;
grant execute on function public.hub_workshop_stock_report_v1(uuid) to authenticated;
grant execute on function public.hub_workshop_stock_post_v1(uuid,uuid,text,text,text,text,numeric,numeric,text,text,text) to authenticated;
