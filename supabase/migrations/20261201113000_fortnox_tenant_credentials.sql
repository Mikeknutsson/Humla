create table if not exists public.hub_fortnox_credentials (
  tenant_id uuid primary key references public.hub_tenants(id) on delete cascade,
  client_id_ciphertext text not null,
  client_secret_ciphertext text not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.hub_fortnox_connections (
  tenant_id uuid primary key,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text not null,
  expires_at timestamptz not null,
  scopes text,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.hub_fortnox_raw (
  tenant_id uuid not null,
  resource text not null,
  external_id text not null,
  payload jsonb not null,
  fetched_at timestamptz not null default now(),
  primary key (tenant_id, resource, external_id)
);
alter table public.hub_fortnox_credentials enable row level security;
alter table public.hub_fortnox_connections enable row level security;
alter table public.hub_fortnox_raw enable row level security;
revoke all on public.hub_fortnox_credentials, public.hub_fortnox_connections, public.hub_fortnox_raw from public, anon, authenticated;
grant select, insert, update, delete on public.hub_fortnox_credentials, public.hub_fortnox_connections, public.hub_fortnox_raw to service_role;

alter table public.hub_fortnox_connections
  add column if not exists last_sync_at timestamptz,
  add column if not exists lease_id uuid,
  add column if not exists lease_until timestamptz;

create table if not exists private.hub_fortnox_server_keys (
  tenant_id uuid primary key references public.hub_tenants(id) on delete cascade,
  key_sha256 text not null check (key_sha256 ~ '^[0-9a-f]{64}$')
);
alter table private.hub_fortnox_server_keys enable row level security;
revoke all on private.hub_fortnox_server_keys from public, anon, authenticated;

create or replace function public.hub_fortnox_server(
  p_tenant uuid, p_actor uuid, p_key_sha256 text, p_action text, p_data jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.hub_fortnox_connections%rowtype;
  k public.hub_fortnox_credentials%rowtype;
  result jsonb;
  lease uuid;
begin
  if not exists (select 1 from private.hub_fortnox_server_keys
    where tenant_id = p_tenant and key_sha256 = p_key_sha256)
    or not exists (
      select 1 from public.hub_tenant_members m
      join public.hub_tenants t on t.id=m.tenant_id and t.status='active'
      where m.tenant_id=p_tenant and m.user_id=p_actor and m.role='owner' and m.status='active'
    ) then raise exception 'Fortnox access denied' using errcode='42501'; end if;

  -- Serialize state changes and fence token updates across Vercel invocations.
  if p_action in ('save', 'connect', 'lease', 'rotate', 'release', 'disconnect') then
    perform pg_advisory_xact_lock(hashtextextended('fortnox:' || p_tenant::text, 0));
  end if;
  select * into k from public.hub_fortnox_credentials where tenant_id=p_tenant;
  select * into c from public.hub_fortnox_connections where tenant_id=p_tenant;

  case p_action
  when 'status' then
    return jsonb_build_object('stored',k.tenant_id is not null,'connected',c.tenant_id is not null,
      'connectedAt',c.connected_at,'lastSync',c.last_sync_at,'scopes',c.scopes);
  when 'credentials' then
    return to_jsonb(k);
  when 'token' then
    return to_jsonb(c);
  when 'save' then
    if c.tenant_id is not null then return '{"conflict":true}'; end if;
    insert into public.hub_fortnox_credentials(tenant_id,client_id_ciphertext,client_secret_ciphertext)
    values(p_tenant,p_data->>'clientId',p_data->>'clientSecret')
    on conflict(tenant_id) do update set client_id_ciphertext=excluded.client_id_ciphertext,
      client_secret_ciphertext=excluded.client_secret_ciphertext,updated_at=clock_timestamp();
    return '{"saved":true}';
  when 'connect' then
    if k.updated_at::text is distinct from (p_data->>'version')::timestamptz::text
      or c.lease_until > now() then return '{"conflict":true}'; end if;
    insert into public.hub_fortnox_connections(tenant_id,access_token_ciphertext,refresh_token_ciphertext,expires_at,scopes)
    values(p_tenant,p_data->>'access',p_data->>'refresh',(p_data->>'expiresAt')::timestamptz,p_data->>'scopes')
    on conflict(tenant_id) do update set access_token_ciphertext=excluded.access_token_ciphertext,
      refresh_token_ciphertext=excluded.refresh_token_ciphertext,expires_at=excluded.expires_at,
      scopes=excluded.scopes,connected_at=clock_timestamp(),updated_at=clock_timestamp(),lease_id=null,lease_until=null;
    return '{"saved":true}';
  when 'lease' then
    if c.tenant_id is null then return '{"missing":true}'; end if;
    if c.lease_until > now() then return '{"busy":true}'; end if;
    lease := gen_random_uuid();
    update public.hub_fortnox_connections set lease_id=lease,lease_until=clock_timestamp()+interval '60 seconds'
    where tenant_id=p_tenant;
    return jsonb_build_object('lease',lease,'connection',to_jsonb(c));
  when 'rotate' then
    update public.hub_fortnox_connections set access_token_ciphertext=p_data->>'access',
      refresh_token_ciphertext=p_data->>'refresh',expires_at=(p_data->>'expiresAt')::timestamptz,
      scopes=coalesce(p_data->>'scopes', scopes),updated_at=clock_timestamp(),lease_id=null,lease_until=null
    where tenant_id=p_tenant and lease_id=(p_data->>'lease')::uuid and lease_until>now();
    return jsonb_build_object('saved',found);
  when 'release' then
    update public.hub_fortnox_connections set lease_id=null,lease_until=null
    where tenant_id=p_tenant and lease_id=(p_data->>'lease')::uuid;
    return '{}'::jsonb;
  when 'disconnect' then
    delete from public.hub_fortnox_connections
    where tenant_id=p_tenant and lease_id=(p_data->>'lease')::uuid and lease_until>now();
    return jsonb_build_object('saved',found);
  when 'sync' then
    if c.connected_at is null or c.connected_at <> (p_data->>'connectedAt')::timestamptz
      then return '{"conflict":true}'; end if;
    insert into public.hub_fortnox_raw(tenant_id,resource,external_id,payload)
    select p_tenant,r.resource,r.external_id,r.payload
    from jsonb_to_recordset(p_data->'rows') r(resource text,external_id text,payload jsonb)
    where r.resource in ('invoices','supplierinvoices')
    on conflict(tenant_id,resource,external_id) do update set payload=excluded.payload,fetched_at=excluded.fetched_at;
    update public.hub_fortnox_connections set last_sync_at=clock_timestamp()
    where tenant_id=p_tenant and connected_at=(p_data->>'connectedAt')::timestamptz;
    if not found then raise exception 'Fortnox connection changed' using errcode='40001'; end if;
    return '{"saved":true}';
  when 'save_saw' then
    insert into public.hub_fortnox_raw(tenant_id,resource,external_id,payload)
    values (p_tenant,'saw_article_check_v1',p_data->>'id',p_data->'payload')
    on conflict(tenant_id,resource,external_id) do update set payload=excluded.payload,fetched_at=excluded.fetched_at;
    return '{"saved":true}';
  when 'read_saw' then
    select jsonb_build_object('payload',f.payload,'fetched_at',f.fetched_at) into result
    from public.hub_fortnox_raw f
    where f.tenant_id=p_tenant and f.resource='saw_article_check_v1'
      and f.payload->>'from' <= p_data->>'from' and f.payload->>'to' >= p_data->>'to'
    order by f.fetched_at desc limit 1;
    return jsonb_build_object('connected',c.tenant_id is not null,'snapshot',result);
  else
    raise exception 'Unknown Fortnox operation' using errcode='22023';
  end case;
end;
$$;
revoke all on function public.hub_fortnox_server(uuid,uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.hub_fortnox_server(uuid,uuid,text,text,jsonb) to service_role;
