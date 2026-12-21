create table private.hub_workify_weekly_review_events (
 tenant_id uuid not null references public.hub_tenants(id),
 partner text not null check (partner in ('stena','bjorklunds-grus','flexilast')),
 row_id text not null,
 revision integer not null check (revision > 0),
 fingerprint text not null,
 state text not null check (state in ('todo','in_progress','reviewed')),
 note text not null check (char_length(note) <= 1000),
 corrected_registration text check (corrected_registration ~ '^[A-Z]{3}[0-9]{2}[A-Z0-9]$'),
 corrected_reference text check (char_length(corrected_reference) between 1 and 100),
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 primary key (tenant_id,partner,row_id,revision)
);
alter table private.hub_workify_weekly_review_events enable row level security;
revoke all on private.hub_workify_weekly_review_events from public,anon,authenticated;

create function private.hub_workify_weekly_partner_rows(t uuid, p_partner text)
returns table(id text,fingerprint text,day date,registration text,workify_order text,reference text,
 workify_amount numeric,settled_amount numeric,source_status text,invoice text,coverage text)
language sql stable set search_path='' as $$
 select 'w:'||md5(jsonb_build_array(r.transport_day,r.registration,r.workify_order,r.reference)::text),
  md5(to_jsonb(r)::text),r.transport_day,r.registration,r.workify_order,r.reference,
  r.workify_amount,null::numeric,r.status,null::text,
  case when r.first_day is not null then r.first_day||' – '||r.last_day end
 from jsonb_to_recordset(public.hub_partner_workify_missing_settlements_v1(t,p_partner)->'rows')
 as r(transport_day date,registration text,workify_order text,reference text,line_count integer,
      workify_amount numeric,first_day date,last_day date,status text)
 union all
 select 's:'||md5(jsonb_build_array(r.invoice,r.order_number,r.transport_day,r.registration)::text),
  md5(jsonb_build_array(r.invoice,r.order_number,r.transport_day,r.registration,r.workify_orders,r.gross_ore,r.net_ore,r.status)::text),
  r.transport_day,r.registration,array_to_string(r.workify_orders,', '),r.order_number,
  r.workify_amount,r.net_ore/100.0,
  case r.status when 'matched' then 'matched' when 'missing' then 'no_workify' else 'review' end,
  r.invoice,null::text
 from jsonb_to_recordset(public.hub_partner_settlement_comparison_v1(t,p_partner))
 as r(invoice text,order_number text,transport_day date,registration text,workify_orders text[],
      gross_ore bigint,net_ore bigint,workify_amount numeric,status text)
$$;
revoke all on function private.hub_workify_weekly_partner_rows(uuid,text) from public,anon,authenticated;

create function public.hub_workify_weekly_review_workspace(p_tenant uuid,p_partner text,p_row_ids text[] default null)
returns jsonb language plpgsql stable security definer set search_path=''
set statement_timeout='30s' set jit=off as $$
declare result jsonb;
begin
 if auth.uid() is null or public.hub_can_manage_transport(p_tenant) is not true then
  raise exception 'Transportadministration krävs' using errcode='42501';
 end if;
 if p_partner is null or p_partner not in ('stena','bjorklunds-grus','flexilast') then
  raise exception 'Ogiltig avräkningspartner' using errcode='22023';
 end if;
 if p_partner='stena' then
  select coalesce(jsonb_agg(to_jsonb(e)),'[]') into result
  from (
   select distinct on (row_id) row_id,fingerprint,corrected_registration,corrected_reference
   from private.hub_workify_weekly_review_events
   where tenant_id=p_tenant and partner='stena' and row_id=any(p_row_ids)
   order by row_id,revision desc
  ) e;
 else
  select jsonb_build_object('ready',exists(
   select 1 from private.hub_kpi_report_state where tenant_id=p_tenant and active_generation is not null
  ),'rows',coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object(
   'revision',coalesce(e.revision,0),
   'review_state',case when e.fingerprint=r.fingerprint then e.state else 'todo' end,
   'changed_since_review',coalesce(e.fingerprint<>r.fingerprint,false),
   'note',e.note,
   'corrected_registration',case when e.fingerprint=r.fingerprint then e.corrected_registration end,
   'corrected_reference',case when e.fingerprint=r.fingerprint then e.corrected_reference end
  ) order by r.day desc,r.id),'[]')) into result
  from private.hub_workify_weekly_partner_rows(p_tenant,p_partner) r
  left join lateral (
   select revision,fingerprint,state,note,corrected_registration,corrected_reference
   from private.hub_workify_weekly_review_events e
   where e.tenant_id=p_tenant and e.partner=p_partner and e.row_id=r.id
   order by revision desc limit 1
  ) e on true;
 end if;
 return result;
