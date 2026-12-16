create table private.hub_next_workshop_center_evidence (
  tenant_id uuid not null references public.hub_tenants(id),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  file_name text not null,
  batch_id uuid references public.kpi_import_batches(id),
  project_reference text not null,
  work_order text not null,
  performed_on date not null,
  period_month date not null,
  raw_center text not null,
  primary key (tenant_id,file_sha256,project_reference,work_order,period_month,raw_center)
);

create index hub_next_workshop_center_lookup
  on private.hub_next_workshop_center_evidence
  (tenant_id,project_reference,work_order,period_month,performed_on desc);

alter table private.hub_next_workshop_center_evidence enable row level security;
revoke all on private.hub_next_workshop_center_evidence from public, anon, authenticated;

create function private.hub_next_workshop_center_code(p_value text)
returns text language sql immutable set search_path = '' as $$
 select case lower(regexp_replace(btrim(coalesce(p_value,'')), '[[:space:]]+', ' ', 'g'))
   when '10' then '10' when 'entreprenad' then '10'
   when '20' then '20' when 'sortergården' then '20' when 'sortergård' then '20'
   when '30' then '30' when 'transport' then '30'
   when '40' then '40' when 'verkstad' then '40' when 'verkstaden' then '40'
   when '50' then '50' when 'fastigheter' then '50'
   when '60' then '60' when 'skåne' then '60'
   when '90' then '90' when 'övrigt' then '90'
 end
$$;

