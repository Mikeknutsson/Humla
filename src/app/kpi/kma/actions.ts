'use server';

import {revalidatePath} from 'next/cache';
import {createClient} from '@/lib/supabase/server';

const kinds = ['avvikelse','tillbud','riskobservation','miljohandelse','skyddsrond','egenkontroll'] as const;
const priorities = ['lag','medel','hog','kritisk'] as const;
const statuses = ['ny','pagar','atgardad','stangd'] as const;
type Result = {ok:true} | {ok:false;error:string};

function textField(form:FormData,name:string,max:number):string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim().slice(0,max) : '';
}

function dateField(form:FormData,name:string):string | null {
  const value=textField(form,name,10);
  if(!value) return null;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value+'T12:00:00Z'))) return null;
  return value;
}

async function currentMember() {
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) return {db,user:null,member:null};
  const {data:member}=await db.from('hub_tenant_members').select('tenant_id,role')
    .eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
  return {db,user,member};
}

function parseChecklist(raw:string) {
  if(raw.length>16000) return null;
  try {
    const data:unknown=JSON.parse(raw);
    if(!Array.isArray(data)||data.length>30) return null;
    const valid=['ok','brist','ej_aktuell'];
    const entries=[];
    for (const item of data) {
      if(!item||typeof item!=='object') return null;
      const row=item as Record<string,unknown>;
      if(typeof row.label!=='string'||row.label.length>120||!valid.includes(String(row.result))) return null;
      entries.push({label:row.label, result:String(row.result), comment:typeof row.comment==='string'?row.comment.trim().slice(0,350):''});
    }
    return entries;
  } catch {return null;}
}

export async function createKmaReport(form:FormData):Promise<Result> {
  const {db,user,member}=await currentMember();
  if(!user||!member) return {ok:false,error:'Logga in i Humla för att rapportera.'};

  const kind=textField(form,'kind',32);
  const title=textField(form,'title',160);
  const severity=textField(form,'severity',16)||'medel';
  const date=dateField(form,'occurred_on');
  const description=textField(form,'description',4000);
  const inspection=kind==='skyddsrond'||kind==='egenkontroll';
  const checklist=parseChecklist(textField(form,'checklist',16000)||'[]');
  if(!kinds.includes(kind as typeof kinds[number])) return {ok:false,error:'Välj en rapporttyp.'};
  if(title.length<3) return {ok:false,error:'Ange en rubrik (minst tre tecken).'};
  if(!date) return {ok:false,error:'Ange ett giltigt datum.'};
  if(!priorities.includes(severity as typeof priorities[number])) return {ok:false,error:'Välj prioritet.'};
  if(!description && !inspection) return {ok:false,error:'Beskriv händelsen eller avvikelsen.'};
  if(!checklist || (inspection && (!checklist.length || checklist.some(x=>x.result==='brist' && !x.comment)))) {
    return {ok:false,error:'Fyll i alla kontrollpunkter. Skriv en kommentar för varje brist.'};
  }
  const {error}=await db.from('kma_reports').insert({
    tenant_id:member.tenant_id,reported_by:user.id,kind,title,severity,description,
    occurred_on:date,project_ref:textField(form,'project_ref',100),site:textField(form,'site',200),
    vehicle_ref:textField(form,'vehicle_ref',40),checklist,
  });
  if(error) {console.error('[kma] create failed',error.code);return {ok:false,error:'Rapporten kunde inte sparas. Försök igen.'};}
  revalidatePath('/kpi/kma');
  return {ok:true};
}

export async function updateKmaReport(form:FormData):Promise<Result> {
  const {db,user,member}=await currentMember();
  if(!user||!member) return {ok:false,error:'Du är inte inloggad.'};
  if(!['owner','supervisor','admin'].includes(member.role)) return {ok:false,error:'Du saknar rättighet att hantera åtgärder.'};

  const id=textField(form,'id',36);
  const status=textField(form,'status',20);
  const actionPlan=textField(form,'action_plan',4000);
  const responsible=textField(form,'responsible',160);
  const rawDue=textField(form,'due_on',10);
  const due=dateField(form,'due_on');
  if(!/^[a-f0-9-]{36}$/i.test(id)) return {ok:false,error:'Ogiltig rapport.'};
  if(!statuses.includes(status as typeof statuses[number])) return {ok:false,error:'Ogiltig status.'};
  if(rawDue && !due) return {ok:false,error:'Ogiltigt datum för åtgärd.'};
  if(status==='stangd' && !actionPlan) return {ok:false,error:'Beskriv utförd åtgärd innan rapporten stängs.'};
  const {data,error}=await db.from('kma_reports').update({
    status,action_plan:actionPlan,responsible,due_on:due,
  }).eq('id',id).eq('tenant_id',member.tenant_id).select('id').maybeSingle();
  if(error || !data) {
    console.error('[kma] update failed',error?.code);
    return {ok:false,error:error?.message?.includes('immutable')?'En stängd rapport kan inte ändras.':'Kunde inte uppdatera rapporten.'};
  }
  revalidatePath('/kpi/kma');
  return {ok:true};
}