end $$;

create function public.hub_save_workify_weekly_review(
 p_tenant uuid,p_partner text,p_row_id text,p_fingerprint text,p_revision integer,p_day date,
 p_state text,p_note text,p_registration text,p_reference text
) returns void language plpgsql security definer set search_path=''
set statement_timeout='30s' set jit=off as $$
declare
 current_fingerprint text;
 current_revision integer;
 note text := btrim(coalesce(p_note,''));
 registration text := nullif(regexp_replace(upper(coalesce(p_registration,'')), '[[:space:]-]', '', 'g'),'');
 reference text := nullif(btrim(coalesce(p_reference,'')),'');
begin
 if auth.uid() is null or public.hub_can_manage_transport(p_tenant) is not true then
  raise exception 'Transportadministration krävs' using errcode='42501';
 end if;
 if p_partner is null or p_partner not in ('stena','bjorklunds-grus','flexilast')
  or p_row_id is null or char_length(p_row_id) not between 1 and 200
  or p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{32}$'
  or p_day is null or p_revision is null or p_revision not between 0 and 2147483646
  or p_state is null or p_state not in ('todo','in_progress','reviewed')
  or char_length(note)>1000 or char_length(reference)>100
  or (registration is not null and registration !~ '^[A-Z]{3}[0-9]{2}[A-Z0-9]$') then
  raise exception 'Kontrollera status, registreringsnummer eller referens' using errcode='22023';
 end if;

 if p_partner='stena' then
  perform public.hub_save_stena_review_search(p_tenant,date_trunc('month',p_day)::date,0,false,
   p_row_id,p_fingerprint,p_revision,p_state,note);
 else
  perform pg_advisory_xact_lock(hashtextextended(p_tenant||':'||p_partner||':'||p_row_id,0));
  select r.fingerprint into current_fingerprint
  from private.hub_workify_weekly_partner_rows(p_tenant,p_partner) r
  where r.id=p_row_id and r.day=p_day;
  select coalesce(max(revision),0) into current_revision
  from private.hub_workify_weekly_review_events
  where tenant_id=p_tenant and partner=p_partner and row_id=p_row_id;
  if current_fingerprint is distinct from p_fingerprint or current_revision<>p_revision then
   raise exception 'Granskningen eller underlaget har ändrats' using errcode='40001';
  end if;
 end if;
 insert into private.hub_workify_weekly_review_events
  (tenant_id,partner,row_id,revision,fingerprint,state,note,corrected_registration,corrected_reference,updated_by)
 values (p_tenant,p_partner,p_row_id,p_revision+1,p_fingerprint,p_state,note,registration,reference,auth.uid());
end $$;

revoke all on function public.hub_workify_weekly_review_workspace(uuid,text,text[]) from public,anon;
grant execute on function public.hub_workify_weekly_review_workspace(uuid,text,text[]) to authenticated;
revoke all on function public.hub_save_workify_weekly_review(uuid,text,text,text,integer,date,text,text,text,text) from public,anon;
grant execute on function public.hub_save_workify_weekly_review(uuid,text,text,text,integer,date,text,text,text,text) to authenticated;
notify pgrst,'reload schema';
