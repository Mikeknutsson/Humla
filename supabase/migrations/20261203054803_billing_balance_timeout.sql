-- Full-year billing includes the existing internal transfer reconciliation.
-- Give this RPC its own budget below the dashboard's 35-second request limit.
alter function public.hub_kpi_billing_balance_v1(uuid,integer,integer[],jsonb)
  set statement_timeout to '30s';

notify pgrst, 'reload schema';
