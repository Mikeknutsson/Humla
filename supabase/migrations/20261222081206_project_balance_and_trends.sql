-- Reuse the reconciled project report evidence for the balance and daily trend.
-- The overview continues to use the same totals and receives no project trend payload.
do $migration$
declare
 definition text := pg_get_functiondef('private.hub_kpi_project_report_v5(uuid,date,date,text,text,uuid,integer,text,text[],integer[])'::regprocedure);
 cte_anchor text := ' ), details as(';
 payload_anchor text := '  ''summary'',(select to_jsonb(t) from totals t),';
begin
 if strpos(definition, cte_anchor)=0 or strpos(definition, payload_anchor)=0 then
  raise exception 'Unexpected project finance report definition';
 end if;
 definition := replace(definition, cte_anchor, $body$
 ), project_daily as (
  select coalesce(private.hub_project_activity_scope_v1(raw.source_data->>'AO/ÄTA'),'unknown') task_scope,
   e.date,count(*) rows,
   coalesce(sum(e.amount) filter(where e.kind='revenue'),0) revenue,
   coalesce(sum(e.amount) filter(where e.kind='cost'),0) cost
  from evidence e
  left join public.kpi_import_rows raw on raw.tenant_id=p_tenant_id
   and raw.id=case when e.source='NeXT' then e.id::uuid end
  where p_project is not null
  group by 1,2
 ), project_cumulative as (
  select case when grouping(task_scope)=1 then 'all' else task_scope end task_scope,date,
   sum(sum(rows)) over cumulative rows,
   sum(sum(revenue)) over cumulative revenue,
   sum(sum(cost)) over cumulative cost
  from project_daily
  group by grouping sets ((date),(task_scope,date))
  window cumulative as (partition by grouping(task_scope),task_scope order by date)
 ), project_trends as (
  select task_scope,jsonb_agg(jsonb_build_object(
   'date',date,'rows',rows,'revenue',round(revenue,2),'cost',round(cost,2),'result',round(revenue-cost,2),
   'margin_percent',case when revenue>0 then round(100*(revenue-cost)/revenue,2) end,
   'target_result',null,'target_margin_percent',null,'deviation_amount',null,'missing_targets',0
  ) order by date) points
  from project_cumulative group by task_scope
 ), details as($body$);
 definition := replace(definition, payload_anchor, $payload$
  'balance_trends',case when p_project is not null then
   coalesce((select jsonb_object_agg(task_scope,points) from project_trends),'{}'::jsonb) end,
  'summary',(select to_jsonb(t) from totals t),$payload$);
 execute definition;
end
$migration$;

-- Aggregate registered quantities before pagination so even large projects show complete activity curves.
do $migration$
declare
 definition text := pg_get_functiondef('private.hub_project_activity_report_v1(uuid,text,date,date)'::regprocedure);
 cte_anchor text := ' ), scope_counts as (';
 payload_anchor text := '  ''labor_standard_cost'',';
begin
 if strpos(definition, cte_anchor)=0 or strpos(definition, payload_anchor)=0 then
  raise exception 'Unexpected project activity report definition';
 end if;
 definition := replace(definition, cte_anchor, $body$
 ), weekly_activity as (
  select source,task_scope,date_trunc('week',entry_date::timestamp)::date week,code,article,unit,sum(quantity) quantity
  from (
   select 'workify' source,task_scope,date entry_date,code,article,unit,quantity from wf where performed
   union all select 'next',task_scope,date,code,article,unit,quantity from nr
   union all select 'time',task_scope,date,code,article,unit,quantity from tr
  ) entries
  where entry_date is not null and quantity is not null and nullif(unit,'') is not null
  group by 1,2,3,4,5,6
 ), scope_counts as ($body$);
 definition := replace(definition, payload_anchor, $payload$
  'weekly_activity',coalesce((select jsonb_agg(to_jsonb(a) order by week,source,task_scope,code,article,unit) from weekly_activity a),'[]'::jsonb),
  'labor_standard_cost',$payload$);
 execute definition;
end
$migration$;
