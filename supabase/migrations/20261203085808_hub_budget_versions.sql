-- Budget snapshots consume the published KPI generation. They never update KPI facts.
create table private.hub_budget_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.hub_tenants(id),
  fiscal_year integer not null check (fiscal_year between 2026 and 2100),
  version integer not null check (version > 0),
  name text not null check (length(btrim(name)) between 1 and 100),
  kind text not null check (kind in ('reference','working','approved','scenario','forecast')),
  source_version uuid,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  approved_at timestamptz,
  approved_by uuid,
  revision integer not null default 1,
  budget jsonb not null,
  basis jsonb not null,
  unique (tenant_id, fiscal_year, version),
  unique (tenant_id, id),
  foreign key (tenant_id, source_version) references private.hub_budget_versions (tenant_id, id)
);

create table private.hub_budget_changes (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  version_id uuid not null,
  revision integer not null,
  changed_at timestamptz not null default now(),
  changed_by uuid not null,
  action text not null,
  details jsonb not null,
  foreign key (tenant_id, version_id) references private.hub_budget_versions (tenant_id, id),
  unique (version_id, revision)
);

alter table private.hub_budget_versions enable row level security;
alter table private.hub_budget_changes enable row level security;
revoke all on private.hub_budget_versions, private.hub_budget_changes from public, anon, authenticated;

create table private.hub_budget_unit_availability (
  tenant_id uuid not null references public.hub_tenants(id),
  object_id uuid not null references public.hub_objects(id),
  inactive_from date not null,
  reason text not null,
  primary key (tenant_id,object_id)
);
alter table private.hub_budget_unit_availability enable row level security;
revoke all on private.hub_budget_unit_availability from public, anon, authenticated;

-- Confirmed sale. Keep the existing KPI assignment active for historical reports.
insert into private.hub_budget_unit_availability(tenant_id,object_id,inactive_from,reason)
select o.tenant_id,o.id,date '2026-09-01','Sålt fordon enligt budgetförutsättning 2026/27'
from public.hub_objects o
where o.tenant_id='944597b6-9c46-4bef-998d-f19e23c4245b'
  and o.id='03e2de39-afbc-4dbe-b190-8e279b45765e' and o.object_type='EconomicUnit';

