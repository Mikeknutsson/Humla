-- Dedicated operational rights; existing profile entitlements remain unchanged.
insert into public.hub_permissions(code,name,description) values
 ('workshop.workspace.manage','Verkstad & maskin – arbetsyta','Hantera verkstadsärenden och se fordons- och maskinunderlag utan ekonomibehörighet.'),
 ('dashboard.feature.workshop_workspace','Verkstad & maskin','Åtkomst till operativ arbetsyta.')
on conflict(code) do nothing;
insert into public.hub_role_permissions(role,permission_code) values ('owner','workshop.workspace.manage') on conflict do nothing;
CREATE OR REPLACE FUNCTION private.hub_dashboard_member_access(p_tenant_id uuid)
 RETURNS TABLE(user_id uuid, permissions jsonb, overrides jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists(select 1 from public.hub_tenant_members m join public.hub_tenants t on t.id=m.tenant_id
  where m.tenant_id=p_tenant_id and m.user_id=auth.uid() and m.role='owner' and m.status='active' and t.status='active')
  then raise exception 'permission_denied' using errcode='42501'; end if;
  return query select m.user_id,
    (select jsonb_object_agg(c,coalesce(o.allowed,exists(select 1 from public.hub_role_permissions rp where rp.role=m.role and rp.permission_code=c)))
      from unnest(array['kpi.read','kpi.manage','fleet.read','transport.workspace.manage','transport.documents.use','vehicle_weights.use','ton_price.use','workshop.workspace.manage']::text[]) as x(c)
      left join public.hub_member_permission_overrides o on o.tenant_id=m.tenant_id and o.user_id=m.user_id and o.permission_code=c),
    coalesce((select jsonb_object_agg(o.permission_code,o.allowed) from public.hub_member_permission_overrides o
      where o.tenant_id=m.tenant_id and o.user_id=m.user_id and o.permission_code=any(array['kpi.read','kpi.manage','fleet.read','transport.workspace.manage','transport.documents.use','vehicle_weights.use','ton_price.use','workshop.workspace.manage','dashboard.feature.overview','dashboard.feature.foreman','dashboard.feature.units','dashboard.feature.recycling','dashboard.feature.transport_economy','dashboard.feature.projects','dashboard.feature.machines','dashboard.feature.fleet','dashboard.feature.workshop','dashboard.feature.workorders','dashboard.feature.workshop_workspace','dashboard.feature.budget','dashboard.feature.monthly','dashboard.feature.internal','dashboard.feature.payment','dashboard.feature.environment','dashboard.feature.infill','dashboard.feature.delivery','dashboard.feature.vehicle_cards','dashboard.feature.weights','dashboard.feature.route','dashboard.feature.ton_price','dashboard.feature.documents','dashboard.feature.price_bank','dashboard.feature.overtime','dashboard.feature.settlement','dashboard.feature.material','dashboard.feature.gravel','dashboard.feature.waste','dashboard.feature.control','dashboard.feature.import','dashboard.feature.flintab','dashboard.feature.history','dashboard.feature.review','dashboard.feature.reconciliation','dashboard.feature.transpa','dashboard.feature.guide']::text[])), '{}'::jsonb)
    from public.hub_tenant_members m where m.tenant_id=p_tenant_id;
end;
$function$;
CREATE OR REPLACE FUNCTION private.hub_set_dashboard_member_access(p_tenant_id uuid, p_user_id uuid, p_changes jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists(select 1 from public.hub_tenant_members m join public.hub_tenants t on t.id=m.tenant_id
  where m.tenant_id=p_tenant_id and m.user_id=auth.uid() and m.role='owner' and m.status='active' and t.status='active')
  or not exists(select 1 from public.hub_tenant_members m where m.tenant_id=p_tenant_id and m.user_id=p_user_id and m.role<>'owner')
  then raise exception 'permission_denied' using errcode='42501'; end if;
  if p_changes is null or jsonb_typeof(p_changes)<>'object' then raise exception 'invalid_changes' using errcode='22023'; end if;
  if exists(select 1 from jsonb_each(p_changes) e where not (e.key=any(array['kpi.read','kpi.manage','fleet.read','transport.workspace.manage','transport.documents.use','vehicle_weights.use','ton_price.use','workshop.workspace.manage','dashboard.feature.overview','dashboard.feature.foreman','dashboard.feature.units','dashboard.feature.recycling','dashboard.feature.transport_economy','dashboard.feature.projects','dashboard.feature.machines','dashboard.feature.fleet','dashboard.feature.workshop','dashboard.feature.workorders','dashboard.feature.workshop_workspace','dashboard.feature.budget','dashboard.feature.monthly','dashboard.feature.internal','dashboard.feature.payment','dashboard.feature.environment','dashboard.feature.infill','dashboard.feature.delivery','dashboard.feature.vehicle_cards','dashboard.feature.weights','dashboard.feature.route','dashboard.feature.ton_price','dashboard.feature.documents','dashboard.feature.price_bank','dashboard.feature.overtime','dashboard.feature.settlement','dashboard.feature.material','dashboard.feature.gravel','dashboard.feature.waste','dashboard.feature.control','dashboard.feature.import','dashboard.feature.flintab','dashboard.feature.history','dashboard.feature.review','dashboard.feature.reconciliation','dashboard.feature.transpa','dashboard.feature.guide']::text[])) or jsonb_typeof(e.value)<>'boolean')
    then raise exception 'invalid_permission' using errcode='22023'; end if;
  insert into public.hub_member_permission_overrides(tenant_id,user_id,permission_code,allowed)
    select p_tenant_id,p_user_id,e.key,(e.value::text)::boolean from jsonb_each(p_changes) e
    on conflict(tenant_id,user_id,permission_code) do update set allowed=excluded.allowed,updated_at=now();
end;
$function$;


-- The case owns operational fields; the canonical WorkOrder identity lives in Hub.
-- Imported orders keep their existing ID and untouched Fordonskontroll payload.
create table private.hub_workshop_cases (
 order_id uuid primary key references public.hub_objects(id) on delete restrict,
 tenant_id uuid not null references public.hub_tenants(id) on delete cascade,
 asset_id uuid references public.hub_objects(id) on delete restrict,
 source text not null check(source in ('humla','fordonskontrollen')),
 title text not null check(length(btrim(title)) between 1 and 200),
 description text not null default '' check(length(description)<=5000),
 kind text not null default 'fault' check(kind in ('fault','service','inspection','repair','other')),
 priority text not null default 'normal' check(priority in ('low','normal','high','critical')),
 status text not null default 'new' check(status in ('new','planned','in_progress','waiting','done','cancelled')),
 assignee uuid,
 planned_start date,
 due_on date,
 resolution text not null default '' check(length(resolution)<=5000),
 actual_minutes integer check(actual_minutes between 0 and 100000),
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 completed_at timestamptz,
 revision integer not null default 1 check(revision>0),
 foreign key(tenant_id,assignee) references public.hub_tenant_members(tenant_id,user_id),
 check(planned_start is null or due_on is null or planned_start<=due_on),
 check((status in ('done','cancelled'))=(completed_at is not null)),
 check(status not in ('planned','in_progress') or assignee is not null),
 check(status<>'planned' or planned_start is not null),
 check(status not in ('done','cancelled') or length(btrim(resolution))>0)
);
create index hub_workshop_cases_tenant_status_due_idx on private.hub_workshop_cases(tenant_id,status,due_on);
create index hub_workshop_cases_tenant_asset_idx on private.hub_workshop_cases(tenant_id,asset_id);
create index hub_workshop_cases_assignee_idx on private.hub_workshop_cases(tenant_id,assignee);
create table private.hub_workshop_case_events(
 id bigint generated always as identity primary key,
 tenant_id uuid not null references public.hub_tenants(id) on delete cascade,
 order_id uuid not null references private.hub_workshop_cases(order_id) on delete cascade,
 actor_id uuid not null,
 event_type text not null check(event_type in ('created','adopted','updated')),
 note text not null default '' check(length(note)<=5000),
 snapshot jsonb not null,
 created_at timestamptz not null default now()
);
create index hub_workshop_case_events_order_idx on private.hub_workshop_case_events(tenant_id,order_id,id);
alter table private.hub_workshop_cases enable row level security;
alter table private.hub_workshop_case_events enable row level security;
revoke all on private.hub_workshop_cases,private.hub_workshop_case_events from public,anon,authenticated;

create function private.hub_workshop_workspace_allowed_v1(t uuid)
returns boolean language sql stable set search_path='' as $$
 select auth.uid() is not null
 and coalesce(public.hub_has_permission(t,'workshop.workspace.manage'),false)
 and not exists(select 1 from public.hub_tenant_members m
   join public.hub_member_permission_overrides d on d.tenant_id=m.tenant_id and d.user_id=m.user_id
   where m.tenant_id=t and m.user_id=auth.uid() and m.role<>'owner'
     and d.permission_code='dashboard.feature.workshop_workspace' and not d.allowed)
$$;

-- Only proven canonical register objects. Unverified fuel-only objects are not selectable.
create function private.hub_workshop_asset_label_v1(o public.hub_objects)
returns text language sql stable set search_path='' as $$
 select coalesce(nullif(o.data->>'registration_number',''),nullif(o.data->>'title',''),
    nullif(o.data->>'internal_ref',''), 'Objekt') ||
  case when nullif(concat_ws(' ',nullif(o.data->>'make',''),nullif(o.data->>'model','')),'') is not null
       then ' · '||concat_ws(' ',nullif(o.data->>'make',''),nullif(o.data->>'model','')) else '' end
$$;

create function private.hub_workshop_workspace_v1(t uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.hub_workshop_workspace_allowed_v1(t) then raise exception 'Workplace access denied' using errcode='42501';end if;
 return jsonb_build_object(
 'assets',coalesce((select jsonb_agg(jsonb_build_object(
 'id',o.id,'label',private.hub_workshop_asset_label_v1(o),'type',o.object_type,
 'reference',coalesce(nullif(o.data->>'registration_number',''),o.data->>'internal_ref'),
 'make',o.data->>'make','model',o.data->>'model','active',o.status='active','selectable',o.status='active' and (o.data?'fordonskontroll' or o.source_of_truth in ('humla','humla_workshop')),
 'department',o.data->>'department','meter',o.data->>'odometer','meter_type',o.data->>'odometer_type')
 order by private.hub_workshop_asset_label_v1(o),o.id)
 from public.hub_objects o where o.tenant_id=t and o.object_type in ('Vehicle','Unit')
   and (o.status='active' and (o.data?'fordonskontroll' or o.source_of_truth in ('humla','humla_workshop'))
        or exists(select 1 from private.hub_workshop_cases c where c.tenant_id=t and c.asset_id=o.id)
        or exists(select 1 from public.hub_objects w where w.tenant_id=t and w.object_type='WorkOrder' and w.data->>'source_object_id'=o.id::text))
 ),'[]'::jsonb),
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(nullif(m.display_name,''),'Användare'),'active',m.status='active') order by m.display_name,m.user_id)
 from public.hub_tenant_members m where m.tenant_id=t and (m.status='active' or exists(select 1 from private.hub_workshop_cases c where c.tenant_id=t and c.assignee=m.user_id))),'[]'::jsonb),
 'cases',coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
   'number',o.data->>'number','asset_label',case when a.id is not null then private.hub_workshop_asset_label_v1(a) else null end,
   'history',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'at',e.created_at,'kind',e.event_type,'note',e.note,
   'status',e.snapshot->>'status','priority',e.snapshot->>'priority','actor',coalesce(nullif(m.display_name,''),'Användare'),
   'snapshot',e.snapshot) order by e.id desc) from private.hub_workshop_case_events e
   left join public.hub_tenant_members m on m.tenant_id=e.tenant_id and m.user_id=e.actor_id where e.tenant_id=t and e.order_id=c.order_id),'[]'::jsonb))
   order by c.updated_at desc,c.order_id)
 from private.hub_workshop_cases c join public.hub_objects o on o.id=c.order_id and o.tenant_id=t
 left join public.hub_objects a on a.id=c.asset_id and a.tenant_id=t
 where c.tenant_id=t),'[]'::jsonb),
 'imported',coalesce((select jsonb_agg(jsonb_build_object(
  'id',w.id,'number',w.order_number,'title',w.title,'description',w.description,'asset_label',coalesce(case when a.id is not null then private.hub_workshop_asset_label_v1(a) end,w.vehicle),
  'asset_id',a.id,'planned_start',w.planned_start,'due_on',w.planned_end,'completed_at',w.completed_at,'fault_count',w.linked_fault_count)
 order by w.completed_at desc nulls first,w.planned_start,w.id)
 from public.hub_workshop_workorders w join public.hub_objects o on o.id=w.id and o.tenant_id=t
 left join public.hub_objects a on a.id::text=o.data->>'source_object_id' and a.tenant_id=t and a.object_type in ('Vehicle','Unit')
 where w.tenant_id=t and not exists(select 1 from private.hub_workshop_cases c where c.tenant_id=t and c.order_id=w.id)),'[]'::jsonb)
 );
