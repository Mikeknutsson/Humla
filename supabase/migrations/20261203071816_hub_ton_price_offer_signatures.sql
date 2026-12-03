create table public.hub_ton_price_offer_signatures (
  tenant_id uuid not null,
  user_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 110),
  phone text not null check (phone ~ '^[+0-9 ()-]{5,32}$' and phone ~ '[0-9]'),
  signature_png text not null check (signature_png like 'iVBORw0KGgo%' and octet_length(signature_png) <= 200000),
  primary key (tenant_id, user_id),
  foreign key (tenant_id, user_id) references public.hub_tenant_members(tenant_id, user_id) on delete cascade
);
alter table public.hub_ton_price_offer_signatures enable row level security;
revoke all on public.hub_ton_price_offer_signatures from public, anon, authenticated;
grant select on public.hub_ton_price_offer_signatures to authenticated;
create policy ton_price_read_own_offer_signature on public.hub_ton_price_offer_signatures
  for select to authenticated
  using ((select auth.uid()) = user_id and public.hub_can_use_ton_price(tenant_id));
