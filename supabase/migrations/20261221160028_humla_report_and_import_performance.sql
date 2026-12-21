-- Add lookup paths without modifying financial facts, original uploads, or report history.
set local lock_timeout = '2s';

create index if not exists kpi_import_rows_review_period_idx
 on public.kpi_import_rows (tenant_id, occurred_on, id) where not is_valid;

create index if not exists kpi_import_rows_workify_order_exact_idx
 on public.kpi_import_rows (tenant_id, (source_data->>'Ordernummer')) where data_kind = 'revenue';

create index if not exists hub_weighing_events_outbound_period_idx
 on public.hub_weighing_events (tenant_id, occurred_at)
 where direction = 'out' and measurement_status is distinct from 'void' and net_weight_kg > 0;

create index if not exists hub_kpi_prepared_facts_center_period_idx
 on private.hub_kpi_prepared_facts (generation_id, fiscal_year, cost_center, occurred_on);

-- Keep a bounded per-RPC budget for reports that otherwise inherit the short reader timeout.
alter function public.hub_foreman_comparison_v1(uuid,date,date,uuid,integer[])
 set statement_timeout = '30s';
alter function public.hub_next_machine_followup_v2(uuid,uuid,jsonb,date,date,uuid,text,text,integer[])
 set statement_timeout = '30s';
alter function public.hub_sortergard_delivery_check(uuid) set statement_timeout = '30s';
alter function public.hub_sortergard_report(uuid,integer,text,jsonb) set statement_timeout = '30s';
alter function public.hub_kpi_cost_center_dashboard_v1(uuid,date,date,text) set statement_timeout = '45s';
alter function public.hub_kpi_resolve_workify_import_v1(uuid,uuid) set statement_timeout = '30s';
