-- Humla KMA MVP. Applied and verified in Humla Hub on 2026-12-09.
-- Reporter sees own records; active owner/supervisor/admin can see and update records in tenant.
create table if not exists public.kma_reports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.hub_tenants(id),
  reported_by uuid not null references auth.users(id) default auth.uid(),
  kind text not null check (kind in ('avvikelse','tillbud','riskobservation','miljohandelse','skyddsrond','egenkontroll')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  description text not null default '',
  occurred_on date not null default current_date,
  project_ref text not null default '',
  site text not null default '',
  vehicle_ref text not null default '',
  severity text not null default 'medel' check (severity in ('lag','medel','hog','kritisk')),
  status text not null default 'ny' check (status in ('ny','pagar','atgardad','stangd')),
  checklist jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist)='array'),
  action_plan text not null default '',
  responsible text not null default '',
  due_on date,
  closed_at timestamptz,
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists kma_reports_tenant_status_idx on public.kma_reports(tenant_id,status,due_on);
create index if not exists kma_reports_tenant_date_idx on public.kma_reports(tenant_id,created_at desc);
create index if not exists kma_reports_author_idx on public.kma_reports(reported_by);
alter table public.kma_reports enable row level security;
revoke all on public.kma_reports from anon;
grant select,insert,update on public.kma_reports to authenticated;

drop policy if exists "kma_select_author_or_manager" on public.kma_reports;
create policy "kma_select_author_or_manager" on public.kma_reports for select to authenticated using (
  exists (
    select 1 from public.hub_tenant_members m
    where m.tenant_id=kma_reports.tenant_id and m.user_id=(select auth.uid())
      and m.status='active'
      and (m.role in ('owner','supervisor','admin') or kma_reports.reported_by=(select auth.uid()))
  )
);
drop policy if exists "kma_insert_active_member" on public.kma_reports;
create policy "kma_insert_active_member" on public.kma_reports for insert to authenticated with check (
  reported_by=(select auth.uid()) and status='ny'
  and action_plan='' and responsible='' and due_on is null and closed_at is null
  and exists (
    select 1 from public.hub_tenant_members m
    where m.tenant_id=kma_reports.tenant_id and m.user_id=(select auth.uid()) and m.status='active'
  )
);
drop policy if exists "kma_update_manager" on public.kma_reports;
create policy "kma_update_manager" on public.kma_reports for update to authenticated using (
  exists (
    select 1 from public.hub_tenant_members m
    where m.tenant_id=kma_reports.tenant_id and m.user_id=(select auth.uid())
      and m.status='active' and m.role in ('owner','supervisor','admin')
  )
) with check (
  exists (
    select 1 from public.hub_tenant_members m
    where m.tenant_id=kma_reports.tenant_id and m.user_id=(select auth.uid())
      and m.status='active' and m.role in ('owner','supervisor','admin')
  )
);

-- Preserve the original report. Only status, responsibility, deadline and actions may change.
create or replace function public.kma_reports_guard() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.status = 'stangd' then
    raise exception 'Closed KMA reports are immutable';
  end if;
  if new.tenant_id is distinct from old.tenant_id
    or new.reported_by is distinct from old.reported_by
    or new.kind is distinct from old.kind
    or new.title is distinct from old.title
    or new.description is distinct from old.description
    or new.occurred_on is distinct from old.occurred_on
    or new.project_ref is distinct from old.project_ref
    or new.site is distinct from old.site
    or new.vehicle_ref is distinct from old.vehicle_ref
    or new.severity is distinct from old.severity
    or new.checklist is distinct from old.checklist
    or new.created_at is distinct from old.created_at then
    raise exception 'Original KMA report fields cannot be changed';
  end if;
  new.updated_at = now();
  new.updated_by = auth.uid();
  new.closed_at = case when new.status='stangd' then now() else null end;
  return new;
end $$;
drop trigger if exists trg_kma_reports_guard on public.kma_reports;
create trigger trg_kma_reports_guard before update on public.kma_reports
for each row execute function public.kma_reports_guard();
