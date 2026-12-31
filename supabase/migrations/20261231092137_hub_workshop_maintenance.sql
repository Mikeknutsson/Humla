-- Workshop maintenance is anchored to canonical Hub asset IDs.
create table private.hub_workshop_maintenance (
 id uuid primary key,
 tenant_id uuid not null references public.hub_tenants(id) on delete cascade,
 asset_id uuid not null references public.hub_objects(id) on delete restrict,
 title text not null check(length(btrim(title)) between 1 and 200),
 kind text not null check(kind in ('service','inspection','control')),
 due_on date,
 meter_type text check(meter_type in ('odometer_km','engine_hours')),
 due_meter numeric check(due_meter>=0 and due_meter<1000000000),
 interval_months integer check(interval_months between 1 and 120),
 interval_meter numeric check(interval_meter>0 and interval_meter<1000000000),
 warning_days integer not null default 30 check(warning_days between 0 and 365),
 warning_meter numeric not null default 0 check(warning_meter>=0 and warning_meter<1000000000),
 note text not null default '' check(length(note)<=5000),
 active boolean not null default true,
 pending_order_id uuid references private.hub_workshop_cases(order_id) on delete restrict,
 last_completed date,
 revision integer not null default 1,
 created_by uuid not null,
 updated_at timestamptz not null default now(),
 check((meter_type is null)=(due_meter is null)),
 check(interval_months is null or due_on is not null),
 check(interval_meter is null or due_meter is not null),
 check(due_on is not null or due_meter is not null)
);
create index hub_workshop_maintenance_tenant_asset_idx on private.hub_workshop_maintenance(tenant_id,asset_id);
create index hub_workshop_maintenance_pending_idx on private.hub_workshop_maintenance(pending_order_id);
create table private.hub_workshop_maintenance_events(
 id bigint generated always as identity primary key,
 tenant_id uuid not null references public.hub_tenants(id) on delete cascade,
 plan_id uuid not null references private.hub_workshop_maintenance(id) on delete cascade,
 actor_id uuid not null,
 operation text not null,
 snapshot jsonb not null,
 note text not null default '',
 created_at timestamptz not null default now()
);
create index hub_workshop_maintenance_events_plan_idx on private.hub_workshop_maintenance_events(tenant_id,plan_id,id);
alter table private.hub_workshop_maintenance enable row level security;
alter table private.hub_workshop_maintenance_events enable row level security;
revoke all on private.hub_workshop_maintenance,private.hub_workshop_maintenance_events from public,anon,authenticated;

create function private.hub_workshop_maintenance_v1(t uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare answer jsonb; today date:=(now() at time zone 'Europe/Stockholm')::date;
begin
 if not private.hub_workshop_workspace_allowed_v1(t) then raise exception 'Access denied' using errcode='42501';end if;
 with assets as (
 select o.id,private.hub_workshop_asset_label_v1(o) label
 from public.hub_objects o where o.tenant_id=t and o.object_type in ('Vehicle','Unit') and o.status='active'
 and (o.data?'fordonskontroll' or o.source_of_truth in ('humla','humla_workshop'))
 ), meters as (
 select distinct on (m.vehicle_id,m.reading_type) m.vehicle_id,m.reading_type,m.reading_value,m.recorded_at
 from public.hub_vehicle_meter_readings m join assets a on a.id=m.vehicle_id
 where m.tenant_id=t and m.reading_type in ('odometer_km','engine_hours') and m.reading_value>=0 and m.recorded_at<=now()
 order by m.vehicle_id,m.reading_type,m.recorded_at desc,m.id desc
 ), plans as (
 select p.*,coalesce(a.label,private.hub_workshop_asset_label_v1(o)) label, m.reading_value,m.recorded_at,c.status order_status,
 case when not p.active then 'inactive'
 when p.due_on<=today or m.reading_value>=p.due_meter then 'due'
 when p.due_on<=today+p.warning_days or (m.reading_value>=p.due_meter-p.warning_meter and m.recorded_at>=now()-interval '30 days') then 'soon'
 when p.due_meter is not null and (m.recorded_at is null or m.recorded_at<now()-interval '30 days') then 'unknown'
 else 'scheduled' end as state
 from private.hub_workshop_maintenance p join public.hub_objects o on o.id=p.asset_id and o.tenant_id=t
 left join assets a on a.id=p.asset_id left join meters m on m.vehicle_id=p.asset_id and m.reading_type=p.meter_type
 left join private.hub_workshop_cases c on c.order_id=p.pending_order_id and c.tenant_id=t
 where p.tenant_id=t
 ), registry as (
 select distinct on (s.object_id) s.object_id,a.label,s.fields,s.synced_at
 from public.hub_vehicle_registry_snapshots s join assets a on a.id=s.object_id
 where s.tenant_id=t order by s.object_id,s.synced_at desc
 ), docs as (
 select distinct on (d.object_id,d.document_type) d.object_id,a.label,d.document_type,d.next_due,d.service_date,d.created_at
 from public.hub_vehicle_card_documents d join assets a on a.id=d.object_id
 where d.tenant_id=t and d.document_type='interlock_certificate'
 order by d.object_id,d.document_type,d.service_date desc nulls last,d.created_at desc
 ), evidence as (
 select r.object_id,r.label,'Kontrollbesiktning' title,r.fields#>>'{inspectionDue,value}' due_on,r.synced_at recorded_at,
 coalesce(r.fields#>>'{inspectionDue,source}','Fordonsregister') source,
 r.fields#>>'{drivingProhibited,value}' prohibited,r.fields#>>'{inspectionFollowUp,value}' followup
 from registry r where r.fields?'inspectionDue' or r.fields#>>'{drivingProhibited,value}'='true' or r.fields?'inspectionFollowUp'
 union all
 select d.object_id,d.label,'Alkolåskalibrering',d.next_due::text,d.created_at,'Kalibreringsintyg',null,null from docs d
 )
 select jsonb_build_object(
 'plans',coalesce((select jsonb_agg(to_jsonb(p)-'tenant_id'-'created_by' order by p.due_on nulls last,p.id) from plans p),'[]'::jsonb),
 'meters',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('label',a.label) order by a.label,m.reading_type) from meters m join assets a on a.id=m.vehicle_id),'[]'::jsonb),
 'evidence',coalesce((select jsonb_agg(to_jsonb(e) order by e.due_on nulls last,e.label) from evidence e),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(to_jsonb(h)-'tenant_id'-'actor_id' order by h.id desc) from (select * from private.hub_workshop_maintenance_events where tenant_id=t order by id desc limit 200) h),'[]'::jsonb)
 ) into answer;
 return answer;