end $$;

create function private.hub_workshop_case_save_v1(t uuid,p_id uuid,p_action text,p_revision integer,p_fields jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare c private.hub_workshop_cases%rowtype;
 a_id uuid; member_id uuid; start_day date; due_day date; state text; priority_value text; category text;
 heading text; body text; answer text; event_note text; minutes_value integer; w record; existing_object public.hub_objects%rowtype;
begin
 if not private.hub_workshop_workspace_allowed_v1(t) then raise exception 'Workplace access denied' using errcode='42501'; end if;
 if p_id is null or p_fields is null or jsonb_typeof(p_fields)<>'object' or length(p_fields::text)>24000
 or p_action is null or p_action not in ('create','adopt','update') then raise exception 'Invalid inputs' using errcode='22023';end if;
 -- Serialize concurrent mutations of an order; a repeated create/adopt with same ID is idempotent.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,0));
 select * into c from private.hub_workshop_cases where tenant_id=t and order_id=p_id for update;
 if p_action in ('create','adopt') and found then return p_id;end if;
 if p_action='update' and not found then raise exception 'Case not found' using errcode='P0002';end if;
 if p_action='update' and c.revision is distinct from p_revision then raise exception 'Order changed; refresh' using errcode='40001';end if;

 if p_action='adopt' then
  select * into existing_object from public.hub_objects where id=p_id and tenant_id=t and object_type='WorkOrder' and data?'fordonskontroll';
  if not found then raise exception 'Imported order missing' using errcode='P0002';end if;
  select * into w from public.hub_workshop_workorders where id=p_id and tenant_id=t and completed_at is null;
  if not found then raise exception 'Only open imported orders can be adopted' using errcode='22023';end if;
  select id into a_id from public.hub_objects where id::text=existing_object.data->>'source_object_id' and tenant_id=t and object_type in ('Vehicle','Unit');
  start_day:=(w.planned_start at time zone 'Europe/Stockholm')::date;
  due_day:=(w.planned_end at time zone 'Europe/Stockholm')::date;
  if due_day<start_day then due_day:=null;end if;
  insert into private.hub_workshop_cases(order_id,tenant_id,asset_id,source,title,description,kind,planned_start,due_on,created_by)
   values(p_id,t,a_id,'fordonskontrollen',left(coalesce(nullif(btrim(w.title),''),'Importerad arbetsorder'),200),
   left(coalesce(w.description,''),5000),'other',start_day,due_day,auth.uid()) returning * into c;
 else
  heading:=btrim(coalesce(p_fields->>'title','')); body:=coalesce(p_fields->>'description','');
  state:=coalesce(p_fields->>'status','new'); priority_value:=coalesce(p_fields->>'priority','normal'); category:=coalesce(p_fields->>'kind','fault');
  a_id:=nullif(p_fields->>'asset_id','')::uuid; member_id:=nullif(p_fields->>'assignee','')::uuid;
  start_day:=nullif(p_fields->>'planned_start','')::date; due_day:=nullif(p_fields->>'due_on','')::date;
  answer:=btrim(coalesce(p_fields->>'resolution','')); minutes_value:=nullif(p_fields->>'actual_minutes','')::integer;
  if heading='' or length(heading)>200 or length(body)>5000 or length(answer)>5000
   or state not in ('new','planned','in_progress','waiting','done','cancelled') or priority_value not in ('low','normal','high','critical')
   or category not in ('fault','service','inspection','repair','other') or (start_day is not null and due_day<start_day)
   or (state in ('planned','in_progress') and member_id is null) or (state='planned' and start_day is null)
   or (state in ('done','cancelled') and answer='') or (minutes_value is not null and minutes_value not between 0 and 100000)
   or (p_action='create' and state in ('done','cancelled'))
   then raise exception 'Invalid case details' using errcode='22023';end if;
  if a_id is null and (p_action='create' or c.source='humla') then raise exception 'Choose an asset' using errcode='22023';end if;
  if a_id is not null and not exists(select 1 from public.hub_objects o where o.id=a_id and o.tenant_id=t and o.object_type in ('Unit','Vehicle')
   and ((o.status='active' and (o.data?'fordonskontroll' or o.source_of_truth in ('humla','humla_workshop'))) or (p_action='update' and c.asset_id=a_id))) then
   raise exception 'Invalid asset' using errcode='22023';end if;
  if member_id is not null and not exists(select 1 from public.hub_tenant_members m where m.tenant_id=t and m.user_id=member_id
   and (m.status='active' or (p_action='update' and c.assignee=member_id))) then raise exception 'Invalid assignee' using errcode='22023';end if;
  if p_action='create' then
   insert into public.hub_objects(id,tenant_id,object_type,status,data,source_of_truth)
   values(p_id,t,'WorkOrder','active',jsonb_build_object('number','H-'||upper(substr(replace(p_id::text,'-',''),1,12)),'title',heading,'source_object_id',a_id),'humla_workshop');
   insert into private.hub_workshop_cases(order_id,tenant_id,asset_id,source,title,description,kind,priority,status,assignee,planned_start,due_on,resolution,actual_minutes,created_by)
   values(p_id,t,a_id,'humla',heading,body,category,priority_value,state,member_id,start_day,due_day,answer,minutes_value,auth.uid()) returning * into c;
  else
   if c.status in ('done','cancelled') and state not in ('done','cancelled') and btrim(coalesce(p_fields->>'note',''))='' then raise exception 'Reopening requires a note' using errcode='22023';end if;
   update private.hub_workshop_cases set asset_id=a_id,title=heading,description=body,kind=category,priority=priority_value,status=state,assignee=member_id,
    planned_start=start_day,due_on=due_day,resolution=answer,actual_minutes=minutes_value,
    completed_at=case when state in ('done','cancelled') then coalesce(c.completed_at,now()) else null end,updated_at=now(),revision=c.revision+1
    where order_id=p_id and tenant_id=t returning * into c;
   if c.source='humla' then
    update public.hub_objects set data=data||jsonb_build_object('title',heading,'source_object_id',a_id),updated_at=now(),version=version+1
     where id=p_id and tenant_id=t and source_of_truth='humla_workshop';
   end if;
  end if;
 end if;
 event_note:=btrim(coalesce(p_fields->>'note',''));
 if length(event_note)>5000 then raise exception 'Note too long' using errcode='22023';end if;
 insert into private.hub_workshop_case_events(tenant_id,order_id,actor_id,event_type,note,snapshot)
 values(t,p_id,auth.uid(),case p_action when 'create' then 'created' when 'adopt' then 'adopted' else 'updated' end,event_note,
  jsonb_build_object('status',c.status,'priority',c.priority,'assignee',c.assignee,'planned_start',c.planned_start,'due_on',c.due_on,'title',c.title,'description',c.description,'asset_id',c.asset_id,'resolution',c.resolution,'actual_minutes',c.actual_minutes,'kind',c.kind,'revision',c.revision));
 return p_id;
end $$;

create function public.hub_workshop_workspace_v1(t uuid)
returns jsonb language sql stable security invoker set search_path='' as $$select private.hub_workshop_workspace_v1(t)$$;
create function public.hub_workshop_case_save_v1(t uuid,p_id uuid,p_action text,p_revision integer,p_fields jsonb)
returns uuid language sql security invoker set search_path='' as $$select private.hub_workshop_case_save_v1(t,p_id,p_action,p_revision,p_fields)$$;
revoke all on function private.hub_workshop_workspace_allowed_v1(uuid),private.hub_workshop_asset_label_v1(public.hub_objects),
 private.hub_workshop_workspace_v1(uuid),private.hub_workshop_case_save_v1(uuid,uuid,text,integer,jsonb),
 public.hub_workshop_workspace_v1(uuid),public.hub_workshop_case_save_v1(uuid,uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function private.hub_workshop_workspace_v1(uuid),private.hub_workshop_case_save_v1(uuid,uuid,text,integer,jsonb),
 public.hub_workshop_workspace_v1(uuid),public.hub_workshop_case_save_v1(uuid,uuid,text,integer,jsonb) to authenticated;
