import type {RouteOpportunity} from './route-opportunities';

export type WeekStop = {
  id:string; job: Pick<RouteOpportunity,'title'|'origin'|'destination'|'date'|'timeStart'|'timeEnd'|'vehicle'|'targetPricePerTon'> & {source:RouteOpportunity['source']|'empty'};
  income:string; tons:string; service:string; locked:boolean;
};
export type WeekLeg = {miles:number; minutes:number};
export type DaySettings = {start:string; end:string; departure:string};
export type LegLookup = (from:string,to:string)=>WeekLeg|null;
export const weekDate = (date:string, days:number) => new Date(Date.parse(date+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
export function weekMonday(date:string) {
  return weekDate(date,-((new Date(date+'T12:00:00Z').getUTCDay()+6)%7));
}
export const fixedDate = (stop:WeekStop) => ['fixed','known','humla'].includes(stop.job.source);
export const routeAmount = (value:string) => {
  const clean=value.trim().replace(',','.');
  return clean && /^\d+(?:\.\d+)?$/.test(clean) && Number.isFinite(Number(clean)) ? Number(clean) : null;
};
export function stopIncome(stop:WeekStop) {
  if(stop.job.source==='empty')return 0;
  const amount=routeAmount(stop.income);
  const tons=routeAmount(stop.tons);
  return amount ?? (stop.job.source==='stena' && tons!==null && stop.job.targetPricePerTon!==null
    ? tons*stop.job.targetPricePerTon : null);
}
function minute(time:string|null) {
  const match=time?.match(/^(\d\d):(\d\d)/);
  return match && Number(match[1])<24 && Number(match[2])<60 ? Number(match[1])*60+Number(match[2]) : null;
}
export function estimateDay(stops:WeekStop[],settings:DaySettings,leg:LegLookup) {
  const departure=minute(settings.departure);
  if(departure===null)return null;
  let clock=departure, place=settings.start, loaded=0, empty=0, driving=0, waiting=0, violations=0;
  const timeline:{id:string; start:number; finish:number; emptyMiles:number; late:boolean}[]=[];
  for(const stop of stops){
    const approach=leg(place,stop.job.origin), trip=leg(stop.job.origin,stop.job.destination);
    const service=routeAmount(stop.service);
    if(!approach||!trip||service===null)return null;
    const early=minute(stop.job.timeStart), deadline=minute(stop.job.timeEnd);
    clock+=approach.minutes;
    if(early!==null&&clock<early){waiting+=early-clock;clock=early;}
    const start=clock;
    clock+=trip.minutes+service;
    const late=deadline!==null&&clock>deadline;
    if(late)violations++;
    const emptyMiles=approach.miles+(stop.job.source==='empty'?trip.miles:0);
    empty+=emptyMiles;
    if(stop.job.source!=='empty')loaded+=trip.miles;
    driving+=approach.minutes+trip.minutes;
    timeline.push({id:stop.id,start,finish:clock,emptyMiles,late});
    place=stop.job.destination;
  }
  const closing=leg(place,settings.end);
  if(!closing)return null;
  return {loaded,empty:empty+closing.miles,driving:driving+closing.minutes,
    elapsed:clock+closing.minutes-departure,waiting,violations,timeline,closing};
}
export function bestDayOrder(stops:WeekStop[],settings:DaySettings,leg:LegLookup) {
  let best=stops, result=estimateDay(stops,settings,leg);
  const consider=(order:WeekStop[])=>{
    const current=estimateDay(order,settings,leg);
    if(!current)return;
    if(!result || current.violations<result.violations || (current.violations===result.violations &&
      (current.empty<result.empty-0.001 || (Math.abs(current.empty-result.empty)<=0.001&&current.elapsed<result.elapsed)))){
      best=order;result=current;
    }
  };
  const free=stops.filter(stop=>!stop.locked);
  if(free.length>7)return {order:best,result};
  const walk=(chosen:WeekStop[],remaining:WeekStop[])=>{
    if(!remaining.length){
      let index=0;
      consider(stops.map(stop=>stop.locked?stop:chosen[index++]));
      return;
    }
    remaining.forEach((stop,index)=>walk([...chosen,stop],remaining.filter((_,i)=>i!==index)));
  };
  walk([],free);
  return {order:best,result};
}

export type PlannedDay = {stops:WeekStop[]; settings:DaySettings};

export function connectedDay(days:Record<string,PlannedDay>,dates:string[],date:string,fallback:DaySettings) {
  const day=days[date]??{settings:fallback,stops:[]};
  const index=dates.indexOf(date);
  const previous=dates.slice(0,index).reverse().map(key=>days[key]).find(day=>day?.stops.length);
  const hasNext=dates.slice(index+1).some(key=>days[key]?.stops.length);
  return {...day.settings,
    start:day.settings.start.trim()||previous?.settings.end.trim()||previous?.stops.at(-1)?.job.destination||'Pukavik',
    end:day.settings.end.trim()||(hasNext?day.stops.at(-1)?.job.destination:undefined)||'Pukavik',
  };
}

export function compareExtraLoad(baseline:ReturnType<typeof estimateDay>[],alternative:ReturnType<typeof estimateDay>[]) {
  if(baseline.some(r=>!r)||alternative.some(r=>!r))return null;
  const before=baseline.filter(r=>r!==null), after=alternative.filter(r=>r!==null);
  if(after.reduce((sum,r)=>sum+r.violations,0)>before.reduce((sum,r)=>sum+r.violations,0))return null;
  if(after.some((r,i)=>r.timeline.some(stop=>stop.late&&!before[i]?.timeline.find(prior=>prior.id===stop.id)?.late)))return null;
  const change=(value:(result:NonNullable<ReturnType<typeof estimateDay>>)=>number)=>
    after.reduce((sum,r)=>sum+value(r),0)-before.reduce((sum,r)=>sum+value(r),0);
  return {miles:change(r=>r.loaded+r.empty),empty:change(r=>r.empty),minutes:change(r=>r.elapsed),
    paidHours:change(r=>Math.max(8,r.elapsed/60))};
}
