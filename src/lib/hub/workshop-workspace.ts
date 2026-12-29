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
