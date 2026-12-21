-- Apply verified net amounts after verifying Workify source totals, before KPI publication.
do $migration$
declare
 definition text:=pg_get_functiondef('private.hub_kpi_run_report_jobs_v1()'::regprocedure);
 anchor text:='perform private.hub_apply_stena_priority_v1(job.tenant_id,generation);';
 hook text:=$hook$perform private.hub_apply_partner_settlements_v1(job.tenant_id,generation);
 update private.hub_kpi_prepared_display_facts d set amount=f.amount,original=f.display_original
 from private.hub_kpi_prepared_facts f where d.generation_id=generation and d.tenant_id=job.tenant_id
 and f.generation_id=d.generation_id and f.tenant_id=d.tenant_id and f.fact_id=d.fact_id and f.original?'_humla_partner_settlement';$hook$;
begin
 if position(hook in definition)>0 then return;end if;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then
  raise exception 'Could not identify the prepared financial projection step';
 end if;
 execute replace(definition,anchor,anchor||E'\n '||hook);
end $migration$;
