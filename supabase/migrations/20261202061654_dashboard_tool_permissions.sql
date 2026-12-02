insert into public.hub_permissions (code, name, description)
values ('vehicle_weights.use', 'Använd Fordonsvikter', 'Visa fordonsvikter och beräkna lastkapacitet.')
on conflict (code) do nothing;

create or replace function private.hub_can_use_vehicle_weights(p_tenant_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.hub_tenant_members m
    join public.hub_tenants t on t.id=m.tenant_id and t.status='active'
    left join public.hub_member_permission_overrides o
      on o.tenant_id=m.tenant_id and o.user_id=m.user_id and o.permission_code='vehicle_weights.use'
    where m.tenant_id=p_tenant_id and m.user_id=auth.uid() and m.status='active'
      and (
        public.hub_has_permission(p_tenant_id,'kpi.manage')
        or coalesce(o.allowed, public.hub_has_permission(p_tenant_id,'vehicle_weights.use')
                             or public.hub_has_permission(p_tenant_id,'transport.workspace.manage'))
      )
  );
$$;

create or replace function public.hub_can_use_vehicle_weights(p_tenant_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select private.hub_can_use_vehicle_weights(p_tenant_id);
$$;

-- Change only the access check in the existing workspace RPC.
do $migration$
declare
  definition text := pg_get_functiondef('private.hub_vehicle_weight_workspace(uuid)'::regprocedure);
  updated text;
begin
  if strpos(definition, 'not private.hub_can_use_vehicle_weights(p_tenant)') > 0 then return; end if;
  updated := replace(definition,
    'not (
    can_manage or coalesce(public.hub_has_permission(p_tenant,''transport.workspace.manage''),false)
  )',
    'not private.hub_can_use_vehicle_weights(p_tenant)');
  if updated = definition then raise exception 'Missing vehicle weight workspace access check'; end if;
  execute updated;
end
$migration$;

create or replace function private.hub_vehicle_weights_member_access(p_tenant_id uuid)
returns table (user_id uuid, allowed boolean) language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.hub_tenant_members m join public.hub_tenants t on t.id=m.tenant_id
    where m.tenant_id=p_tenant_id and m.user_id=auth.uid() and m.role='owner'
      and m.status='active' and t.status='active'
  ) then raise exception 'permission_denied' using errcode = '42501'; end if;
  return query
    select o.user_id,o.allowed from public.hub_member_permission_overrides o
    where o.tenant_id=p_tenant_id and o.permission_code='vehicle_weights.use';
end;
$$;

create or replace function public.hub_vehicle_weights_member_access(p_tenant_id uuid)
returns table (user_id uuid, allowed boolean) language sql stable security invoker set search_path = '' as $$
  select * from private.hub_vehicle_weights_member_access(p_tenant_id);
$$;

create or replace function private.hub_set_vehicle_weights_member_access(p_tenant_id uuid, p_user_id uuid, p_allowed boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.hub_tenant_members m join public.hub_tenants t on t.id=m.tenant_id
    where m.tenant_id=p_tenant_id and m.user_id=auth.uid() and m.role='owner'
      and m.status='active' and t.status='active'
  ) or not exists (
    select 1 from public.hub_tenant_members m
    where m.tenant_id=p_tenant_id and m.user_id=p_user_id and m.role<>'owner'
  ) then raise exception 'permission_denied' using errcode = '42501'; end if;

  if p_allowed is null then
    delete from public.hub_member_permission_overrides
    where tenant_id=p_tenant_id and user_id=p_user_id and permission_code='vehicle_weights.use';
  else
    insert into public.hub_member_permission_overrides (tenant_id,user_id,permission_code,allowed)
    values (p_tenant_id,p_user_id,'vehicle_weights.use',p_allowed)
    on conflict (tenant_id,user_id,permission_code)
    do update set allowed=excluded.allowed,updated_at=now();
  end if;
end;
$$;

create or replace function public.hub_set_vehicle_weights_member_access(p_tenant_id uuid, p_user_id uuid, p_allowed boolean)
returns void language sql security invoker set search_path = '' as $$
  select private.hub_set_vehicle_weights_member_access(p_tenant_id,p_user_id,p_allowed);
$$;

revoke all on function private.hub_can_use_vehicle_weights(uuid), public.hub_can_use_vehicle_weights(uuid),
  private.hub_vehicle_weights_member_access(uuid), public.hub_vehicle_weights_member_access(uuid),
  private.hub_set_vehicle_weights_member_access(uuid,uuid,boolean), public.hub_set_vehicle_weights_member_access(uuid,uuid,boolean)
  from public, anon, authenticated;

grant execute on function private.hub_can_use_vehicle_weights(uuid), public.hub_can_use_vehicle_weights(uuid),
  private.hub_vehicle_weights_member_access(uuid), public.hub_vehicle_weights_member_access(uuid),
  private.hub_set_vehicle_weights_member_access(uuid,uuid,boolean), public.hub_set_vehicle_weights_member_access(uuid,uuid,boolean)
  to authenticated;
