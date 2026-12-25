create function private.hub_transport_transpa_reports(t uuid,p_from date,p_to date)
returns table(person_id uuid,work_date date,minutes numeric,report_status text)
language sql stable set search_path='' as $$
 with driver_keys as materialized (
  select p.connection_id,p.transpa_employee_id,
   public.hub_resolve_canonical_object_v1(t,p.humla_person_object_id) person_id
  from public.hub_transpa_persons p
  where p.tenant_id=t and p.profession_group='driver' and p.resolution_status='canonical'
   and p.humla_person_object_id is not null
 )
  select k.person_id,
   ((e.payload->>'startDateTime')::timestamptz at time zone 'Europe/Stockholm')::date work_date,
   nullif(e.payload->>'adjustedWorkTimeInMinutes','')::numeric minutes,
   e.payload->>'status' report_status
  from public.hub_transpa_entities e
  left join driver_keys k on k.connection_id=e.connection_id and k.transpa_employee_id=e.payload->>'employeeId'
  where e.tenant_id=t and e.entity_type='time_report'
   and (e.payload->>'startDateTime')::timestamptz >= (p_from::timestamp at time zone 'Europe/Stockholm')
   and (e.payload->>'startDateTime')::timestamptz < ((p_to+1)::timestamp at time zone 'Europe/Stockholm')
   and e.payload->>'status' in ('approved','submitted')

$$;
revoke all on function private.hub_transport_transpa_reports(uuid,date,date) from public,anon,authenticated;

create or replace function public.hub_transport_transpa_weekly_hours(t uuid,p_day date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 today date := (now() at time zone 'Europe/Stockholm')::date;
 current_week date := date_trunc('week',today::timestamp)::date;
 week_start date := coalesce(date_trunc('week',p_day::timestamp)::date,current_week);
 through_date date := least(week_start+6,today);
 reference_minutes constant integer := 40*60;
 answer jsonb;
begin
 perform private.hub_transport_overtime_guard(t);
 if p_day is not null and (p_day<date '2000-01-03' or p_day>today) then
  raise exception 'Ogiltigt uppföljningsdatum.' using errcode='22023';
 end if;

 with roster as materialized (
  select * from private.hub_transport_overtime_roster(t)
 ), reports as materialized (
  select * from private.hub_transport_transpa_reports(t,week_start,through_date)
 ), daily as (
  select person_id,work_date,sum(minutes) minutes,
   count(*) filter(where report_status='submitted') pending_reports
  from reports where person_id is not null and minutes is not null
  group by person_id,work_date
 ), weekly as (
  select r.person_id,r.name,r.active,sum(d.minutes) minutes,
   sum(d.minutes)-reference_minutes difference_minutes,
   coalesce(sum(d.pending_reports),0) pending_reports,
   coalesce(jsonb_agg(jsonb_build_object('date',d.work_date,'minutes',d.minutes,'pending_reports',d.pending_reports)
    order by d.work_date) filter(where d.work_date is not null),'[]'::jsonb) days
  from roster r left join daily d using(person_id)
  group by r.person_id,r.name,r.active
  having r.active or count(d.work_date)>0
 )
 select jsonb_build_object(
  'week_start',week_start,'week_end',week_start+6,'through_date',through_date,
  'week_number',extract(week from week_start),'ongoing',week_start=current_week,
  'reference_minutes',reference_minutes,'latest_report_date',(select max(work_date) from reports where person_id is not null),'previous_week',week_start-7,
  'next_week',case when week_start<current_week then week_start+7 end,
  'unmatched_reports',(select count(*) from reports reporting where reporting.person_id is null),
  'people',coalesce((select jsonb_agg(to_jsonb(w) order by w.difference_minutes desc nulls last,w.name) from weekly w),'[]'::jsonb)
 ) into answer;
 return answer;
end
$$;

create function public.hub_transport_transpa_annual_hours(t uuid,p_year integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 today date := (now() at time zone 'Europe/Stockholm')::date;
 year_start date;
 through_date date;
 reference_minutes constant integer := 40*60;
 answer jsonb;
begin
 perform private.hub_transport_overtime_guard(t);
 if p_year is null or p_year not between 2000 and extract(year from today)::int then
  raise exception 'Ogiltigt kalenderår.' using errcode='22023';
 end if;
 year_start := make_date(p_year,1,1);
 through_date := least(make_date(p_year,12,31),today);

 with roster as materialized (
  select * from private.hub_transport_overtime_roster(t)
 ), reports as materialized (
  select * from private.hub_transport_transpa_reports(t,year_start,through_date)
 ), linked as materialized (
  select * from reports where person_id is not null and minutes is not null
 ), calendar_totals as (
  select person_id,sum(minutes) minutes,
   coalesce(sum(minutes) filter(where report_status='approved'),0) approved_minutes,
   count(distinct work_date) days
  from linked group by person_id
 ), month_totals as (
  select extract(month from work_date)::int as month_number,sum(minutes) minutes
  from linked group by 1
 ), weeks as (
  select person_id,date_trunc('week',work_date::timestamp)::date week_start,sum(minutes) minutes
  from linked group by 1,2
 ), full_weeks as (
  select * from weeks
  where week_start>=year_start and week_start+6<=through_date and week_start+6<today
 ), per_driver as (
  select person_id,count(*) weeks_with_time,
   count(*) filter(where minutes>reference_minutes) weeks_above,
   round(avg(minutes),2) average_minutes,
   sum(greatest(minutes-reference_minutes,0)) excess_minutes,
   max(minutes) peak_minutes
  from full_weeks group by person_id
 ), peaks as (
  select distinct on (person_id) person_id,week_start
  from full_weeks order by person_id,minutes desc,week_start desc
 ), people as (
  select r.person_id,r.name,r.active,c.minutes,c.approved_minutes,c.days,
   w.weeks_with_time,w.weeks_above,w.average_minutes,w.excess_minutes,w.peak_minutes,p.week_start peak_week
  from roster r join calendar_totals c using(person_id)
  left join per_driver w using(person_id)
  left join peaks p using(person_id)
 )
 select jsonb_build_object(
  'year',p_year,'through_date',through_date,'latest_report_date',(select max(work_date) from linked),
  'unmatched_reports',(select count(*) from reports where person_id is null),
  'people',coalesce((select jsonb_agg(to_jsonb(p) order by p.excess_minutes desc nulls last,p.minutes desc,p.name) from people p),'[]'::jsonb),
  'months',coalesce((select jsonb_agg(jsonb_build_object('month',m.month_number,'minutes',m.minutes) order by m.month_number) from month_totals m),'[]'::jsonb)
 ) into answer;
 return answer;
end
$$;
revoke all on function public.hub_transport_transpa_annual_hours(uuid,integer) from public,anon,authenticated;
grant execute on function public.hub_transport_transpa_annual_hours(uuid,integer) to authenticated;
notify pgrst,'reload schema';
