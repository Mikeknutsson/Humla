create table private.hub_transport_overtime_days (
 tenant_id uuid not null references public.hub_tenants(id),
 person_id uuid not null references public.hub_objects(id),
 work_date date not null,
 minutes integer not null check(minutes between 0 and 1440),
 source text not null,
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 primary key(tenant_id,person_id,work_date)
);
create table private.hub_transport_overtime_rules (
 tenant_id uuid not null references public.hub_tenants(id),
 year integer not null check(year between 2000 and 2100),
 agreement text not null check(length(agreement) between 1 and 160),
 year_hours integer not null check(year_hours between 1 and 1000),
 month_hours integer check(month_hours between 1 and 744),
 rolling_hours integer check(rolling_hours between 1 and 672),
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 primary key(tenant_id,year)
);
alter table private.hub_transport_overtime_days enable row level security;
alter table private.hub_transport_overtime_rules enable row level security;
revoke all on private.hub_transport_overtime_days,private.hub_transport_overtime_rules from public,anon,authenticated;

create function private.hub_transport_overtime_roster(t uuid)
returns table(person_id uuid, name text, employee_number text, active boolean)
language sql stable set search_path='' as $$
 select id,min(display_name),case when count(distinct nr)=1 then min(nr) end,bool_or(is_active)
 from (
  select public.hub_resolve_canonical_object_v1(t,p.humla_person_object_id) id,p.display_name,
   nullif(trim(p.employee_number),'') nr,p.is_active
  from public.hub_transpa_persons p where p.tenant_id=t and p.profession_group='driver'
   and p.humla_person_object_id is not null and p.resolution_status='canonical'
 ) p where id is not null group by id
$$;
revoke all on function private.hub_transport_overtime_roster(uuid) from public,anon,authenticated;

create function private.hub_transport_overtime_guard(t uuid)
returns void language plpgsql stable set search_path='' as $$
begin
 if auth.uid() is null or not (
  coalesce(public.hub_has_permission(t,'transport.workspace.manage'),false) or coalesce(public.hub_has_permission(t,'kpi.manage'),false)
 ) or ('overtime'=any(coalesce(public.hub_dashboard_my_feature_denials(),array[]::text[]))) then
  raise exception 'Behörighet för övertidsuppföljning saknas.' using errcode='42501';
 end if;
end
$$;
revoke all on function private.hub_transport_overtime_guard(uuid) from public,anon,authenticated;