create function public.hub_next_article_upload_with_workshop_centers(
 t uuid,p_id uuid,p_file text,p_hash text,p_path text,p_rows jsonb,p_source_rows integer,
 p_from date,p_to date,p_workshop_centers jsonb
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; inserted_count integer;
begin
 if auth.uid() is null or public.hub_has_permission(t,'kpi.manage') is not true then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if jsonb_typeof(p_workshop_centers) is distinct from 'array' or jsonb_array_length(p_workshop_centers)>30000
    or exists (
      select 1 from jsonb_to_recordset(p_workshop_centers) as e(project text,work_order text,performed_on date,center text)
      where e.project is null or e.project !~ '^[[:alnum:]][[:alnum:]_. /-]{0,69}$'
        or e.work_order is null or e.work_order !~ '^[[:alnum:]][[:alnum:]_. /-]{0,39}$'
        or e.center is null or length(btrim(e.center)) not between 1 and 150
        or e.performed_on is null or p_from is null or p_to is null or e.performed_on not between p_from and p_to
    ) then
  raise exception 'Invalid workshop cost-center evidence' using errcode='22023';
 end if;

 result:=public.hub_next_article_upload(t,p_id,p_file,p_hash,p_path,p_rows,p_source_rows,p_from,p_to);
 insert into private.hub_next_workshop_center_evidence
  (tenant_id,file_sha256,file_name,batch_id,project_reference,work_order,performed_on,period_month,raw_center)
 select t,p_hash,p_file,(result->>'batch_id')::uuid,btrim(e.project),btrim(e.work_order),max(e.performed_on),
   date_trunc('month',e.performed_on::timestamp)::date,btrim(e.center)
 from jsonb_to_recordset(p_workshop_centers) as e(project text,work_order text,performed_on date,center text)
 group by btrim(e.project),btrim(e.work_order),date_trunc('month',e.performed_on::timestamp)::date,btrim(e.center)
 on conflict do nothing;
 get diagnostics inserted_count = row_count;
 return result || jsonb_build_object('workshop_center_evidence',inserted_count);
end
$$;

revoke all on function public.hub_next_article_upload_with_workshop_centers(uuid,uuid,text,text,text,jsonb,integer,date,date,jsonb) from public,anon,authenticated;
grant execute on function public.hub_next_article_upload_with_workshop_centers(uuid,uuid,text,text,text,jsonb,integer,date,date,jsonb) to authenticated;

-- Seed only the project/AO/months reconciled against the attached NEXT exports.
insert into private.hub_next_workshop_center_evidence
 (tenant_id,file_sha256,file_name,project_reference,work_order,performed_on,period_month,raw_center)
select t.id,e.hash,e.file_name,e.project,e.work_order,e.performed_on::date,e.period_month::date,e.center
from public.hub_tenants t
cross join (values
  ('16f4d2d134b423825e38c325bb5b676e3fb56a35961a061ff7901a5d04ab505c','Arbetsorder - Resursuppföljning (52).xlsx','1919','1','2026-11-30','2026-11-01','Sortergården'),
  ('16f4d2d134b423825e38c325bb5b676e3fb56a35961a061ff7901a5d04ab505c','Arbetsorder - Resursuppföljning (52).xlsx','3025','1','2026-10-12','2026-10-01','Fastigheter'),
  ('16f4d2d134b423825e38c325bb5b676e3fb56a35961a061ff7901a5d04ab505c','Arbetsorder - Resursuppföljning (52).xlsx','3025','1','2026-11-02','2026-11-01','Fastigheter'),
  ('bc5380bda50195ed152036adcfe51edfa61b321bf705eb222fdba8efe1818bea','Arbetsorder - Resursuppföljning (51).xlsx','1064','1','2026-09-17','2026-09-01','Skåne'),
  ('bc5380bda50195ed152036adcfe51edfa61b321bf705eb222fdba8efe1818bea','Arbetsorder - Resursuppföljning (51).xlsx','1064','1','2026-10-26','2026-10-01','Skåne'),
  ('bc5380bda50195ed152036adcfe51edfa61b321bf705eb222fdba8efe1818bea','Arbetsorder - Resursuppföljning (51).xlsx','1064','1','2026-11-30','2026-11-01','Skåne'),
  ('bc5380bda50195ed152036adcfe51edfa61b321bf705eb222fdba8efe1818bea','Arbetsorder - Resursuppföljning (51).xlsx','1096','1','2026-11-26','2026-11-01','Entreprenad'),
  ('bc5380bda50195ed152036adcfe51edfa61b321bf705eb222fdba8efe1818bea','Arbetsorder - Resursuppföljning (51).xlsx','2219','1','2026-11-16','2026-11-01','Entreprenad'),
  ('bc5380bda50195ed152036adcfe51edfa61b321bf705eb222fdba8efe1818bea','Arbetsorder - Resursuppföljning (51).xlsx','3006-1','1','2026-11-02','2026-11-01','Entreprenad')
) e(hash,file_name,project,work_order,performed_on,period_month,center)
where t.slug='elleholms'
on conflict do nothing;

create or replace function private.hub_internal_workshop_transfer_rows_v1(p_tenant_id uuid,p_from date,p_to date,p_months integer[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare workshop_rows jsonb;
begin
 if auth.uid() is null or not coalesce(public.hub_has_permission(p_tenant_id,'kpi.read'),false) then
  raise exception 'KPI access required' using errcode='42501';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'source_key','next-workshop:'||f.fact_id,'row_id',f.fact_id,'occurred_on',f.occurred_on,
  'order',f.original->>'AO/ÄTA','project',f.project,'source_center','40','receiver_center',resolved.center,
  'category','workshop','amount',f.amount,'article','4630','description',f.description,
  'ready',false,'invoiced',false,'status','review',
  'review_reason',case
   when resolved.center is null and evidence.copies>0 then 'Kostnadsstället i NEXT Resursuppföljning är okänt eller motstridigt'
   when resolved.center is null then 'Projektets kostnadsställe saknas eller är tvetydigt'
   when direct.center is not null then 'Kostnadsställe från bokföringsraden i NEXT'
   when evidence.copies>0 then 'Kostnadsställe från NEXT Resursuppföljning: '||evidence.files
   when project_center.center is not null then 'Kostnadsställe från NEXT projektregister'
   else 'NEXT konto 4630 – underlag för avstämning' end
 )),'[]') into workshop_rows
 from private.hub_kpi_report_facts_v1 f
 join private.hub_kpi_report_state s on s.tenant_id=f.tenant_id and s.active_generation=f.generation_id
 cross join lateral (select coalesce(
  private.hub_next_workshop_center_code(f.original->>'Kostnadsställe'),
  private.hub_next_workshop_center_code(f.original->>'Kostnadsställe nr'),
  private.hub_next_workshop_center_code(f.original->>'Kostnadsställenr')
 ) center) direct
 left join lateral (
  select case when count(distinct e.center)=1 and count(*)=count(e.center) then min(e.center) end center,
    count(*) copies,string_agg(distinct e.file_name,', ' order by e.file_name) files
  from (
   select private.hub_next_workshop_center_code(n.raw_center) center,n.file_name
   from private.hub_next_workshop_center_evidence n
   where n.tenant_id=f.tenant_id and n.project_reference=f.project
     and n.work_order=btrim(f.original->>'AO/ÄTA')
     and n.period_month=date_trunc('month',f.occurred_on::timestamp)::date
  ) e
 ) evidence on true
 left join lateral (
  select case when count(distinct c.center)=1 then min(c.center) end center
  from public.kpi_next_project_register r
  cross join lateral (values (private.hub_next_workshop_center_code(r.cost_center_name)),
    (private.hub_next_workshop_center_code(r.cost_center))) c(center)
  where r.tenant_id=f.tenant_id and r.project_number=f.project
    and date_trunc('month',r.imported_at at time zone 'Europe/Stockholm')::date <= f.occurred_on
 ) project_center on true
 left join lateral (
  select case when count(distinct p.cost_center)=1 then min(p.cost_center) end center
  from public.kpi_project_classification_periods p
  where p.tenant_id=f.tenant_id and p.project_reference=f.project
   and p.valid_from<=f.occurred_on and (p.valid_to is null or p.valid_to>=f.occurred_on)
 ) fallback on true
 cross join lateral (select coalesce(direct.center,
  case when evidence.copies>0 then evidence.center else coalesce(project_center.center,fallback.center) end
 ) center) resolved
 where f.tenant_id=p_tenant_id and f.source='NEXT' and f.account='4630' and f.kind='cost'
   and f.amount<>0 and f.occurred_on between p_from and p_to
   and (p_months is null or extract(month from f.occurred_on)::integer=any(p_months))
   and (f.original->>'Kontobeskrivning' ilike '%verkstad%' or f.description ilike '%intern AO%')
   and resolved.center is distinct from '40';
 return workshop_rows;
end
$$;
