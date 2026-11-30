'use server';

import {revalidatePath} from 'next/cache';
import {createClient} from '@/lib/supabase/server';

export type RouteJobInput={
  objectId?:string|null; kind:'known'|'fixed'|'flexible'; title:string; customer:string;
  origin:string; destination:string; firstDate:string; lastDate:string;
  weekdays:number[]; startTime:string; endTime:string; equipment:string;
  vehicle:string; quantity:number|null; notes:string;
  status:'available'|'planned'|'reserved'|'cancelled';
};

export async function saveRouteJob(input:RouteJobInput):Promise<{saved?:string;error?:string}>{
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user)return {error:'Logga in i Humla.'};
  const {data:member}=await db.from('hub_tenant_members').select('tenant_id,role')
    .eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
  if(!member||!['owner','supervisor','transport_admin'].includes(member.role))
    return {error:'Behörighet saknas.'};
  if(!['known','fixed','flexible'].includes(input.kind)||
     !['available','planned','reserved','cancelled'].includes(input.status)||
     !input.title?.trim()||!input.origin?.trim()||!input.destination?.trim()||
     !/^\d{4}-\d\d-\d\d$/.test(input.firstDate??'')||
     !/^\d{4}-\d\d-\d\d$/.test(input.lastDate??'')||
     (input.objectId&&!/^[\da-f-]{36}$/i.test(input.objectId)))
    return {error:'Fyll i titel, orter och giltiga datum.'};
  const args={
    p_tenant:member.tenant_id,p_kind:input.kind,p_title:input.title.trim().slice(0,160),
    p_customer:input.customer?.trim().slice(0,160)??'',p_origin:input.origin.trim().slice(0,160),
    p_destination:input.destination.trim().slice(0,160),
    p_first_date:input.kind==='flexible'?'2000-01-01':input.firstDate,p_last_date:input.kind==='flexible'?'9999-12-31':input.kind==='known'?input.firstDate:input.lastDate,
    p_weekdays:input.kind==='fixed'?(input.weekdays??[]):[],
    p_start_time:input.startTime||null,p_end_time:input.endTime||null,
    p_equipment:input.equipment?.trim().slice(0,80)??'',p_vehicle:input.vehicle?.trim().slice(0,32)??'',
    p_quantity:Number.isInteger(input.quantity)?input.quantity:null,
    p_notes:input.notes?.trim().slice(0,2500)??'',p_status:input.status,
    p_object_id:input.objectId??null,
  };
  const {data,error}=await db.rpc('hub_route_job_save_v1',args);
  if(error)return {error:'Körningen kunde inte sparas. Kontrollera datum, veckodagar och övriga fält.'};
  revalidatePath('/kpi/transportadministration/ruttplanering');
  return {saved:String(data)};
}