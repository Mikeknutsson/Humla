-- Immutable settings revisions for the transport workspace. Vehicle keys refer to hub_objects.id.
create table public.hub_vehicle_weight_revisions (
  tenant_id uuid not null references public.hub_tenants(id),
  version integer not null check (version > 0),
  config jsonb not null check (
    jsonb_typeof(config) = 'object'
    and config ?& array['vehicles','pairs','carriers']
    and jsonb_typeof(config->'vehicles') = 'object'
    and jsonb_typeof(config->'pairs') = 'array'
    and jsonb_typeof(config->'carriers') = 'array'
    and octet_length(config::text) < 1500000
  ),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  primary key (tenant_id, version)
);

alter table public.hub_vehicle_weight_revisions enable row level security;
revoke all on public.hub_vehicle_weight_revisions from public, anon, authenticated;
grant select on public.hub_vehicle_weight_revisions to authenticated;
grant insert (tenant_id,version,config) on public.hub_vehicle_weight_revisions to authenticated;

create policy hub_vehicle_weight_manage_read on public.hub_vehicle_weight_revisions
  for select to authenticated using (public.hub_has_permission(tenant_id,'kpi.manage'));
create policy hub_vehicle_weight_manage_insert on public.hub_vehicle_weight_revisions
  for insert to authenticated with check (
    auth.uid() is not null and created_by = auth.uid()
    and public.hub_has_permission(tenant_id,'kpi.manage')
  );

create function private.hub_vehicle_weight_workspace(p_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  settings jsonb;
  revision integer;
  assets jsonb;
  can_manage boolean;
begin
  can_manage := coalesce(public.hub_has_permission(p_tenant,'kpi.manage'),false);
  if auth.uid() is null or not (
    can_manage or coalesce(public.hub_has_permission(p_tenant,'transport.workspace.manage'),false)
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  select r.config,r.version into settings,revision
  from public.hub_vehicle_weight_revisions r
  where r.tenant_id = p_tenant
  order by r.version desc limit 1;

  settings := coalesce(settings,'{"vehicles":{},"pairs":[],"carriers":[{"id":"grus","name":"Grus-/schaktflak","kg":2500,"assumed":true}]}'::jsonb);
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',c.object_id,'reg',c.data->>'registration_number','internal',coalesce(c.data->>'internal_ref',''),
    'make',coalesce(c.data->>'make',''),'model',coalesce(c.data->>'model',''),'vin',coalesce(c.data->>'vin',''),
    'description','',
    'kind',case c.data->>'vehicle_type' when 'Lastbil' then 'truck' else 'trailer' end,
    'suggested',false,
    'status',case when c.data->>'active'='false' or c.data->>'in_use'='false'
      or c.data->'fordonskontroll'->>'archived'='true' then 'inactive' else c.status end
  ) order by c.data->>'registration_number'),'[]'::jsonb) into assets
  from public.hub_fleet_asset_cards c
  where c.tenant_id = p_tenant and c.asset_type = 'Vehicle'
    and c.data->>'vehicle_type' in ('Lastbil','Släpvagn')
    and c.data->>'registration_number' ~ '^[A-Z]{3}[0-9]{2}[A-Z0-9]$'
    and c.data->>'registration_number' not in ('YGZ449','SAG931')
    and (
      settings->'vehicles'->c.object_id::text->>'scope' = 'include'
      or (can_manage and (settings->'vehicles' ? c.object_id::text
        or jsonb_typeof(c.data->'fordonskontroll') = 'object'))
    );
  return jsonb_build_object('assets',assets,'version',coalesce(revision,0),'config',settings);
end
$$;

revoke all on function private.hub_vehicle_weight_workspace(uuid) from public, anon, authenticated;
grant execute on function private.hub_vehicle_weight_workspace(uuid) to authenticated;
create function public.hub_vehicle_weight_workspace(p_tenant uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.hub_vehicle_weight_workspace(p_tenant)
$$;
revoke all on function public.hub_vehicle_weight_workspace(uuid) from public, anon, authenticated;
grant execute on function public.hub_vehicle_weight_workspace(uuid) to authenticated;

-- Initial company scope and rules are resolved through the canonical registration identity.
with assets as (
  select c.tenant_id, c.object_id, i.identity_value reg, c.data->>'vehicle_type' kind
  from public.hub_fleet_asset_cards c
  join public.hub_identity_keys i on i.tenant_id=c.tenant_id and i.object_id=c.object_id
    and i.object_type='Vehicle' and i.identity_type='registration_number'
    and i.identity_value=c.data->>'registration_number'
  where c.tenant_id=(select id from public.hub_tenants where slug='elleholms')
    and i.identity_value in ('ALD61D','CXS239','DDL33B','DFC86A','DUN012','DUY65M','GJT66B',
      'HGL39H','KAN82N','LMT31J','LZP91Z','NJA03N','RHR94A','SCO308','SPN03J','YPG213','YPG329','ZKL368','CMO589','WCF22U',
      'ANK13R','BDR12L','BXR446','CLP331','EXX652','FDS73H','JAK62T','LHF41L','NEJ11R','OTG33J',
      'RGE46W','SDL07E','ULK38U','UMY262','WCN517','XTJ91L','ZKE496','ZPN318','OKS84U','RLW15A')
    and c.data->>'vehicle_type' in ('Lastbil','Släpvagn')
), profiles as (
  select tenant_id,jsonb_object_agg(object_id::text,jsonb_build_object(
    'scope','include','technical','{}'::jsonb,'evidence','{}'::jsonb,
    'noTow',reg in ('SCO308','YPG213','YPG329'),'machineOnly',reg='ZPN318'
  )) vehicles from assets group by tenant_id
), pairs as (
  select t.tenant_id,jsonb_agg(jsonb_build_object('truck',t.object_id,'trailer',s.object_id,'rule','fixed','label',r.label)) pairs
  from (values ('CXS239','BDR12L','Tippbil'),('LMT31J','RLW15A','Kassett')) r(truck,trailer,label)
  join assets t on t.reg=r.truck and t.kind='Lastbil'
  join assets s on s.reg=r.trailer and s.kind='Släpvagn' and s.tenant_id=t.tenant_id
  group by t.tenant_id
)
insert into public.hub_vehicle_weight_revisions(tenant_id,version,config)
select p.tenant_id,1,jsonb_build_object('vehicles',p.vehicles,'pairs',coalesce(r.pairs,'[]'::jsonb),
  'carriers','[{"id":"grus","name":"Grus-/schaktflak","kg":2500,"assumed":true}]'::jsonb)
from profiles p left join pairs r using (tenant_id);
