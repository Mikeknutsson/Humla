insert into public.hub_permissions(code, name, description)
values ('transport.workspace.manage', 'Transportledning', 'Arbeta med transportledning, avräkningar, material- och leveranskontroll, prisbank och offerter.')
on conflict (code) do nothing;

create function public.hub_can_manage_transport(p_tenant_id uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select public.hub_has_permission(p_tenant_id, 'kpi.manage')
    or public.hub_has_permission(p_tenant_id, 'transport.workspace.manage');
$$;
revoke all on function public.hub_can_manage_transport(uuid) from public, anon;
grant execute on function public.hub_can_manage_transport(uuid) to authenticated;

-- Keep the current business logic and replace only the guards on transport functions.
do $migration$
declare
  fn regprocedure;
  definition text;
  updated text;
begin
  foreach fn in array array[
    'public.hub_stena_settlement_workspace(uuid,date,integer,boolean)'::regprocedure,
    'public.hub_save_stena_review(uuid,date,integer,boolean,text,text,integer,text,text)'::regprocedure,
    'private.hub_stena_upload_v1(uuid,text,text,text,jsonb,text,jsonb,boolean)'::regprocedure,
    'private.hub_stena_ingest_v1(uuid,text,jsonb)'::regprocedure,
    'public.hub_stena_record_payout(uuid,uuid,text,date)'::regprocedure,
    'public.hub_johansson_material_control(uuid,jsonb)'::regprocedure,
    'public.hub_johansson_review(uuid,text,text,integer,text,text,jsonb,jsonb)'::regprocedure,
    'private.hub_sortergard_delivery_check(uuid)'::regprocedure,
    'private.hub_material_price_bank_save(uuid,text,jsonb)'::regprocedure,
    'private.hub_ton_price_archive_change(uuid,uuid,text)'::regprocedure,
    'private.hub_ton_price_can_reference_offer(uuid,uuid)'::regprocedure
  ] loop
    definition := pg_get_functiondef(fn);
    updated := regexp_replace(definition, 'public\.hub_has_permission\(p_tenant, ?''kpi\.manage''\)', 'public.hub_can_manage_transport(p_tenant)', 'g');
    if updated = definition then raise exception 'Missing transport permission guard in %', fn; end if;
    execute updated;
  end loop;

  fn := 'private.hub_material_price_bank_impl(uuid,boolean)'::regprocedure;
  definition := pg_get_functiondef(fn);
  updated := replace(definition, 'public.hub_has_permission(p_tenant,''kpi.read'') or',
    'public.hub_has_permission(p_tenant,''kpi.read'') or public.hub_has_permission(p_tenant,''transport.workspace.manage'') or');
  if updated = definition then raise exception 'Missing price bank read guard'; end if;
  definition := updated;
  updated := replace(definition, 'public.hub_has_permission(p_tenant, ''kpi.manage'')', 'public.hub_can_manage_transport(p_tenant)');
  if updated = definition then raise exception 'Missing price bank rate guard'; end if;
  execute updated;

  fn := 'private.hub_kpi_import_history(uuid,text,integer)'::regprocedure;
  definition := pg_get_functiondef(fn);
  updated := replace(definition, 'not public.hub_has_permission(t,''kpi.manage'')',
    'not (public.hub_has_permission(t,''kpi.manage'') or (coalesce(p_kind,'''') in (''stena'',''stena_history'',''stena_settled'') and public.hub_has_permission(t,''transport.workspace.manage'')))');
  if updated = definition then raise exception 'Missing Stena import history guard'; end if;
  execute updated;
end
$migration$;

create or replace function public.hub_can_use_ton_price(p_tenant_id uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select public.hub_has_permission(p_tenant_id, 'ton_price.use')
    or public.hub_has_permission(p_tenant_id, 'transport.workspace.manage')
    or (public.hub_has_permission(p_tenant_id, 'kpi.read') and public.hub_has_permission(p_tenant_id, 'kpi.manage'));
$$;

create policy hub_ton_price_offers_read_transport on public.hub_ton_price_offers
  for select to authenticated using (public.hub_has_permission(tenant_id, 'transport.workspace.manage'));

create policy hub_objects_transport_order_read on public.hub_objects
  for select to authenticated using (
    object_type = 'TransportOrder' and public.hub_has_permission(tenant_id, 'transport.workspace.manage')
  );

create policy hub_gmail_transport_attachment_read on public.hub_gmail_attachments
  for select to authenticated using (
    status = 'stored'
    and public.hub_has_permission(tenant_id, 'transport.workspace.manage')
    and (
      (filename ~* '\.(pdf|xlsx?)$'
        and (coalesce(sender,'') ~* 'stena' or coalesce(subject,'') ~* 'stena'
          or filename ~* 'stena|^mina transporter|^avräknade transporter'))
      or (filename ~* '\.xlsx?$'
        and (filename ~* 'johans+s?ons|kyll?inge|^elleholm\.xls' or coalesce(sender,'') ~* 'johans+s?ons|kyll?inge'
          or coalesce(subject,'') ~* 'johans+s?ons|kyll?inge'))
    )
  );

-- Stena imports request publication after the upload transaction has committed.
create function public.hub_stena_request_report_sync(p_tenant uuid, p_hash text, p_kind text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not public.hub_has_permission(p_tenant, 'transport.workspace.manage') or not exists (
    select 1
    from private.hub_stena_upload_originals_v1 o
    join private.hub_stena_files_v1 f using (tenant_id, file_hash)
    where o.tenant_id = p_tenant and o.uploaded_by = auth.uid()
      and f.complete and f.source_kind = p_kind
      and o.file_hash in (p_hash, encode(extensions.digest(p_hash || ':' || p_kind, 'sha256'), 'hex'))
      and o.mapping->>'original_sha256' = p_hash
      and o.uploaded_at >= now() - interval '15 minutes'
  ) then raise exception 'Access denied' using errcode = '42501'; end if;

  insert into private.hub_kpi_report_state(tenant_id, requested_by) values (p_tenant, auth.uid())
  on conflict (tenant_id) do update set status = 'queued', requested_at = clock_timestamp(),
    requested_by = auth.uid(), error_code = null
  where hub_kpi_report_state.status <> 'queued';
  return jsonb_build_object('status', 'queued');
end;
$$;
revoke all on function public.hub_stena_request_report_sync(uuid,text,text) from public, anon;
grant execute on function public.hub_stena_request_report_sync(uuid,text,text) to authenticated;
