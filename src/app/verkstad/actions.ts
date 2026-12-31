'use server';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {createClient} from '@/lib/supabase/server';
import {navigationForMember} from '@/lib/hub/dashboard-navigation';
import {featureVisible} from '@/lib/hub/dashboard-features';

const route='/verkstad';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export type SaveState={error?:string};

async function access(){
 const db=await createClient();
 const {data:{user},error}=await db.auth.getUser();
 if(error||!user)redirect('/kpi/login');
 const {data:member,error:memberError}=await db.from('hub_tenant_members').select('tenant_id,role').eq('user_id',user.id).eq('status','active').maybeSingle();
 if(memberError||!member)return null;
 const navigation=await navigationForMember(db,member.tenant_id,member.role);
 if(!featureVisible(navigation,'workshop_workspace'))return null;
 return {db,tenantId:member.tenant_id,navigation};
}

export async function getWorkspace(){
 const context=await access();
 if(!context)return {allowed:false as const};
 const {data,error}=await context.db.rpc('hub_workshop_workspace_v1',{t:context.tenantId}).abortSignal(AbortSignal.timeout(15000));
 return {allowed:true as const,data,error,navigation:context.navigation};
}

export async function saveWorkshopCase(_state:SaveState,form:FormData):Promise<SaveState>{
 const context=await access();
 if(!context)return {error:'Du saknar behörighet att ändra verkstadsärenden.'};
 const field=(k:string)=>String(form.get(k)??'').trim();
 const id=field('id'),intent=field('intent'),revision=field('revision');
 if(!uuid.test(id)||!['create','update','adopt'].includes(intent)||(intent==='update'&&!/^[1-9]\d*$/.test(revision)))return {error:'Ogiltig arbetsorder. Ladda om sidan.'};
 const fields=Object.fromEntries(['title','description','asset_id','kind','priority','status','assignee','planned_start','due_on','resolution','actual_minutes','note'].map(k=>[k,field(k)]));
 if(intent!=='adopt'&&(!fields.title||fields.title.length>200||fields.description.length>5000||fields.resolution.length>5000||fields.note.length>5000))return {error:'Kontrollera titel och textfält.'};
 const {error}=await context.db.rpc('hub_workshop_case_save_v1',{t:context.tenantId,p_id:id,p_action:intent,p_revision:intent==='update'?Number(revision):null,p_fields:intent==='adopt'?{}:fields});
 if(error){
  if(error.code==='40001')return {error:'Någon annan har ändrat jobbet. Stäng och ladda om innan du sparar igen.'};
  if(error.code==='42501')return {error:'Du saknar behörighet till arbetsytan.'};
  if(['22023','23514','22P02','22007'].includes(error.code))return {error:'Kontrollera obligatoriska fält, ansvarig, planerade datum och avslutsbeskrivning. Återöppning kräver en kommentar.'};
  if(error.code==='P0002')return {error:'Arbetsordern finns inte längre i urvalet. Ladda om.'};
  return {error:'Ändringen kunde inte sparas. Kontrollera ärendet innan du försöker igen.'};
 }
 revalidatePath(route);
 redirect(route+'?case='+id+'&saved=1');
}

export async function getMaintenance(){
 const context=await access();
 if(!context)return {data:null,error:true};
 const {data,error}=await context.db.rpc('hub_workshop_maintenance_v1',{t:context.tenantId}).abortSignal(AbortSignal.timeout(15000));
 return {data,error};
}

export async function saveMaintenance(_state:SaveState,form:FormData):Promise<SaveState>{
 const context=await access();
 if(!context)return {error:'Du saknar behörighet.'};
 const field=(k:string)=>String(form.get(k)??'').trim();
 const id=field('id'),intent=field('intent'),revision=field('revision');
 if(!uuid.test(id)||!['create','update','complete','order','pause'].includes(intent)||(intent!=='create'&&!/^[1-9]\d*$/.test(revision)))return {error:'Ogiltig plan. Ladda om sidan.'};
 const fields=Object.fromEntries(['title','asset_id','kind','due_on','meter_type','due_meter','interval_months','interval_meter','warning_days','warning_meter','note','performed_on','performed_meter'].map(k=>[k,field(k)]));
 const {error}=await context.db.rpc('hub_workshop_maintenance_save_v1',{t:context.tenantId,p_id:id,p_action:intent,p_revision:intent==='create'?null:Number(revision),p_fields:fields});
 if(error){
  if(error.code==='40001')return {error:'Planen har ändrats av någon annan. Ladda om.'};
  if(error.code==='42501')return {error:'Du saknar behörighet.'};
  if(['22023','23514','22P02','22007','23502','22008'].includes(error.code))return {error:'Kontrollera datum, mätargräns, intervall och underlag. Kopplad arbetsorder behöver vara klar innan utfört kan registreras.'};
  return {error:'Planen kunde inte sparas. Kontrollera uppgifterna och försök igen.'};
 }
 revalidatePath(route);
 redirect(route+'?view=underhall&plan='+id+'&saved=1');
}
