-- Integration smoke test against an existing populated Hub. All writes are rolled back.
begin;
do $test$
declare t uuid; owner_id uuid; other_id uuid; asset uuid; imported uuid; testid uuid:=gen_random_uuid(); payload jsonb; fields jsonb; caught boolean;
begin
 select m.tenant_id,m.user_id into t,owner_id from public.hub_tenant_members m where role='owner' and status='active' limit 1;
 select o.id into asset from public.hub_objects o where o.tenant_id=t and o.object_type='Vehicle' and o.status='active' and o.data?'fordonskontroll' limit 1;
 select w.id into imported from public.hub_workshop_workorders w where w.tenant_id=t and w.completed_at is null and not exists(select from private.hub_workshop_cases c where c.order_id=w.id) limit 1;
 select m.user_id into other_id from public.hub_tenant_members m where m.tenant_id=t and m.role<>'owner' and m.status='active' limit 1;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 payload:=public.hub_workshop_workspace_v1(t);
 if jsonb_array_length(payload->'assets')<1 or jsonb_array_length(payload->'imported')<1 then raise exception 'Missing register data';end if;
 fields:=jsonb_build_object('title','[ROLLBACK TEST]','asset_id',asset,'kind','repair','priority','high','status','new','description','Test only');
 perform public.hub_workshop_case_save_v1(t,testid,'create',null,fields);
 perform public.hub_workshop_case_save_v1(t,testid,'create',null,fields);
 if (select count(*) from private.hub_workshop_cases where order_id=testid)<>1 then raise exception 'Duplicate case';end if;
 fields:=fields||jsonb_build_object('status','planned','assignee',owner_id,'planned_start','2027-01-02','due_on','2027-01-04','note','Test planning');
 perform public.hub_workshop_case_save_v1(t,testid,'update',1,fields);
 caught:=false;begin perform public.hub_workshop_case_save_v1(t,testid,'update',1,fields);exception when serialization_failure then caught:=true;end;
 if not caught then raise exception 'Stale update permitted';end if;
 fields:=fields||jsonb_build_object('status','done','resolution','Verified','actual_minutes',30);
 perform public.hub_workshop_case_save_v1(t,testid,'update',2,fields);
 if not exists(select 1 from private.hub_workshop_cases where order_id=testid and status='done' and actual_minutes=30 and revision=3 and completed_at is not null) then raise exception 'Completion failed';end if;
 if (select count(*) from private.hub_workshop_case_events where order_id=testid)<>3 then raise exception 'Missing history';end if;
 perform public.hub_workshop_case_save_v1(t,imported,'adopt',null,'{}');
 perform public.hub_workshop_case_save_v1(t,imported,'adopt',null,'{}');
 payload:=public.hub_workshop_workspace_v1(t);
 if exists(select from jsonb_array_elements(payload->'imported') e where e->>'id'=imported::text) or not exists(select from jsonb_array_elements(payload->'cases') e where e->>'order_id'=imported::text) then raise exception 'Adoption duplicate';end if;
 caught:=false;begin perform public.hub_workshop_workspace_v1(gen_random_uuid());exception when insufficient_privilege then caught:=true;end;
 if not caught then raise exception 'Cross tenant read allowed';end if;
 perform set_config('request.jwt.claim.sub',other_id::text,true);
 caught:=false;begin perform public.hub_workshop_workspace_v1(t);exception when insufficient_privilege then caught:=true;end;
 if not caught then raise exception 'Unauthorized read allowed';end if;
 caught:=false;begin perform public.hub_workshop_case_save_v1(t,testid,'update',3,fields);exception when insufficient_privilege then caught:=true;end;
 if not caught then raise exception 'Unauthorized write allowed';end if;
 if has_function_privilege('anon','public.hub_workshop_workspace_v1(uuid)','EXECUTE') or has_function_privilege('anon','public.hub_workshop_case_save_v1(uuid,uuid,text,integer,jsonb)','EXECUTE') then raise exception 'Anonymous grants';end if;
end $test$;
rollback;
