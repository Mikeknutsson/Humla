-- Additive dashboard feature preferences backed by existing tenant member overrides.
insert into public.hub_permissions(code,name,description) values
('dashboard.feature.overview','Översikt','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.foreman','Mitt område / arbetsledarvy','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.units','Alla enheter','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.recycling','Sortergården','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.transport_economy','Transportekonomi','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.projects','Projekt','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.machines','Maskiner','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.fleet','Fordon & TCO','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.workshop','Verkstadsekonomi','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.workorders','Arbetsorder','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.budget','Budget & prognos','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.monthly','Månadsrapport','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.internal','Interna körningar','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.payment','Betalningsprognos','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.environment','Miljörapport Sortergården','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.infill','Utfyllnad & analysbibliotek','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.delivery','Leveranskontroll Sortergården','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.vehicle_cards','Fordonsunderlag','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.weights','Fordonsvikter','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.route','Ruttplanerare','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.ton_price','Tonpriskalkyl','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.documents','Transportdokument','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.price_bank','Prisbank','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.settlement','Avräkningskontroll','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.material','Materialkontroll Johanssons','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.gravel','Leveransrapport grusmaterial','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.waste','Skapa avfallsrapport','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.control','Kontrollpanel','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.import','Dataimport','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.flintab','Import av fordonsvåg','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.history','Importhistorik','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.review','Granskning','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.reconciliation','Avstämning & regler','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.transpa','TransPA-underlag','Åtkomst till funktionen i Humlas dashboard.'),
('dashboard.feature.guide','KPI-guide','Åtkomst till funktionen i Humlas dashboard.')
on conflict(code) do nothing;

create or replace function private.hub_dashboard_member_access(p_tenant_id uuid)
returns table(user_id uuid, permissions jsonb, overrides jsonb)
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select 1 from public.hub_tenant_members m join public.hub_tenants t on t.id=m.tenant_id
  where m.tenant_id=p_tenant_id and m.user_id=auth.uid() and m.role='owner' and m.status='active' and t.status='active')
  then raise exception 'permission_denied' using errcode='42501'; end if;
  return query select m.user_id,
    (select jsonb_object_agg(c,coalesce(o.allowed,exists(select 1 from public.hub_role_permissions rp where rp.role=m.role and rp.permission_code=c)))
      from unnest(array['kpi.read','kpi.manage','fleet.read','transport.workspace.manage','transport.documents.use','vehicle_weights.use','ton_price.use']::text[]) as x(c)
      left join public.hub_member_permission_overrides o on o.tenant_id=m.tenant_id and o.user_id=m.user_id and o.permission_code=c),
    coalesce((select jsonb_object_agg(o.permission_code,o.allowed) from public.hub_member_permission_overrides o
      where o.tenant_id=m.tenant_id and o.user_id=m.user_id and o.permission_code=any(array['kpi.read','kpi.manage','fleet.read','transport.workspace.manage','transport.documents.use','vehicle_weights.use','ton_price.use','dashboard.feature.overview','dashboard.feature.foreman','dashboard.feature.units','dashboard.feature.recycling','dashboard.feature.transport_economy','dashboard.feature.projects','dashboard.feature.machines','dashboard.feature.fleet','dashboard.feature.workshop','dashboard.feature.workorders','dashboard.feature.budget','dashboard.feature.monthly','dashboard.feature.internal','dashboard.feature.payment','dashboard.feature.environment','dashboard.feature.infill','dashboard.feature.delivery','dashboard.feature.vehicle_cards','dashboard.feature.weights','dashboard.feature.route','dashboard.feature.ton_price','dashboard.feature.documents','dashboard.feature.price_bank','dashboard.feature.settlement','dashboard.feature.material','dashboard.feature.gravel','dashboard.feature.waste','dashboard.feature.control','dashboard.feature.import','dashboard.feature.flintab','dashboard.feature.history','dashboard.feature.review','dashboard.feature.reconciliation','dashboard.feature.transpa','dashboard.feature.guide']::text[])), '{}'::jsonb)
    from public.hub_tenant_members m where m.tenant_id=p_tenant_id;
end;
$$;
create or replace function public.hub_dashboard_member_access(p_tenant_id uuid)
returns table(user_id uuid, permissions jsonb, overrides jsonb)
language sql stable security invoker set search_path='' as $$
  select * from private.hub_dashboard_member_access(p_tenant_id);