create function public.hub_transport_overtime_report(t uuid,p_until date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare y_start date; m_start date; answer jsonb;
begin
 perform private.hub_transport_overtime_guard(t);
 if p_until is null or p_until<date '2000-01-01' or p_until>(now() at time zone 'Europe/Stockholm')::date then
  raise exception 'Ogiltigt uppföljningsdatum.' using errcode='22023';
 end if;
 y_start:=date_trunc('year',p_until::timestamp)::date;
 m_start:=date_trunc('month',p_until::timestamp)::date;
 with days as materialized (
  select d.* from private.hub_transport_overtime_days d
  where d.tenant_id=t and d.work_date between y_start-27 and p_until
 ), rolling as (
  select person_id,work_date,sum(minutes) over(partition by person_id order by work_date::timestamp
    range between interval '27 days' preceding and current row) minutes from days
 ), peaks as (
  select person_id,max(minutes) peak_rolling from rolling where work_date>=y_start group by 1
 ), months as (
  select person_id,max(total) peak_month from (
   select person_id,date_trunc('month',work_date::timestamp),sum(minutes) total from days where work_date>=y_start group by 1,2
  ) grouped group by 1
 ), roster as (
  select * from private.hub_transport_overtime_roster(t)
  union all
  select distinct d.person_id,coalesce(o.data->>'display_name','Tidigare medarbetare'),null,false
  from days d join public.hub_objects o on o.id=d.person_id and o.tenant_id=t
  where not exists(select from private.hub_transport_overtime_roster(t) r where r.person_id=d.person_id)
 ), report as (
  select r.*,
   sum(d.minutes) filter(where d.work_date>=y_start) year_minutes,
   sum(d.minutes) filter(where d.work_date>=m_start) month_minutes,
   sum(d.minutes) filter(where d.work_date>=p_until-27) rolling_minutes,
   max(p.peak_rolling) peak_rolling, max(m.peak_month) peak_month,
   max(d.work_date) filter(where d.work_date>=y_start) latest,
   coalesce(jsonb_agg(jsonb_build_object('date',d.work_date,'minutes',d.minutes,'source',d.source) order by d.work_date desc)
    filter(where d.work_date>=y_start),'[]'::jsonb) entries
  from roster r left join days d using(person_id)
  left join peaks p using(person_id) left join months m using(person_id)
  group by r.person_id,r.name,r.employee_number,r.active
 )
 select jsonb_build_object('rule', (select jsonb_build_object('agreement',agreement,'year_hours',year_hours,'month_hours',month_hours,'rolling_hours',rolling_hours)
 from private.hub_transport_overtime_rules where tenant_id=t and year=extract(year from p_until)),
 'people',coalesce((select jsonb_agg(to_jsonb(r) order by r.active desc,r.name) from report r),'[]'::jsonb)) into answer;
 return answer;
end
$$;
revoke all on function public.hub_transport_overtime_report(uuid,date) from public,anon,authenticated;
grant execute on function public.hub_transport_overtime_report(uuid,date) to authenticated;

create function public.hub_transport_overtime_save_rule(t uuid,p_year integer,p_agreement text,p_year_hours integer,p_month_hours integer,p_rolling_hours integer)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform private.hub_transport_overtime_guard(t);
 if p_year not between 2000 and 2100 or nullif(trim(p_agreement),'') is null or length(trim(p_agreement))>160
 or p_year_hours is null or p_year_hours not between 1 and 1000 or p_month_hours not between 1 and 744
 or p_rolling_hours not between 1 and 672 then raise exception 'Kontrollera avtalsgränserna.' using errcode='22023'; end if;
 insert into private.hub_transport_overtime_rules(tenant_id,year,agreement,year_hours,month_hours,rolling_hours,updated_by)
 values(t,p_year,trim(p_agreement),p_year_hours,p_month_hours,p_rolling_hours,auth.uid())
 on conflict(tenant_id,year) do update set agreement=excluded.agreement,year_hours=excluded.year_hours,
 month_hours=excluded.month_hours,rolling_hours=excluded.rolling_hours,updated_by=excluded.updated_by,updated_at=now();
end
$$;
revoke all on function public.hub_transport_overtime_save_rule(uuid,integer,text,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.hub_transport_overtime_save_rule(uuid,integer,text,integer,integer,integer) to authenticated;

create function public.hub_transport_overtime_save_days(t uuid,p_rows jsonb,p_manual boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare inputs jsonb; blocked text; updated integer;
begin
 perform private.hub_transport_overtime_guard(t);
 if p_manual is null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 10000
 or (p_manual and jsonb_array_length(p_rows)<>1) then raise exception 'Ogiltigt antal rader.' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('transport-overtime:'||t::text,0));
 with roster as materialized(select * from private.hub_transport_overtime_roster(t)),
 resolved as (
  select x.work_date,x.minutes,x.employee_number,x.line,
   (select min(r.person_id::text)::uuid from roster r
    where case when p_manual then r.person_id=x.person_id else r.employee_number=x.employee_number end
    having count(*)=1) person_id
  from jsonb_to_recordset(p_rows) x(work_date date,minutes integer,employee_number text,person_id uuid,line integer)
 )
 select jsonb_agg(to_jsonb(resolved)) into inputs from resolved;
 select coalesce('Rad '||line||' · ','')||'Kontrollera anställningsnummer, arbetsdatum och övertidstimmar.' into blocked
 from jsonb_to_recordset(inputs) x(work_date date,minutes integer,person_id uuid,line integer)
 where x.person_id is null or x.work_date is null or x.work_date not between '2000-01-01' and (now() at time zone 'Europe/Stockholm')::date
 or x.minutes is null or x.minutes not between 0 and 1440 limit 1;
 if blocked is not null then raise exception '%',blocked using errcode='22023';end if;
 if exists(select from jsonb_to_recordset(inputs) x(work_date date,person_id uuid) group by work_date,person_id having count(*)>1)
 then raise exception 'Filen får innehålla en totalrad per anställd och arbetsdatum.' using errcode='22023'; end if;
 if not p_manual then
  select 'Rad '||x.line||' · '||x.employee_number||' har redan ett annat värde den '||x.work_date||'. Ändra den dagsraden manuellt.' into blocked
  from jsonb_to_recordset(inputs) x(work_date date,person_id uuid,minutes integer,employee_number text,line integer)
  join private.hub_transport_overtime_days d on d.tenant_id=t and d.person_id=x.person_id and d.work_date=x.work_date
  where d.minutes<>x.minutes order by x.line limit 1;
  if blocked is not null then raise exception '%',blocked using errcode='22023'; end if;
 end if;
 insert into private.hub_transport_overtime_days as d(tenant_id,person_id,work_date,minutes,source,updated_by)
 select t,x.person_id,x.work_date,x.minutes,case when p_manual then 'Manuell' else 'Filimport' end,auth.uid()
 from jsonb_to_recordset(inputs) x(work_date date,person_id uuid,minutes integer)
 on conflict(tenant_id,person_id,work_date) do update set minutes=excluded.minutes,source=excluded.source,
 updated_by=excluded.updated_by,updated_at=now() where d.minutes<>excluded.minutes and p_manual;
 get diagnostics updated=row_count;
 return updated;
end
$$;
revoke all on function public.hub_transport_overtime_save_days(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.hub_transport_overtime_save_days(uuid,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';

insert into public.hub_permissions(code,name,description)
values('dashboard.feature.overtime','Övertid','Åtkomst till övertidsuppföljningen i Humla.')
on conflict(code) do nothing;

do $$
declare fn regprocedure; def text; anchor constant text := '''dashboard.feature.price_bank''';
begin
 foreach fn in array array['private.hub_dashboard_member_access(uuid)'::regprocedure,'private.hub_set_dashboard_member_access(uuid,uuid,jsonb)'::regprocedure]
 loop
  def:=pg_get_functiondef(fn);
  if strpos(def,anchor)=0 then raise exception 'Unexpected dashboard permission definition';end if;
  def:=replace(def,anchor,anchor||',''dashboard.feature.overtime''');
  execute def;
 end loop;
end
$$;
