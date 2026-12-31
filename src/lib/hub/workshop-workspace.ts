/** Display groups for the existing Hub workshop orders (not operational status mutations). */
export type WorkspaceOrder = {
  id:string; order_number:string|null; title:string|null; description:string|null; vehicle:string|null;
  planned_start:string|null; planned_end:string|null; completed_at:string|null; linked_fault_count:number|null;
  updated_at:string|null; location:string|null;
};
export const workshopLanes = [
  {id:'late',label:'Passerat slutdatum',note:'Öppet efter planerat slutdatum'},
  {id:'week',label:'Denna vecka',note:'Planerat att starta senast på söndag'},
  {id:'upcoming',label:'Kommande',note:'Planerat efter denna vecka'},
  {id:'missing',label:'Komplettera planering',note:'Start- eller slutdatum saknas'},
] as const;
export type WorkshopLane = typeof workshopLanes[number]['id']|'done';
const dates = new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit',
});
export function localWorkshopDay(value:string|null|undefined) {
  if(!value||!Number.isFinite(Date.parse(value)))return null;
  return dates.format(new Date(value));
}
export function shiftDay(day:string,days:number) {
  return new Date(Date.parse(day+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
}
export function weekEnd(today:string) {
  const day=new Date(today+'T00:00:00Z').getUTCDay();
  return shiftDay(today,day===0?0:7-day);
}
export function orderLane(order:WorkspaceOrder,today:string):WorkshopLane {
  if(order.completed_at)return 'done';
  const start=localWorkshopDay(order.planned_start),end=localWorkshopDay(order.planned_end);
  if(end&&end<today)return 'late';
  if(!start||!end||end<start)return 'missing';
  return start<=weekEnd(today)?'week':'upcoming';
}
export function groupWorkshopOrders(orders:WorkspaceOrder[],today:string) {
  const result:Record<WorkshopLane,WorkspaceOrder[]>={late:[],week:[],upcoming:[],missing:[],done:[]};
  const since=shiftDay(today,-29);
  for(const order of orders){
    const lane=orderLane(order,today);
    if(lane==='done'){
      const completed=localWorkshopDay(order.completed_at);
      if(!completed||completed<since||completed>today)continue;
    }
    result[lane].push(order);
  }
  for(const lane of workshopLanes)result[lane.id].sort((a,b)=>{
    const date=(o:WorkspaceOrder)=>lane.id==='late'?(o.planned_end??'9999'):(o.planned_start??'9999');
    return date(a).localeCompare(date(b))||a.id.localeCompare(b.id);
  });
  result.done.sort((a,b)=>(b.completed_at??'').localeCompare(a.completed_at??'')||a.id.localeCompare(b.id));
  return result;
}
export function matchesWorkshopSearch(order:WorkspaceOrder,query:string){
  const words=query.trim().toLocaleLowerCase('sv-SE').split(/\s+/).filter(Boolean);
  const fields=[order.order_number,order.title,order.description,order.vehicle,order.location]
    .filter(Boolean).join(' ').toLocaleLowerCase('sv-SE');
  return words.every(word=>fields.includes(word));
}

export const caseStages = [
 {id:'new',label:'Inkommet',note:'Felanmälan och nya jobb'},
 {id:'planned',label:'Planerat',note:'Ansvarig och startdatum'},
 {id:'in_progress',label:'Pågår',note:'Arbete påbörjat'},
 {id:'waiting',label:'Väntar',note:'Reservdelar, besked eller externt arbete'},
] as const;
export type CaseStatus=typeof caseStages[number]['id']|'done'|'cancelled';
export const caseStatusLabels:Record<CaseStatus,string>={new:'Inkommet',planned:'Planerat',in_progress:'Pågår',waiting:'Väntar',done:'Klart',cancelled:'Avbrutet'};
export const priorityLabels={low:'Låg',normal:'Normal',high:'Hög',critical:'Akut'} as const;
export const kindLabels={fault:'Felanmälan',service:'Service',inspection:'Besiktning / kontroll',repair:'Reparation',other:'Övrigt'} as const;
export type Asset={id:string;label:string;type:'Vehicle'|'Unit';reference:string|null;make:string|null;model:string|null;active:boolean;selectable:boolean;department:string|null;meter:string|null;meter_type:string|null};
export type Member={id:string;name:string;active:boolean};
export type CaseHistory={id:number;at:string;kind:'created'|'adopted'|'updated';note:string;status:CaseStatus;priority:keyof typeof priorityLabels;actor:string;snapshot:Record<string,unknown>};
export type WorkshopCase={order_id:string;number:string|null;asset_id:string|null;asset_label:string|null;source:'humla'|'fordonskontrollen';title:string;description:string;kind:keyof typeof kindLabels;priority:keyof typeof priorityLabels;status:CaseStatus;assignee:string|null;planned_start:string|null;due_on:string|null;actual_minutes:number|null;resolution:string;created_at:string;updated_at:string;completed_at:string|null;revision:number;history:CaseHistory[]};
export type ImportedOrder={id:string;number:string|null;title:string|null;description:string|null;asset_id:string|null;asset_label:string|null;planned_start:string|null;due_on:string|null;completed_at:string|null;fault_count:number|null};
export type WorkspaceData={assets:Asset[];members:Member[];cases:WorkshopCase[];imported:ImportedOrder[]};
export const isClosed=(status:CaseStatus)=>status==='done'||status==='cancelled';
export const isLate=(c:WorkshopCase,today:string)=>!isClosed(c.status)&&Boolean(c.due_on&&c.due_on<today);
export function compareCases(a:WorkshopCase,b:WorkshopCase){
 const ranks={critical:0,high:1,normal:2,low:3};
 return ranks[a.priority]-ranks[b.priority]||(a.due_on??'9999').localeCompare(b.due_on??'9999')||b.updated_at.localeCompare(a.updated_at)||a.order_id.localeCompare(b.order_id);
}
export function matchesText(parts:(string|null|undefined)[],query:string){
 const source=parts.filter(Boolean).join(' ').toLocaleLowerCase('sv-SE');
 return query.trim().toLocaleLowerCase('sv-SE').split(/\s+/).filter(Boolean).every(word=>source.includes(word));
}