$$;

create or replace function private.hub_set_dashboard_member_access(p_tenant_id uuid,p_user_id uuid,p_changes jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.hub_tenant_members m join public.hub_tenants t on t.id=m.tenant_id
  where m.tenant_id=p_tenant_id and m.user_id=auth.uid() and m.role='owner' and m.status='active' and t.status='active')
  or not exists(select 1 from public.hub_tenant_members m where m.tenant_id=p_tenant_id and m.user_id=p_user_id and m.role<>'owner')
  then raise exception 'permission_denied' using errcode='42501'; end if;
  if p_changes is null or jsonb_typeof(p_changes)<>'object' then raise exception 'invalid_changes' using errcode='22023'; end if;
  if exists(select 1 from jsonb_each(p_changes) e where not (e.key=any(array['kpi.read','kpi.manage','fleet.read','transport.workspace.manage','transport.documents.use','vehicle_weights.use','ton_price.use','dashboard.feature.overview','dashboard.feature.foreman','dashboard.feature.units','dashboard.feature.recycling','dashboard.feature.transport_economy','dashboard.feature.projects','dashboard.feature.machines','dashboard.feature.fleet','dashboard.feature.workshop','dashboard.feature.workorders','dashboard.feature.budget','dashboard.feature.monthly','dashboard.feature.internal','dashboard.feature.payment','dashboard.feature.environment','dashboard.feature.infill','dashboard.feature.delivery','dashboard.feature.vehicle_cards','dashboard.feature.weights','dashboard.feature.route','dashboard.feature.ton_price','dashboard.feature.documents','dashboard.feature.price_bank','dashboard.feature.settlement','dashboard.feature.material','dashboard.feature.gravel','dashboard.feature.waste','dashboard.feature.control','dashboard.feature.import','dashboard.feature.flintab','dashboard.feature.history','dashboard.feature.review','dashboard.feature.reconciliation','dashboard.feature.transpa','dashboard.feature.guide']::text[])) or jsonb_typeof(e.value)<>'boolean')
    then raise exception 'invalid_permission' using errcode='22023'; end if;
  insert into public.hub_member_permission_overrides(tenant_id,user_id,permission_code,allowed)
    select p_tenant_id,p_user_id,e.key,(e.value::text)::boolean from jsonb_each(p_changes) e
    on conflict(tenant_id,user_id,permission_code) do update set allowed=excluded.allowed,updated_at=now();
end;
$$;
create or replace function public.hub_set_dashboard_member_access(p_tenant_id uuid,p_user_id uuid,p_changes jsonb)
returns void language sql security invoker set search_path='' as $$
  select private.hub_set_dashboard_member_access(p_tenant_id,p_user_id,p_changes);
$$;

-- Request-scoped lookup for the authenticated account; owners are never locked out.
create or replace function private.hub_dashboard_my_feature_denials()
returns text[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(distinct substr(o.permission_code,length('dashboard.feature.')+1)),array[]::text[])
  from public.hub_member_permission_overrides o
  join public.hub_tenant_members m on m.tenant_id=o.tenant_id and m.user_id=o.user_id
  join public.hub_tenants t on t.id=m.tenant_id
  where m.user_id=auth.uid() and m.status='active' and t.status='active' and m.role<>'owner'
    and o.allowed=false and o.permission_code like 'dashboard.feature.%';
$$;
create or replace function public.hub_dashboard_my_feature_denials()
returns text[] language sql stable security invoker set search_path='' as $$
  select private.hub_dashboard_my_feature_denials();
$$;

revoke all on function private.hub_dashboard_member_access(uuid),public.hub_dashboard_member_access(uuid),
 private.hub_set_dashboard_member_access(uuid,uuid,jsonb),public.hub_set_dashboard_member_access(uuid,uuid,jsonb),
 private.hub_dashboard_my_feature_denials(),public.hub_dashboard_my_feature_denials() from public,anon,authenticated;
grant execute on function private.hub_dashboard_member_access(uuid),public.hub_dashboard_member_access(uuid),
 private.hub_set_dashboard_member_access(uuid,uuid,jsonb),public.hub_set_dashboard_member_access(uuid,uuid,jsonb),
 private.hub_dashboard_my_feature_denials(),public.hub_dashboard_my_feature_denials() to authenticated;
