create function public.hub_transport_transpa_weekly_hours(t uuid,p_day date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 today date := (now() at time zone 'Europe/Stockholm')::date;
 current_week date := date_trunc('week',today::timestamp)::date;
 week_start date := coalesce(date_trunc('week',p_day::timestamp)::date,current_week-7);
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
 ), driver_keys as materialized (
  select p.connection_id,p.transpa_employee_id,
   public.hub_resolve_canonical_object_v1(t,p.humla_person_object_id) person_id
  from public.hub_transpa_persons p
  where p.tenant_id=t and p.profession_group='driver' and p.resolution_status='canonical'
   and p.humla_person_object_id is not null
 ), reports as materialized (
  select k.person_id,
   ((e.payload->>'startDateTime')::timestamptz at time zone 'Europe/Stockholm')::date work_date,
   nullif(e.payload->>'adjustedWorkTimeInMinutes','')::numeric minutes,
   e.payload->>'status' report_status
  from public.hub_transpa_entities e
  left join driver_keys k on k.connection_id=e.connection_id and k.transpa_employee_id=e.payload->>'employeeId'
  where e.tenant_id=t and e.entity_type='time_report'
   and (e.payload->>'startDateTime')::timestamptz >= (week_start::timestamp at time zone 'Europe/Stockholm')
   and (e.payload->>'startDateTime')::timestamptz < ((through_date+1)::timestamp at time zone 'Europe/Stockholm')
   and e.payload->>'status' in ('approved','submitted')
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
  'reference_minutes',reference_minutes,'previous_week',week_start-7,
  'next_week',case when week_start<current_week then week_start+7 end,
  'unmatched_reports',(select count(*) from reports reporting where reporting.person_id is null),
  'people',coalesce((select jsonb_agg(to_jsonb(w) order by w.difference_minutes desc nulls last,w.name) from weekly w),'[]'::jsonb)
 ) into answer;
 return answer;
end
$$;
revoke all on function public.hub_transport_transpa_weekly_hours(uuid,date) from public,anon,authenticated;
grant execute on function public.hub_transport_transpa_weekly_hours(uuid,date) to authenticated;
notify pgrst,'reload schema';
