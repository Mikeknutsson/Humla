-- These report RPCs spill their working sets to temporary files at the default 4 MB.
-- Scope memory to these calls instead of changing the database default.
alter function public.hub_foreman_comparison_v1(uuid,date,date,uuid,integer[])
 set work_mem = '24MB';
alter function public.hub_kpi_management_report_v1(uuid,date,date,text,jsonb)
 set work_mem = '24MB';
alter function public.hub_kpi_overview_months_v1(uuid,integer,integer[],text,jsonb)
 set work_mem = '16MB';
alter function public.hub_sortergard_delivery_check(uuid)
 set work_mem = '16MB';
