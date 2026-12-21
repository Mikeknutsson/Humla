CREATE OR REPLACE FUNCTION public.hub_kpi_management_report_v1(p_tenant_id uuid, p_from date, p_to date, p_cost_center text DEFAULT '30'::text, p_filters jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
 SET statement_timeout TO '65s'
 SET work_mem TO '24MB'
AS $function$
declare fy int;last_month int;months int[];ytd_months int[];base jsonb;selected jsonb;ytd jsonb;scope jsonb;end_scope jsonb;metrics jsonb;start_month date;
begin
 if auth.uid()is null or not public.hub_has_permission(p_tenant_id,'kpi.read')then raise exception 'KPI access required'using errcode='42501';end if;
 if p_from is null or p_to is null or p_from>p_to then raise exception 'Invalid report period'using errcode='22023';end if;
 fy:=extract(year from p_from)::int-case when extract(month from p_from)<9 then 1 else 0 end;
 if fy not between 2001 and 2100 or p_to>make_date(fy+1,8,31)then raise exception 'Period must fit one fiscal year'using errcode='22023';end if;
 if p_filters is null or jsonb_typeof(p_filters)<>'object'or length(p_filters::text)>2000 or exists(select 1 from jsonb_object_keys(p_filters)k where k not in('group','unit','vehicle','project'))then raise exception 'Unsupported management filter'using errcode='22023';end if;
 if p_cost_center is null or p_cost_center !~ '^(10|20|30|40|50|60|90)(,(10|20|30|40|50|60|90))*$'then raise exception 'Invalid cost center'using errcode='22023';end if;
 select array_agg(extract(month from d)::int order by d)into months from generate_series(date_trunc('month',p_from),date_trunc('month',p_to),interval '1 month')d;
 select array_agg(extract(month from d)::int order by d)into ytd_months from generate_series(make_date(fy,9,1)::timestamp,date_trunc('month',p_to),interval '1 month')d;
 last_month:=extract(month from p_to)::int;start_month:=date_trunc('month',p_to)::date;
 -- YTD has its own lower bound. A custom start date must never truncate YTD.
 end_scope:=p_filters||jsonb_build_object('date_to',p_to);
 base:=public.hub_kpi_monthly_transport_report_v1(p_tenant_id,fy,last_month,p_cost_center,end_scope);
 scope:=p_filters||jsonb_build_object('cost_center',p_cost_center,'date_from',p_from,'date_to',p_to);
 ytd:=base->'ytd';
 ytd:=ytd||jsonb_build_object('accounting_basis',private.hub_kpi_management_accounting_basis_v1(
  p_tenant_id,fy,ytd_months,p_filters||jsonb_build_object('cost_center',p_cost_center,'date_from',make_date(fy,9,1),'date_to',p_to),ytd));
 if p_from=make_date(fy,9,1) then
  -- With the fiscal-year start as the lower bound, both sections use identical facts and filters.
  selected:=ytd;
 else
  selected:=case when p_from=start_month then base->'month'
   else private.hub_kpi_transport_period_report_v1(p_tenant_id,fy,months,scope) end;
  selected:=selected||jsonb_build_object('accounting_basis',
   private.hub_kpi_management_accounting_basis_v1(p_tenant_id,fy,months,scope,selected));
 end if;
 -- Keep the operating model explicit; these are not verified booked sales.
 select jsonb_agg(case when m->>'key'='revenue'then m||jsonb_build_object('label','Registrerade intäkter – Humla')when m->>'key'='result'then m||jsonb_build_object('label','Resultat – Humlas modell')else m end order by ord)into metrics from jsonb_array_elements(selected->'metrics')with ordinality a(m,ord);
 selected:=jsonb_set(selected,'{metrics}',metrics);
 select jsonb_agg(case when m->>'key'='revenue'then m||jsonb_build_object('label','Registrerade intäkter – Humla')when m->>'key'='result'then m||jsonb_build_object('label','Resultat – Humlas modell')else m end order by ord)into metrics from jsonb_array_elements(ytd->'metrics')with ordinality a(m,ord);
 ytd:=jsonb_set(ytd,'{metrics}',metrics);
 return base||jsonb_build_object('title','Månadsrapport till ledningsgruppen','period',(base->'period')||jsonb_build_object('from',p_from,'to',p_to,'months',months,'ytd_months',ytd_months),'scope',scope,'month',selected,'ytd',ytd,'invoicing_rule',case when selected#>>'{accounting_basis,status}'='fortnox_source_missing'then 'Humlas operativa rapport. Bokföringsunderlag saknas för exakt detta urval.'else 'Humlas operativa rapport jämförd med uppladdad bokföringsrapport för samma datum och avdelningar. Differenser ändrar inte ekonomiska transaktioner.'end);
end $function$;
notify pgrst, 'reload schema';
