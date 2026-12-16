-- Råberg has no sieve fraction. Keep its price separate from numbered materials.
insert into private.hub_kpi_internal_purchase_prices (
 tenant_id,source_key,supplier_key,material_fraction,material_name,unit,net_price,
 valid_from,valid_to,standard_material,source_reference,note
)
select t.id,'kylinge-raberg-2026-12-07','KYLLINGE','raberg','Råberg','ton',55,
 date '2026-12-07',null,true,'Johanssons faktura 306498, leveranser 7–11 december 2026',
 '55 kr/ton exkl. moms. Fakturaraden för råberg har ingen ytterligare rabatt. Priset gäller från första styrkta leveransdatumet.'
from public.hub_tenants t where t.slug='elleholms'
on conflict (tenant_id,source_key) do nothing;

do $migration$
declare d text; needle text;
begin
 d:=pg_get_functiondef('public.hub_johansson_material_control(uuid,jsonb)'::regprocedure);
 needle:='and p.material_fraction = l.fraction and p.standard_material and p.unit = ''ton''';
 if position(needle in d)=0 then raise exception 'Johansson standard price lookup changed';end if;
 d:=replace(d,needle,'and p.material_fraction = case when l.article_key = ''råberg'' then ''raberg'' else l.fraction end and p.standard_material and p.unit = ''ton''');
 execute d;
end
$migration$;