end $$;

create function private.hub_workshop_maintenance_save_v1(t uuid,p_id uuid,p_action text,p_revision integer,p_fields jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare p private.hub_workshop_maintenance%rowtype; a uuid; title_value text; due date; meter numeric; mtype text; months integer; step numeric; wd integer; wm numeric;
 finished date; amount numeric; event_note text; order_id uuid; order_state text; today date:=(now() at time zone 'Europe/Stockholm')::date;
begin
 if not private.hub_workshop_workspace_allowed_v1(t) then raise exception 'Access denied' using errcode='42501';end if;
 if p_id is null or p_fields is null or jsonb_typeof(p_fields)<>'object' or length(p_fields::text)>24000 or p_action is null or p_action not in ('create','update','complete','order','pause') then raise exception 'Invalid input' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,0));
 select * into p from private.hub_workshop_maintenance where id=p_id and tenant_id=t for update;
 if p_action='create' and found then return p_id;end if;
 if p_action<>'create' and not found then raise exception 'Plan missing' using errcode='P0002';end if;
 if p_action<>'create' and p.revision is distinct from p_revision then raise exception 'Plan changed' using errcode='40001';end if;
 event_note:=btrim(coalesce(p_fields->>'note',''));
 if length(event_note)>5000 then raise exception 'Note too long' using errcode='22023';end if;
 if p_action in ('create','update') then
  a:=nullif(p_fields->>'asset_id','')::uuid; title_value:=btrim(coalesce(p_fields->>'title','')); due:=nullif(p_fields->>'due_on','')::date;
  meter:=nullif(p_fields->>'due_meter','')::numeric; mtype:=nullif(p_fields->>'meter_type','');
  months:=nullif(p_fields->>'interval_months','')::integer; step:=nullif(p_fields->>'interval_meter','')::numeric;
  wd:=coalesce(nullif(p_fields->>'warning_days','')::integer,30); wm:=coalesce(nullif(p_fields->>'warning_meter','')::numeric,0);
  if not exists(select 1 from public.hub_objects o where o.tenant_id=t and o.id=a and o.object_type in ('Vehicle','Unit') and o.status='active' and (o.data?'fordonskontroll' or o.source_of_truth in ('humla','humla_workshop'))) then raise exception 'Invalid asset' using errcode='22023';end if;
  if p_action='update' and p.pending_order_id is not null and a<>p.asset_id then raise exception 'Linked order asset cannot change' using errcode='22023';end if;
  if p_action='create' then
   insert into private.hub_workshop_maintenance(id,tenant_id,asset_id,title,kind,due_on,meter_type,due_meter,interval_months,interval_meter,warning_days,warning_meter,note,created_by)
   values(p_id,t,a,title_value,p_fields->>'kind',due,mtype,meter,months,step,wd,wm,event_note,auth.uid()) returning * into p;
  else
   update private.hub_workshop_maintenance set asset_id=a,title=title_value,kind=p_fields->>'kind',due_on=due,meter_type=mtype,due_meter=meter,interval_months=months,interval_meter=step,warning_days=wd,warning_meter=wm,note=event_note,active=true,revision=p.revision+1,updated_at=now() where id=p_id and tenant_id=t returning * into p;
  end if;
 elsif p_action='order' then
  if not p.active then raise exception 'Inactive plan' using errcode='22023';end if;
  if p.pending_order_id is not null then
   select c.status into order_state from private.hub_workshop_cases c where c.order_id=p.pending_order_id and c.tenant_id=t;
   if order_state is distinct from 'cancelled' then raise exception 'Existing order' using errcode='22023';end if;
  end if;
  order_id:=gen_random_uuid();
  perform private.hub_workshop_case_save_v1(t,order_id,'create',null,jsonb_build_object('title',p.title,'description',p.note,'asset_id',p.asset_id,'kind',case when p.kind='service' then 'service' else 'inspection' end,'priority','normal','status','new','due_on',p.due_on,'note','Skapad från underhållsplan'));
  update private.hub_workshop_maintenance set pending_order_id=order_id,revision=p.revision+1,updated_at=now() where tenant_id=t and id=p_id returning * into p;
 elsif p_action='complete' then
  finished:=nullif(p_fields->>'performed_on','')::date; amount:=nullif(p_fields->>'performed_meter','')::numeric;
  if not p.active or finished is null or finished>today or (p.last_completed is not null and finished<p.last_completed) or event_note='' or (p.interval_meter is not null and (amount is null or amount<0 or amount>=1000000000)) then raise exception 'Completion evidence required' using errcode='22023';end if;
  if p.pending_order_id is not null and not exists(select 1 from private.hub_workshop_cases c where c.tenant_id=t and c.order_id=p.pending_order_id and c.asset_id=p.asset_id and c.status='done') then raise exception 'Close linked order first' using errcode='22023';end if;
  -- A recurring plan only retains criteria with an explicit interval. Single occurrences are archived.
  update private.hub_workshop_maintenance set last_completed=finished,
   due_on=case when p.interval_months is not null then (finished+make_interval(months=>p.interval_months))::date when p.interval_meter is null then p.due_on else null end,
   due_meter=case when p.interval_meter is not null then amount+p.interval_meter when p.interval_months is null then p.due_meter else null end,
   meter_type=case when p.interval_meter is not null or p.interval_months is null then p.meter_type else null end,
   active=(p.interval_months is not null or p.interval_meter is not null),pending_order_id=null,revision=p.revision+1,updated_at=now()
   where tenant_id=t and id=p_id returning * into p;
 else
  if event_note='' then raise exception 'Reason required' using errcode='22023';end if;
  update private.hub_workshop_maintenance set active=false,revision=p.revision+1,updated_at=now() where tenant_id=t and id=p_id returning * into p;
 end if;
 insert into private.hub_workshop_maintenance_events(tenant_id,plan_id,actor_id,operation,snapshot,note)
 values(t,p_id,auth.uid(),p_action,(to_jsonb(p)-'tenant_id'-'created_by')||jsonb_build_object('performed_meter',amount),event_note);
 return p_id;
end $$;
create function public.hub_workshop_maintenance_v1(t uuid)
returns jsonb language sql stable security invoker set search_path='' as $$select private.hub_workshop_maintenance_v1(t)$$;
create function public.hub_workshop_maintenance_save_v1(t uuid,p_id uuid,p_action text,p_revision integer,p_fields jsonb)
returns uuid language sql security invoker set search_path='' as $$select private.hub_workshop_maintenance_save_v1(t,p_id,p_action,p_revision,p_fields)$$;
revoke all on function private.hub_workshop_maintenance_v1(uuid),private.hub_workshop_maintenance_save_v1(uuid,uuid,text,integer,jsonb),public.hub_workshop_maintenance_v1(uuid),public.hub_workshop_maintenance_save_v1(uuid,uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function private.hub_workshop_maintenance_v1(uuid),private.hub_workshop_maintenance_save_v1(uuid,uuid,text,integer,jsonb),public.hub_workshop_maintenance_v1(uuid),public.hub_workshop_maintenance_save_v1(uuid,uuid,text,integer,jsonb) to authenticated;
