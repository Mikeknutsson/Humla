create or replace function public.hub_stena_forecast_payouts(p_tenant uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare payout jsonb;
begin
 if auth.uid() is null or not public.hub_has_permission(p_tenant,'kpi.manage') then raise exception 'Access denied' using errcode='42501';end if;
 with latest as materialized(
 select distinct on(r.revenue_object_id) r.revenue_object_id,r.booking,r.occurred_on,r.registration,r.amount,f.source_kind,i.invoice_number
 from private.hub_stena_rows_v1 r join private.hub_stena_files_v1 f using(tenant_id,file_hash)
 left join private.hub_stena_invoice_refs i using(tenant_id,file_hash,booking)
 where r.tenant_id=p_tenant and f.complete
 order by r.revenue_object_id,(r.amount is not null) desc,(f.source_kind='settled') desc,f.uploaded_at desc,f.file_hash),
 pdf as materialized(
 select e.invoice_number,e.payment_date,x.booking,x.date,x.registration,sum(x.amount) amount
 from private.hub_stena_pdf_evidence e cross join lateral jsonb_to_recordset(e.lines)x(booking text,date date,registration text,amount numeric)
 where e.tenant_id=p_tenant and e.error is null and not exists(select 1 from private.hub_stena_pdf_evidence c where c.tenant_id=e.tenant_id and c.invoice_number=e.invoice_number and c.sha256<>e.sha256)
 group by 1,2,3,4,5),
 verified as(
 select p.booking,p.payment_date from pdf p join latest b on b.booking=p.booking and b.occurred_on=p.date and b.registration=p.registration and b.amount=p.amount and (b.invoice_number is null or b.invoice_number=p.invoice_number)
 where (select count(*) from latest q where q.booking=p.booking)=1 and (select count(*) from pdf q where q.booking=p.booking)=1
 union all select b.booking,d.payment_date from latest b join private.hub_stena_payout_dates d on d.tenant_id=p_tenant and d.invoice_number=b.invoice_number where b.source_kind='settled'),
 unambiguous as(select booking,min(payment_date) payment_date from verified group by booking having count(distinct payment_date)=1)
 select coalesce(jsonb_object_agg(booking,payment_date),'{}') into payout from unambiguous;
 return payout;
end$$;