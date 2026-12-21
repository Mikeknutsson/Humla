CREATE OR REPLACE FUNCTION private.hub_next_project_upload(t uuid, p_id uuid, p_file text, p_hash text, p_path text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare existing uuid; existing_completed timestamptz; repaired integer := 0;
begin
 if auth.uid() is null or not public.hub_has_permission(t,'kpi.manage') then raise exception 'Access denied' using errcode='42501';end if;
 if p_id is null or p_file is null or length(p_file) not between 1 and 200 or p_hash is null or p_hash !~ '^[0-9a-f]{64}$'
  or p_path is null or split_part(p_path,'/',1)<>t::text or split_part(p_path,'/',2)<>p_id::text
  or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 10000
 then raise exception 'Invalid project file' using errcode='22023';end if;
 if exists(select 1 from jsonb_to_recordset(p_rows) as r(project_number text,project_name text,cost_center text)
  where nullif(trim(project_number),'') is null or length(project_number)>80 or nullif(trim(project_name),'') is null
   or (nullif(trim(cost_center),'') is not null and cost_center !~ '^[0-9]{1,8}$'))
  or (select count(distinct trim(r->>'project_number')) from jsonb_array_elements(p_rows) r)<>jsonb_array_length(p_rows)
 then raise exception 'Invalid or duplicate project' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('next-project-upload:'||t::text,0));
 select id,coalesce(completed_at,created_at) into existing,existing_completed from public.kpi_import_batches where tenant_id=t and data_kind='next_projects' and file_hash=p_hash and status='completed' limit 1;
 if existing is not null then
  -- Replaying the same original repairs only missing source KST, never financial classifications or newer records.
  update public.kpi_next_project_register p
     set cost_center=r.cost_center,cost_center_name=r.cost_center_name
    from jsonb_to_recordset(p_rows) as r(project_number text,project_name text,cost_center text,cost_center_name text)
   where p.tenant_id=t and p.project_number=trim(r.project_number)
     and p.project_name=trim(r.project_name)
     and nullif(trim(p.cost_center),'') is null
     and nullif(trim(p.cost_center_name),'') is null
     and p.imported_at<=existing_completed
     and r.cost_center in ('10','20','30','40','50','60','90')
     and nullif(trim(r.cost_center_name),'') is not null;
  get diagnostics repaired = row_count;
  if repaired>0 then
    update public.kpi_import_batches
       set provenance=coalesce(provenance,'{}'::jsonb)||jsonb_build_object('source_center_repair',jsonb_build_object('at',now(),'by',auth.uid(),'rows',repaired))
     where tenant_id=t and id=existing;
  end if;
  return jsonb_build_object('duplicate',true,'batch_id',existing,'repairedCenters',repaired);
 end if;
 insert into public.kpi_next_project_register as p(tenant_id,project_number,project_name,cost_center,cost_center_name,
  project_manager,project_status,project_category,source_business_groups)
 select t,trim(project_number),trim(project_name),nullif(trim(cost_center),''),nullif(trim(cost_center_name),''),
  nullif(trim(project_manager),''),nullif(trim(project_status),''),nullif(trim(project_category),''),nullif(trim(source_business_groups),'')
 from jsonb_to_recordset(p_rows) as r(project_number text,project_name text,cost_center text,cost_center_name text,
     project_manager text,project_status text,project_category text,source_business_groups text)
 on conflict(tenant_id,project_number) do update set
  project_name=excluded.project_name,cost_center=coalesce(excluded.cost_center,p.cost_center),
  cost_center_name=coalesce(excluded.cost_center_name,p.cost_center_name),
  project_manager=coalesce(excluded.project_manager,p.project_manager),project_status=coalesce(excluded.project_status,p.project_status),
  project_category=coalesce(excluded.project_category,p.project_category),
  source_business_groups=coalesce(excluded.source_business_groups,p.source_business_groups),imported_at=now();
 insert into public.kpi_import_batches(id,tenant_id,source_type,data_kind,file_name,file_hash,storage_path,status,
  row_count,valid_row_count,created_by,completed_at,provenance)
 values(p_id,t,'manual_excel','next_projects',p_file,p_hash,p_path,'completed',
  jsonb_array_length(p_rows),jsonb_array_length(p_rows),auth.uid(),now(),'{"channel":"manual_upload","original_preserved":true,"connector":"next_project_api"}');
 return jsonb_build_object('duplicate',false,'batch_id',p_id,'rows',jsonb_array_length(p_rows));
end $function$
;
