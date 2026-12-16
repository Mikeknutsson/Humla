-- The amounts issued to accounting establish a comparison baseline.
-- Actual posting remains separate from the historical evidence.
create table private.hub_internal_transfer_issued_baseline (
  tenant_id uuid not null references public.hub_tenants(id),
  original_month date not null check (extract(day from original_month)=1),
  payer_center text not null check (payer_center in ('10','20','30','40','50','60','90')),
  payee_center text not null check (payee_center in ('10','20','30','40','50','60','90')),
  issued_amount numeric(16,2) not null,
  unpriced_source_rows integer not null default 0 check (unpriced_source_rows>=0),
  issued_on date not null,
  source_file text not null,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  source_library_id text not null check (source_library_id ~ '^libfile_[a-f0-9]+$'),
  registered_at timestamptz not null default now(),
  primary key (tenant_id,original_month,payer_center,payee_center),
  check (payer_center<>payee_center)
);
alter table private.hub_internal_transfer_issued_baseline enable row level security;
revoke all on private.hub_internal_transfer_issued_baseline from public,anon,authenticated;

create function public.hub_internal_transfer_issued_baselines(p_tenant uuid,p_before date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.hub_has_permission(p_tenant,'kpi.read'),false) then
    raise exception 'KPI access required' using errcode='42501';
  end if;
  if p_before is null then raise exception 'A period is required' using errcode='22023';end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(b)-'tenant_id'
      order by b.original_month,b.payer_center,b.payee_center),'[]')
    from private.hub_internal_transfer_issued_baseline b
    where b.tenant_id=p_tenant and b.original_month<p_before
  );
end
$$;
revoke all on function public.hub_internal_transfer_issued_baselines(uuid,date) from public,anon,authenticated;
grant execute on function public.hub_internal_transfer_issued_baselines(uuid,date) to authenticated;
