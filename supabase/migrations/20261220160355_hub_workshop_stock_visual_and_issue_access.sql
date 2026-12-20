alter table private.hub_workshop_stock_items
 add column warehouse text check (warehouse in ('4202','3032'));

insert into public.hub_permissions(code,name,description) values
 ('workshop.stock.issue','Verkstadslager – registrera uttag','Registrera materialuttag utan åtkomst till lagervärden eller inleveranser.')
on conflict (code) do nothing;

create function private.hub_workshop_stock_owner_v1(t uuid)
returns boolean language sql stable set search_path='' as $$
 select auth.uid() is not null and coalesce(public.hub_has_permission(t,'kpi.read'),false)
 and exists(select from public.hub_tenant_members where tenant_id=t and user_id=auth.uid() and role='owner' and status='active')
$$;

create function private.hub_workshop_can_issue_v1(t uuid)
returns boolean language sql stable set search_path='' as $$
 select private.hub_workshop_stock_owner_v1(t) or
 (auth.uid() is not null and coalesce(public.hub_has_permission(t,'workshop.stock.issue'),false))
$$;

revoke all on function private.hub_workshop_stock_owner_v1(uuid),private.hub_workshop_can_issue_v1(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.hub_workshop_stock_post_v1(p_tenant_id uuid, p_request_id uuid, p_kind text, p_sku text, p_label text, p_unit text, p_quantity numeric, p_unit_cost numeric, p_recipient_center text, p_recipient_ref text, p_reference text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 if not (
   (p_kind='issue' and private.hub_workshop_can_issue_v1(p_tenant_id))
   or private.hub_workshop_stock_owner_v1(p_tenant_id)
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
end $function$;

CREATE OR REPLACE FUNCTION public.hub_workshop_stock_report_v1(p_tenant_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant_id,'kpi.read') then
  raise exception 'KPI access required' using errcode='42501';
 end if;
 return jsonb_build_object(
  'can_edit',private.hub_workshop_stock_owner_v1(p_tenant_id),
  'can_issue',private.hub_workshop_can_issue_v1(p_tenant_id),
  'issue_members',case when private.hub_workshop_stock_owner_v1(p_tenant_id) then coalesce((
   select jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(nullif(m.display_name,''),u.email),'allowed',coalesce(o.allowed,false)) order by m.display_name,m.user_id)
   from public.hub_tenant_members m left join auth.users u on u.id=m.user_id
   left join public.hub_member_permission_overrides o
    on o.tenant_id=m.tenant_id and o.user_id=m.user_id and o.permission_code='workshop.stock.issue'
   where m.tenant_id=p_tenant_id and m.status='active' and m.role<>'owner'
  ),'[]'::jsonb) else '[]'::jsonb end,
  'items',coalesce((
    select jsonb_agg(jsonb_build_object('sku',sku,'label',label,'unit',unit,
      'quantity',quantity,'value',stock_value,'warehouse',warehouse) order by label,sku)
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
  'issues_by_center',coalesce((
   select jsonb_agg(to_jsonb(i) order by i.value desc,i.center) from (
    select recipient_center as center,-sum(value_delta) as value
    from private.hub_workshop_stock_movements where tenant_id=p_tenant_id and kind='issue' and created_at>=
     (date_trunc('month',current_timestamp at time zone 'Europe/Stockholm') at time zone 'Europe/Stockholm')
    group by recipient_center
   ) i
  ),'[]'::jsonb),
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
end $function$;


create function public.hub_workshop_stock_issue_items_v1(t uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.hub_workshop_can_issue_v1(t) then raise exception 'Stock issue access required' using errcode='42501';end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object('sku',sku,'label',label,'unit',unit,'quantity',quantity,'warehouse',warehouse) order by label,sku)
  from private.hub_workshop_stock_items where tenant_id=t and quantity>0
 ),'[]'::jsonb);
end $$;

create function public.hub_workshop_stock_warehouse_v1(t uuid,p_sku text,p_warehouse text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.hub_workshop_stock_owner_v1(t) then raise exception 'Stock owner access required' using errcode='42501';end if;
 if p_warehouse is not null and p_warehouse not in('4202','3032') then raise exception 'Invalid warehouse' using errcode='22023';end if;
 update private.hub_workshop_stock_items set warehouse=p_warehouse where tenant_id=t and sku=p_sku;
 if not found then raise exception 'Article missing' using errcode='P0002';end if;
end $$;

create function public.hub_workshop_stock_set_issue_access_v1(t uuid,p_user uuid,p_allowed boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.hub_workshop_stock_owner_v1(t) then raise exception 'Stock owner access required' using errcode='42501';end if;
 if p_allowed is null or not exists(select from public.hub_tenant_members where tenant_id=t and user_id=p_user and status='active' and role<>'owner') then
  raise exception 'Invalid member' using errcode='22023';
 end if;
 insert into public.hub_member_permission_overrides(tenant_id,user_id,permission_code,allowed)
 values(t,p_user,'workshop.stock.issue',p_allowed)
 on conflict (tenant_id,user_id,permission_code) do update set allowed=excluded.allowed,updated_at=now();
end $$;

revoke all on function public.hub_workshop_stock_issue_items_v1(uuid),public.hub_workshop_stock_warehouse_v1(uuid,text,text),public.hub_workshop_stock_set_issue_access_v1(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.hub_workshop_stock_issue_items_v1(uuid),public.hub_workshop_stock_warehouse_v1(uuid,text,text),public.hub_workshop_stock_set_issue_access_v1(uuid,uuid,boolean) to authenticated;
