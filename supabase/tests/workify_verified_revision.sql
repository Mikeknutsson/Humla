-- Execute as the migration owner in a transaction; all synthetic records roll back.
begin;
do $test$
declare tenant uuid:=current_setting('test.tenant_id')::uuid; actor uuid; bs uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 ord text:='__verified_revision_'||gen_random_uuid()::text; a jsonb; b jsonb; r jsonb; observed jsonb;
begin
 select created_by into actor from public.kpi_import_batches where tenant_id=tenant and created_by is not null limit 1;
 insert into public.kpi_import_batches(id,tenant_id,source_type,data_kind,file_name,file_hash,created_by,row_count)
 select id,tenant,'manual_excel','revenue','__verified_revision_test.xlsx',md5(id::text)||md5(id::text),actor,0 from unnest(bs)id;
 a:=jsonb_build_object('row_number',1,'occurred_on','2026-11-01','amount',100,'quantity',1,'currency','SEK','is_valid',true,'validation_errors','[]'::jsonb,
 'source_data',jsonb_build_object('Ordernummer',ord,'Artikelnummer','T1','RegNr','TEST00','Kvantitet','1','Enhet','st','Summa','100','Artikeldatum','2026-11-01','Orderstatus','Invoiced'));
 r:=private.hub_workify_apply_verified_snapshot_v1(tenant,bs[1],jsonb_build_array(a,jsonb_set(a,'{row_number}','2')),'2026-12-10','Synthetic complete source snapshot');
 if (r->>'insertedRows')::int<>2 then raise exception 'Identical occurrences lost: %',r;end if;
 b:=jsonb_set(jsonb_set(jsonb_set(a,'{amount}','125'),'{source_data,Summa}','"125"'),'{source_data,Orderstatus}','"Reported"');
 r:=private.hub_workify_apply_verified_snapshot_v1(tenant,bs[2],jsonb_build_array(b),'2026-12-11','Synthetic complete source snapshot');
 if (r->>'insertedRows')::int<>1 or (r->>'retiredRows')::int<>2 then raise exception 'Revision/deletion failed: %',r;end if;
 if (select sum(amount) from public.kpi_import_rows where tenant_id=tenant and source_data->>'Ordernummer'=ord and is_valid)<>125 then raise exception 'Wrong active total';end if;
 r:=private.hub_workify_apply_verified_snapshot_v1(tenant,bs[3],jsonb_build_array(a,jsonb_set(a,'{row_number}','2')),'2026-12-09','Synthetic older export');
 if (r->>'heldOrders')::int<>1 or (r->>'insertedRows')::int<>0 then raise exception 'Old export was accepted: %',r;end if;
 r:=private.hub_workify_apply_verified_snapshot_v1(tenant,bs[4],jsonb_build_array(b),'2026-12-12','Synthetic repeated complete snapshot');
 if (r->>'unchangedOrders')::int<>1 or (r->>'insertedRows')::int<>0 then raise exception 'Repeat generated transactions: %',r;end if;
 b:=jsonb_set(b,'{source_data,Orderstatus}','"Invoiced"');
 r:=private.hub_workify_apply_verified_snapshot_v1(tenant,bs[5],jsonb_build_array(b),'2026-12-13','Synthetic complete status update');
 if (r->>'verifiedOrders')::int<>1 or (r->>'insertedRows')::int<>0 then raise exception 'Status-only update generated transactions: %',r;end if;
 select private.hub_workify_effective_source_v1(id,source_data) into observed from public.kpi_import_rows where tenant_id=tenant and source_data->>'Ordernummer'=ord and is_valid;
 if observed->>'Orderstatus'<>'Invoiced' then raise exception 'Verified status did not take effect: %',observed;end if;
 if (select count(*) from private.hub_workify_reconciliation_audit a join public.kpi_import_rows r on r.id=a.row_id where r.source_data->>'Ordernummer'=ord and a.action='superseded_revision')<>2 then raise exception 'Revision history missing';end if;
 if has_function_privilege('authenticated','private.hub_workify_apply_verified_snapshot_v1(uuid,uuid,jsonb,date,text,boolean)','execute') or has_function_privilege('anon','public.hub_kpi_ingest_workify_file_v1(uuid,uuid,jsonb)','execute') then raise exception 'Permission regression';end if;
end $test$;
rollback;