create function private.hub_budget_basis(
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
  ), monthly as materialized (
    select date_trunc('month',f.occurred_on)::date period, f.fiscal_year, f.cost_center, f.unit_id,
      i.object_id, coalesce(nullif(f.unit_name,''),'Ej tilldelat') unit_name,
      coalesce(nullif(f.business_group,''),'Ej klassificerat') business_group, f.kind,
      coalesce(nullif(f.category,''),'unclassified') category, f.direction, count(*) rows,
      round(sum(f.amount),2) actual,
      round(coalesce(sum(f.amount) filter (where not f.fact_id = any(p_exclude)),0),2) normalized
    from published f left join identity i on i.identity_value = f.unit_id::text
    group by 1,2,3,4,5,6,7,8,9,10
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

create function private.hub_budget_generate(p_basis jsonb, p_year integer)
returns jsonb language sql immutable set search_path = '' as $$
  with units as (
    select * from jsonb_to_recordset(p_basis->'units') as u(period date, unit_id uuid, object_id uuid,
      unit_name text, business_group text, cost_center text, margin_target numeric)
  ), history as materialized (
    select * from jsonb_to_recordset(p_basis->'monthly') as h(period date, fiscal_year int, cost_center text,
      unit_id uuid, object_id uuid, unit_name text, business_group text, kind text, category text,
      direction text, normalized numeric)
  ), coverage as (
    select * from jsonb_to_recordset(p_basis->'coverage') as c(period date, cost_center text, kind text)
  ), month_counts as (
    select cost_center, kind, extract(month from period) month_number, count(*) periods
    from coverage group by 1,2,3
  ), profiles as materialized (
    select object_id, cost_center, kind, category, direction, extract(month from period) month_number,
      sum(normalized) normalized, sum(normalized) filter(where fiscal_year < p_year) historical
    from history where object_id is not null group by 1,2,3,4,5,6
  ), annual as (
    select object_id,cost_center,kind,category,direction,count(*) filter(where historical is not null) historical_months,
      sum(coalesce(historical,0)) historical
    from profiles group by 1,2,3,4,5
  ), coverage_years as (
    select c.cost_center,c.kind,count(distinct extract(year from c.period - interval '8 months')) years
    from jsonb_to_recordset(p_basis->'coverage') c(cost_center text,period date,kind text)
    where c.period < make_date(p_year,9,1) group by 1,2
  ), group_weights as (
    select cost_center,business_group,direction,extract(month from period) month_number,
      greatest(0,sum(normalized)) weight
    from history where kind='revenue' group by 1,2,3,4
  ), group_profiles as (
    select *, sum(weight) over(partition by cost_center,business_group,direction) total from group_weights
  ), active as (
    select u.period, u.object_id, u.unit_name, u.business_group, u.cost_center, u.margin_target,
     a.kind, a.category, a.direction,
     case
       when a.kind='cost' and a.category in ('fixed','depreciation') then
         round(a.historical / (12*cy.years),2)
       when a.kind='revenue' and a.historical_months between 1 and 7 and gp.total>0 then
         round(a.historical / cy.years * gp.weight/gp.total,2)
       when a.kind='revenue' and a.historical_months between 1 and 7 then
         round(a.historical / (12*cy.years),2)
       else round(h.normalized / mc.periods,2)
     end amount,
     case
       when a.kind='cost' and a.category in ('fixed','depreciation') then 'even'
       when a.kind='revenue' and a.historical_months between 1 and 7 and gp.total>0 then 'group'
       when a.kind='revenue' and a.historical_months between 1 and 7 then 'even'
       else 'unit'
     end factor_source
    from units u
    join annual a on a.object_id=u.object_id and a.cost_center=u.cost_center and a.historical_months>0
    join coverage_years cy on cy.cost_center=a.cost_center and cy.kind=a.kind
    left join profiles h on h.object_id=a.object_id and h.cost_center=a.cost_center and h.kind=a.kind
      and h.category=a.category and h.direction=a.direction and h.month_number=extract(month from u.period)
    left join month_counts mc on mc.cost_center=a.cost_center and mc.kind=a.kind
      and mc.month_number=extract(month from u.period)
    left join group_profiles gp on a.kind='revenue' and gp.cost_center=a.cost_center
      and gp.business_group=u.business_group and gp.direction=a.direction
      and gp.month_number=extract(month from u.period)
  ), unassigned as (
    select make_date(p_year + case when mc.month_number < 9 then 1 else 0 end,mc.month_number::int,1) period,
      null::uuid object_id, 'Historik utan säker enhetskoppling'::text unit_name, h.business_group,
      h.cost_center, null::numeric margin_target, h.kind, h.category, h.direction, round(sum(h.normalized)/mc.periods,2) amount, 'unassigned'::text factor_source
    from history h join month_counts mc on mc.cost_center = h.cost_center and mc.kind = h.kind
      and mc.month_number = extract(month from h.period)
    where h.object_id is null
    group by 1,h.business_group,h.cost_center,h.kind,h.category,h.direction,mc.periods
  ), lines as (
    select * from active where amount is not null union all select * from unassigned
  ), numbered as (
    select row_number() over(order by period,cost_center,business_group,object_id,kind,category,direction) id, *
    from lines
  )
  select coalesce(jsonb_agg(to_jsonb(n) order by id),'[]') from numbered n;
$$;

create function private.hub_budget_action(p_tenant uuid, p_action text, p_input jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  selected private.hub_budget_versions;
  previous private.hub_budget_versions;
  payload jsonb;
  basis jsonb;
  history integer[];
  exclusions text[];
  closed_through date;
  fiscal integer;
  title text;
  variant text;
  row_id bigint;
  amount numeric;
  old_line jsonb;
  revision integer;
  scope_key text;
  scope_value text;
  category_filter text;
  percentage numeric;
  target numeric;
  locked uuid[];
  remainder numeric;
begin
  if actor is null or not exists (
    select 1 from public.hub_tenant_members
    where tenant_id = p_tenant and user_id = actor and status = 'active'
  ) or not coalesce(public.hub_has_permission(p_tenant,'kpi.manage'),false) then
    raise exception using errcode = '42501', message = 'Budgetbehörighet krävs.';
  end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object' or length(p_input::text) > 80000 then
    raise exception using errcode = '22023', message = 'Ogiltiga budgetuppgifter.';
  end if;
  if p_action = 'candidates' then
    return coalesce((select jsonb_agg(jsonb_build_object('fact_id',f.fact_id,'occurred_on',f.occurred_on,
       'cost_center',f.cost_center,'account',f.account,'source',f.source,'amount',f.amount,'excluded',false)
       order by f.occurred_on,f.fact_id)
       from private.hub_kpi_report_facts_v1 f join private.hub_kpi_report_state s
       on s.tenant_id=f.tenant_id and s.active_generation=f.generation_id
       where f.tenant_id=p_tenant and f.account='3974' and f.cost_center in ('20','30')
       and f.occurred_on between date '2024-09-01' and date '2026-10-31'),'[]');
  end if;
  if p_action = 'list' then
    return coalesce((select jsonb_agg(to_jsonb(v)-'budget'-'basis'-'tenant_id' order by v.fiscal_year desc,v.version desc)
      from private.hub_budget_versions v where v.tenant_id = p_tenant),'[]');
  end if;
  if p_action in ('get','copy','edit','approve','allocate','assumption','investment','forecast','manual') then
    select * into previous from private.hub_budget_versions
      where tenant_id = p_tenant and id = (p_input->>'id')::uuid;
    if found and p_action <> 'get' then
      select * into previous from private.hub_budget_versions
        where tenant_id = p_tenant and id = previous.id for update;
    end if;
    if not found then
      raise exception using errcode = '22023', message = 'Budgetversionen finns inte.';
    end if;
  end if;
  if p_action = 'get' then
    return to_jsonb(previous)-'tenant_id' || jsonb_build_object('changes',
      coalesce((select jsonb_agg(to_jsonb(c)-'tenant_id'-'version_id' order by c.revision)
        from private.hub_budget_changes c where c.tenant_id=p_tenant and c.version_id=previous.id),'[]'));
  end if;

  if p_action in ('generate','copy','forecast') then
    title := nullif(btrim(p_input->>'name'),'');
    if title is null or length(title)>100 then
      raise exception using errcode = '22023', message = 'Ange ett namn med högst 100 tecken.';
    end if;
    if p_action = 'generate' then
      fiscal := coalesce((p_input->>'year')::int,2026);
      if fiscal <> 2026 then
        raise exception using errcode = '22023', message = 'Referensperioden är avgränsad till verksamhetsår 2026/27.';
      end if;
      history := array(select distinct value::int from jsonb_array_elements_text(coalesce(p_input->'history','[2024,2025]')) order by 1);
      if cardinality(history) = 0 or not history <@ array[2024,2025] then
        raise exception using errcode = '22023', message = 'Välj minst ett historiskt jämförelseår.';
      end if;
      closed_through := date '2026-10-31';
      exclusions := array(select distinct value from jsonb_array_elements_text(coalesce(p_input->'exclude','[]')) order by 1);
      basis := private.hub_budget_basis(p_tenant,fiscal,history,closed_through,exclusions);
      if basis->>'generation' is null or jsonb_array_length(basis->'monthly')=0 then
        raise exception using errcode = '22023', message = 'Publicerat KPI-underlag saknas.';
      end if;
      payload := private.hub_budget_generate(basis,fiscal);
      variant := 'reference';
    else
      fiscal := previous.fiscal_year;
      basis := previous.basis;
      payload := previous.budget;
      variant := p_input->>'kind';
      if p_action = 'copy' and coalesce(variant,'') not in ('working','scenario') then
        raise exception using errcode = '22023', message = 'Välj arbetsbudget eller scenario.';
      end if;
      if p_action = 'forecast' then
        if previous.kind <> 'approved' then
          raise exception using errcode = '22023', message = 'Välj en fastställd budget som grund för prognosen.';
        end if;
        variant := 'forecast';
        closed_through := (basis->>'closed_through')::date;
        closed_through := coalesce(nullif(p_input->>'closed_through','')::date,(previous.basis->>'closed_through')::date);
        if closed_through < (previous.basis->>'closed_through')::date
          or closed_through >= date_trunc('month',current_timestamp at time zone 'Europe/Stockholm')::date
          or closed_through > make_date(fiscal+1,8,31)
          or closed_through <> (date_trunc('month',closed_through)+interval '1 month - 1 day')::date
          or (closed_through>(previous.basis->>'closed_through')::date and nullif(btrim(p_input->>'note'),'') is null) then
          raise exception using errcode = '22023', message = 'Välj ett bokfört månadsslut och ange en motivering för en ny stängd månad.';
        end if;
        basis := private.hub_budget_basis(p_tenant,fiscal,array[fiscal-1],closed_through,array[]::text[]);
        if exists (
          select 1 from generate_series(make_date(fiscal,9,1),closed_through,interval '1 month') m(period)
          cross join (values('20'),('30')) centers(code) cross join (values('revenue'),('cost')) kinds(kind)
          where not exists(
            select 1 from jsonb_to_recordset(basis->'coverage') c(period date,cost_center text,kind text)
            where c.period=m.period::date and c.cost_center=centers.code and c.kind=kinds.kind
          )
        ) then
          raise exception using errcode = '22023', message = 'Utfallet saknar publicerat underlag för minst ett kostnadsställe i stängda månader.';
        end if;
        with forecast as (
          select row.value-'id' line from jsonb_array_elements(payload) row
          where (row.value->>'period')::date > closed_through
          union all
          select m - 'rows' - 'actual' - 'normalized' - 'unit_id' - 'fiscal_year' ||
            jsonb_build_object('amount',m->'actual','actual',true)
          from jsonb_array_elements(basis->'monthly') r(m)
          where (m->>'period')::date between make_date(fiscal,9,1) and closed_through
        ), numbered as (
          select line || jsonb_build_object('id',row_number() over(order by line->>'period',line::text)) line from forecast
        )
        select coalesce(jsonb_agg(line order by (line->>'id')::int),'[]') into payload from numbered;
      end if;
    end if;
    perform pg_advisory_xact_lock(hashtextextended(p_tenant::text||':'||fiscal::text,0));
    insert into private.hub_budget_versions(tenant_id,fiscal_year,version,name,kind,source_version,created_by,budget,basis)
    values(p_tenant,fiscal,coalesce((select max(v.version) from private.hub_budget_versions v
      where v.tenant_id=p_tenant and v.fiscal_year=fiscal),0)+1,title,variant,previous.id,actor,payload,basis)
    returning * into selected;
    insert into private.hub_budget_changes(tenant_id,version_id,revision,changed_by,action,details)
      values(p_tenant,selected.id,1,actor,p_action,p_input);
    return jsonb_build_object('id',selected.id);
  end if;

  if p_action not in ('edit','approve','allocate','assumption','investment','manual') then
    raise exception using errcode = '22023', message = 'Okänd budgetåtgärd.';
  end if;
  if previous.kind not in ('working','scenario') or (p_action='approve' and previous.kind<>'working') then
    raise exception using errcode = '22023', message = 'Versionen är skrivskyddad. Skapa en arbetsbudget för att ändra.';
  end if;
  revision := (p_input->>'revision')::int;
  if revision is distinct from previous.revision then
    raise exception using errcode = '40001', message = 'Budgeten har uppdaterats. Ladda om och försök igen.';
  end if;
  payload := previous.budget;
  if p_action = 'edit' then
    row_id := (p_input->>'line')::bigint;
    amount := (p_input->>'amount')::numeric;
    if amount is null or not abs(amount) <= 1000000000 or amount <> round(amount,2) then
      raise exception using errcode = '22023', message = 'Ange ett giltigt belopp med högst två decimaler.';
    end if;
    select r into old_line from jsonb_array_elements(payload) r where (r->>'id')::bigint=row_id;
    if not found then
      raise exception using errcode = '22023', message = 'Budgetposten finns inte.';
    end if;
    select jsonb_agg(case when (r->>'id')::bigint=row_id then r||jsonb_build_object('amount',amount) else r end order by ord)
      into payload from jsonb_array_elements(payload) with ordinality as x(r,ord);
    p_input := p_input || jsonb_build_object('previous_amount',old_line->'amount');
  elsif p_action = 'allocate' then
    scope_value := p_input->>'center';
    target := round((p_input->>'target')::numeric,2);
    locked := array(select value::uuid from jsonb_array_elements_text(coalesce(p_input->'locked','[]')));
    if coalesce(scope_value,'') not in ('20','30') or target is null or not target between 0 and 1000000000 then
      raise exception using errcode = '22023', message = 'Välj kostnadsställe och ange ett giltigt omsättningsmål.';
    end if;
    with lines as (
      select r, ord, (r->>'amount')::numeric as a,
        coalesce(r->>'object_id' is not null and not (r->>'object_id')::uuid = any(locked)
        and (r->>'amount')::numeric > 0,false) and r->>'kind'='revenue' and r->>'cost_center'=scope_value as eligible
      from jsonb_array_elements(payload) with ordinality x(r,ord)
    ), totals as (
      select coalesce(sum(a) filter(where eligible),0) weight,
        greatest(target-coalesce(sum(a) filter(where not eligible and r->>'kind'='revenue'
          and r->>'cost_center'=scope_value),0),0) distributable from lines
    ), amounts as (
      select *, sum(a) filter(where eligible) over(order by ord) cumulative from lines
    )
    select coalesce(jsonb_agg(case when eligible and weight>0 then r||jsonb_build_object('amount',
      round(distributable*cumulative/weight,2)-round(distributable*(cumulative-a)/weight,2)) else r end order by ord),'[]')
    into payload from amounts cross join totals;
    select target-coalesce(sum((r->>'amount')::numeric),0) into remainder from jsonb_array_elements(payload) r
      where r->>'kind'='revenue' and r->>'cost_center'=scope_value;
    p_input := p_input||jsonb_build_object('unallocated',remainder);
  elsif p_action = 'assumption' then
    scope_key := p_input->>'scope';
    scope_value := p_input->>'value';
    if scope_key <> 'all' and (scope_value is null or not exists(
      select 1 from jsonb_array_elements(payload) r where r->>scope_key=scope_value
    )) then
      raise exception using errcode = '22023', message = 'Urvalet matchar inga budgetposter.';
    end if;
    category_filter := p_input->>'category';
    percentage := (p_input->>'percent')::numeric;
    if coalesce(scope_key,'') not in ('all','cost_center','business_group','object_id')
      or coalesce(category_filter,'') not in ('revenue','personnel','fuel','service_repair','fixed','depreciation','management','overhead','material','tipp_deponi','hired','other')
      or percentage is null or not percentage between -100 and 1000 then
      raise exception using errcode = '22023', message = 'Ange kategori, omfattning och giltig procentuell förändring.';
    end if;
    with lines as (
      select r,ord,(r->>'amount')::numeric old_amount,
        (scope_key='all' or r->>scope_key=scope_value)
        and (case when category_filter='revenue' then r->>'kind'='revenue'
          else r->>'kind'='cost' and r->>'category'=category_filter end) affected
      from jsonb_array_elements(payload) with ordinality x(r,ord)
    ), changes as (
      select *, case when affected then round(old_amount*(1+percentage/100),2) else old_amount end changed from lines
    )
    select coalesce(jsonb_agg(r||jsonb_build_object('amount',changed) order by ord),'[]'),
      coalesce(sum((changed-old_amount)*case when r->>'kind'='revenue' then 1 else -1 end),0)
    into payload,remainder from changes;
    p_input := p_input||jsonb_build_object('result_effect',remainder);
  elsif p_action in ('investment','manual') then
    amount := (p_input->>'amount')::numeric;
    category_filter := p_input->>'category';
    scope_value := nullif(btrim(p_input->>'note'),'');
    if amount is null or not abs(amount) <= 1000000000 or amount <> round(amount,2) or scope_value is null
      or length(scope_value)>200 or coalesce(p_input->>'direction','') not in ('internal','external')
      or coalesce(p_input->>'kind','') not in ('revenue','cost')
      or coalesce(category_filter,'') not in ('transport','material','tipp_deponi','depreciation','fixed','service_repair','other','personnel','hired','management','fuel','overhead')
      or (p_action='investment' and (p_input->>'kind'<>'cost' or category_filter not in ('depreciation','fixed','service_repair','other'))) then
      raise exception using errcode = '22023', message = 'Ange en giltig investeringspost och en beskrivning.';
    end if;
    select u into old_line from jsonb_array_elements(previous.basis->'units') u
    where u->>'period'=p_input->>'period' and u->>'object_id'=p_input->>'object_id'
      and u->>'cost_center' in ('20','30') limit 1;
    if not found then
      raise exception using errcode = '22023', message = 'Enheten saknar giltig kostnadsställekoppling för den månaden.';
    end if;
    select coalesce(max((r->>'id')::bigint),0)+1 into row_id from jsonb_array_elements(payload) r;
    payload := payload||jsonb_build_array(old_line-'unit_id'||jsonb_build_object('id',row_id,'kind','cost',
      'category',category_filter,'direction','external','amount',amount,'note',scope_value));
  end if;
  update private.hub_budget_versions v set budget=payload,revision=v.revision+1,
    kind=case when p_action='approve' then 'approved' else v.kind end,
    approved_at=case when p_action='approve' then now() else null end,
    approved_by=case when p_action='approve' then actor else null end
  where tenant_id=p_tenant and id=previous.id returning * into selected;
  insert into private.hub_budget_changes(tenant_id,version_id,revision,changed_by,action,details)
    values(p_tenant,selected.id,selected.revision,actor,p_action,p_input);
  return jsonb_build_object('id',selected.id,'unallocated',case when p_action='allocate' then remainder end,
    'result_effect',case when p_action='assumption' then remainder end);
end;
$$;

revoke all on function private.hub_budget_basis(uuid,integer,integer[],date,text[]),
  private.hub_budget_generate(jsonb,integer), private.hub_budget_action(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function private.hub_budget_action(uuid,text,jsonb) to authenticated;

create function public.hub_budget_action_v1(p_tenant uuid, p_action text, p_input jsonb default '{}')
returns jsonb language sql security invoker set search_path = '' as $$
  select private.hub_budget_action(p_tenant,p_action,p_input);
$$;
revoke all on function public.hub_budget_action_v1(uuid,text,jsonb) from public, anon;
grant execute on function public.hub_budget_action_v1(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';

create function private.hub_foreman_budget(p_tenant uuid,p_year integer,p_from date,p_to date,p_user uuid,p_months integer[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  role_name text;
  allowed_centers text[];
  chosen private.hub_budget_versions;
  forecast private.hub_budget_versions;
  closed date;
  output jsonb;
begin
  select m.role into role_name from public.hub_tenant_members m
    where m.tenant_id=p_tenant and m.user_id=actor and m.status='active';
  if actor is null or coalesce(role_name,'') not in ('owner','supervisor') or p_user is null
    or (p_user<>actor and role_name<>'owner') or not exists(
      select 1 from public.hub_tenant_members m where m.tenant_id=p_tenant and m.user_id=p_user
      and m.status='active' and m.role in ('owner','supervisor')
    ) then
    raise exception using errcode='42501',message='Arbetsledarbehörighet krävs.';
  end if;
  if p_year is null or p_year not between 2026 and 2100 or p_from is null or p_to is null
    or p_from>p_to or p_from<make_date(p_year,9,1) or p_to>make_date(p_year+1,8,31) then
    return null;
  end if;
  select * into chosen from private.hub_budget_versions
    where tenant_id=p_tenant and fiscal_year=p_year and kind='approved' order by version desc limit 1;
  if not found then return null; end if;
  select * into forecast from private.hub_budget_versions
    where tenant_id=p_tenant and source_version=chosen.id and kind='forecast' order by version desc limit 1;
  select p.cost_centers into allowed_centers from private.hub_foreman_access_plans p
    where p.tenant_id=p_tenant and p.auth_user_id=p_user and p.status='active';
  closed := (coalesce(forecast.basis,chosen.basis)->>'closed_through')::date;
  with identities as (
    select k.object_id,(array_agg(distinct k.identity_value))[1]::uuid unit_id
    from public.hub_identity_keys k join public.kpi_units u on u.tenant_id=k.tenant_id and u.id::text=k.identity_value
    where k.tenant_id=p_tenant and k.object_type='EconomicUnit' and k.identity_type='kpi_unit_id' and k.confidence=1
    group by k.object_id having count(distinct k.identity_value)=1
  ), lines as (
    select b.*,i.unit_id,false is_forecast
    from jsonb_to_recordset(chosen.budget) b(object_id uuid,period date,cost_center text,kind text,amount numeric,margin_target numeric)
    join identities i using(object_id)
    union all
    select b.*,i.unit_id,true
    from jsonb_to_recordset(coalesce(forecast.budget,'[]')) b(object_id uuid,period date,cost_center text,kind text,amount numeric,margin_target numeric)
    join identities i using(object_id)
  ), scoped as (
    select l.* from lines l where
      case when allowed_centers is not null then l.cost_center=any(allowed_centers)
      else exists (
        select 1 from public.hub_transport_leader_units a where a.tenant_id=p_tenant and a.user_id=p_user
          and a.unit_id=l.unit_id and a.valid_from<=l.period
          and (a.valid_to is null or a.valid_to>=l.period+interval '1 month - 1 day')
      ) end
  ), budget as (
    select unit_id,sum(amount) filter(where kind='revenue') revenue,sum(amount) filter(where kind='cost') cost,
      sum(amount*margin_target) filter(where kind='revenue')/nullif(sum(amount) filter(where kind='revenue'),0) margin_target
    from scoped where not is_forecast and period>=p_from and period+interval '1 month - 1 day'<=least(p_to,closed)
      and (p_months is null or extract(month from period)::int=any(p_months)) group by unit_id
  ), expected as (
    select unit_id,sum(case kind when 'revenue' then amount else -amount end) result
    from scoped where is_forecast group by unit_id
  )
  select jsonb_build_object('closed_through',closed,'version',chosen.name,'units',
    coalesce(jsonb_agg(to_jsonb(b)||jsonb_build_object('expected_result',e.result)),'[]'))
  into output from budget b left join expected e using(unit_id);
  return output;
end;
$$;
revoke all on function private.hub_foreman_budget(uuid,integer,date,date,uuid,integer[]) from public, anon, authenticated;
grant execute on function private.hub_foreman_budget(uuid,integer,date,date,uuid,integer[]) to authenticated;

create function public.hub_foreman_budget_v1(p_tenant uuid,p_year integer,p_from date,p_to date,p_user uuid,p_months integer[] default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.hub_foreman_budget(p_tenant,p_year,p_from,p_to,p_user,p_months);
$$;
revoke all on function public.hub_foreman_budget_v1(uuid,integer,date,date,uuid,integer[]) from public, anon;
grant execute on function public.hub_foreman_budget_v1(uuid,integer,date,date,uuid,integer[]) to authenticated;
notify pgrst,'reload schema';
