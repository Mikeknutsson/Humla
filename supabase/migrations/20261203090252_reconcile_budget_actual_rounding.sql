create or replace function private.hub_budget_basis(
  p_tenant uuid, p_year integer, p_history integer[], p_closed date, p_exclude text[]
)
returns jsonb language sql stable set search_path = '' as $$
  with generation as materialized (
    select active_generation id, synced_at from private.hub_kpi_report_state where tenant_id = p_tenant
  ), published as materialized (
    select f.fact_id, f.occurred_on, f.fiscal_year, f.cost_center, f.unit_id, f.unit_name,
      f.business_group, f.kind, f.category, f.amount, f.source, f.account,
      case
        when f.account in ('4600','4630') or f.source = 'Internjustering' then 'internal'
        when f.kind = 'revenue' and private.hub_workify_customer_is_internal_v1(
          coalesce(f.original->>'Kundnamn', f.original#>>'{_humla_invoice,customer_name}')
        ) then 'internal'
        else 'external'
      end direction
    from private.hub_kpi_report_facts_v1 f join generation g on g.id = f.generation_id
    where f.tenant_id = p_tenant and f.cost_center in ('20','30') and f.kind in ('revenue','cost')
      and (f.fiscal_year = any(p_history) or (f.fiscal_year = p_year and f.occurred_on <= p_closed))
      and not coalesce(f.original->>'_humla_excluded_from_kpi'='true',false)
  ), identity as materialized (
    select k.identity_value, (array_agg(distinct k.object_id))[1] object_id
    from public.hub_identity_keys k join public.hub_objects o
      on o.tenant_id = k.tenant_id and o.id = k.object_id
    where k.tenant_id = p_tenant and k.object_type = 'EconomicUnit'
      and k.identity_type = 'kpi_unit_id' and k.confidence = 1
    group by k.identity_value having count(distinct k.object_id) = 1
  ), months as (
    select generate_series(make_date(p_year,9,1), make_date(p_year+1,8,1), interval '1 month')::date period
  ), unit_history as (
    select unit_id, case when count(distinct cost_center) = 1 then min(cost_center) end cost_center,
      case when count(distinct nullif(business_group,'')) = 1 then min(nullif(business_group,'')) end business_group
    from published where unit_id is not null group by unit_id
  ), unit_catalog as materialized (
    select m.period, u.id as unit_id, i.object_id, coalesce(v.payload->>'name',u.name) unit_name,
      h.cost_center, coalesce(g.name,h.business_group,'Ej klassificerat') business_group,
      coalesce(t.margin_percent,gt.margin_percent) margin_target
    from public.kpi_units u cross join months m
    left join identity i on i.identity_value = u.id::text
    left join unit_history h on h.unit_id = u.id
    left join private.hub_budget_unit_availability a on a.tenant_id=u.tenant_id and a.object_id=i.object_id
    left join lateral (
      select up.payload from public.kpi_unit_periods up
      where up.tenant_id = u.tenant_id and up.unit_id = u.id
        and up.valid_from < m.period + interval '1 month'
        and (up.valid_to is null or up.valid_to >= m.period)
      order by up.valid_from desc, up.created_at desc, up.id limit 1
    ) v on true
    left join public.kpi_business_groups g
      on g.tenant_id = u.tenant_id and g.id::text = v.payload->>'business_group_id'
    left join lateral (
      select ut.margin_percent from private.hub_transport_unit_targets_v2 ut
      where ut.tenant_id = u.tenant_id and ut.unit_id = u.id
        and ut.valid_from <= m.period and (ut.valid_to is null or ut.valid_to >= m.period)
      order by ut.valid_from desc limit 1
    ) t on true
    left join private.hub_transport_group_targets_v1 gt
      on gt.tenant_id = u.tenant_id and gt.business_group = coalesce(g.name,h.business_group)
    where u.tenant_id = p_tenant and u.enabled
      and u.valid_from < m.period + interval '1 month' and (u.valid_to is null or u.valid_to >= m.period)
      and coalesce((v.payload->>'enabled')::boolean,true)
      and (a.inactive_from is null or m.period<a.inactive_from)
  ), monthly_totals as (
    select date_trunc('month',f.occurred_on)::date period, f.fiscal_year, f.cost_center, f.unit_id,
      i.object_id, coalesce(nullif(f.unit_name,''),'Ej tilldelat') unit_name,
      coalesce(nullif(f.business_group,''),'Ej klassificerat') business_group, f.kind,
      coalesce(nullif(f.category,''),'unclassified') category, f.direction, count(*) rows,
      sum(f.amount) actual,
      coalesce(sum(f.amount) filter (where not f.fact_id = any(p_exclude)),0) normalized
    from published f left join identity i on i.identity_value = f.unit_id::text
    group by 1,2,3,4,5,6,7,8,9,10
  ), running_totals as (
    select m.*,sum(m.actual) over (
      partition by fiscal_year,cost_center,kind
      order by period,unit_id,object_id,unit_name,business_group,category,direction
      rows unbounded preceding
    ) cumulative_amount from monthly_totals m
  ), monthly as materialized (
    -- Carry fractional öre forward across lines so the sum of rounded rows
    -- equals the rounded source total in each fiscal year and cost center.
    select period,fiscal_year,cost_center,unit_id,object_id,unit_name,business_group,kind,category,direction,rows,
      round(cumulative_amount,2)-round(cumulative_amount-actual,2) actual, normalized
    from running_totals
  ), coverage as (
    select f.cost_center, date_trunc('month',f.occurred_on)::date period, f.kind, count(*) rows
    from published f group by 1,2,3
  ), candidates as (
    select fact_id, occurred_on, cost_center, unit_id, account, source, kind, amount,
      fact_id = any(p_exclude) excluded
    from published where account = '3974' or fact_id = any(p_exclude)
  )
  select jsonb_build_object(
    'generation',(select id from generation), 'synced_at',(select synced_at from generation),
    'history_years',p_history, 'closed_through',p_closed,
    'units',coalesce((select jsonb_agg(to_jsonb(u) order by period, unit_id) from unit_catalog u),'[]'),
    'monthly',coalesce((select jsonb_agg(to_jsonb(m) order by period, cost_center, unit_id, kind, category, direction) from monthly m),'[]'),
    'coverage',coalesce((select jsonb_agg(to_jsonb(c) order by period, cost_center, kind) from coverage c),'[]'),
    'one_offs',coalesce((select jsonb_agg(to_jsonb(c) order by occurred_on,fact_id) from candidates c),'[]')
  );
$$;

