create or replace function public.hub_liquidity_save_week(p_tenant uuid,p_week date,p_kind text,p_amounts jsonb,p_opening numeric,p_credit numeric,p_source text) returns uuid language plpgsql security definer set search_path='' as $$
declare new_id uuid;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant,'kpi.manage') then raise exception 'Access denied' using errcode='42501';end if;
 if p_week is null or extract(isodow from p_week)<>1 or p_week not between current_date-365 and current_date+365 or p_kind not in ('forecast','confirmed','outcome') or jsonb_typeof(p_amounts)<>'object' or length(p_source) not between 1 and 200 or p_credit<0 or abs(p_opening)>1000000000 or p_credit>1000000000 then raise exception 'Invalid input';end if;
 if p_kind in ('confirmed','outcome') and (select count(*) from jsonb_each(p_amounts))<>15 then raise exception 'Every category must be explicitly confirmed, including zero';end if;
 if p_kind='outcome' and p_week+7>current_date then raise exception 'Only closed weeks may be recorded as outcomes';end if;
 if exists(select 1 from jsonb_each(p_amounts) a where a.key not in ('customer_other','customer_transport','customer_construction','other_in','overdue','supplier_construction','supplier_transport','supplier_other','wages','payroll_tax','vat','pending','investment','loans','other_cost') or jsonb_typeof(a.value)<>'number' or abs((a.value::text)::numeric)>1000000000) then raise exception 'Invalid amounts';end if;
 insert into private.hub_liquidity_week_versions(tenant_id,week_start,kind,amounts,opening_balance,credit_limit,source,created_by) values(p_tenant,p_week,p_kind,p_amounts,p_opening,p_credit,p_source,auth.uid()) returning id into new_id;
 return new_id;
end$$;
revoke all on function public.hub_liquidity_save_week(uuid,date,text,jsonb,numeric,numeric,text) from public,anon;
grant execute on function public.hub_liquidity_save_week(uuid,date,text,jsonb,numeric,numeric,text) to authenticated;