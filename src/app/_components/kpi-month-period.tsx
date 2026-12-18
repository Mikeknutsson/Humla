"use client";
import {useEffect,useRef,useState,useTransition,type FormEvent} from 'react';
import {useKpiReportSelection} from './kpi-report-selection';
import {useRouter,useSearchParams} from 'next/navigation';
import {fiscalMonths,monthLabels,monthPeriodFromDates,monthPeriodQuery,parseMonthPeriod,previousYearDate,type MonthPeriod} from '@/lib/kpi/period';
import {KpiCostCenterFilter,KpiGroupFilter} from './kpi-cost-center-filter';
export function KpiMonthPeriod({period,costCenter,costCenters,groups=[],unitName,onReportChange,pathname='/kpi',showFilters=true,showDateRange=false}:{period:MonthPeriod;costCenter:string;costCenters:Array<{code:string;name:string}>;groups?:string[];unitName?:string;onReportChange?:(query:string)=>Promise<void>;pathname?:string;showFilters?:boolean;showDateRange?:boolean}) {
 const router=useRouter();const routeParams=useSearchParams();const selection=useKpiReportSelection();const params=new URLSearchParams(selection?.query??routeParams.toString());const [routePending,start]=useTransition();const pending=selection?.pending??routePending;
 const livePeriod=selection?parseMonthPeriod(params.get('fiscal_year')??String(period.fiscalYear),params.get('months')??period.months.join(','),new Date(),params.get('period_mode')??undefined):null;
 const [dateError,setDateError]=useState('');
 const [draft,setDraft]=useState({base:period,value:period});const [queueState,setQueued]=useState(false);
 const selected=livePeriod??(draft.base===period?draft.value:period);const queued=draft.base===period&&queueState;
 function setSelected(value:MonthPeriod){setDraft({base:period,value});}
 const monthTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>()=>{if(monthTimer.current!==null)clearTimeout(monthTimer.current);},[period]);
 function change(year:number,months:number[],center=selection?params.get('cost_center')??'':costCenter,mode?:'ytd') {
  if(monthTimer.current!==null){clearTimeout(monthTimer.current);monthTimer.current=null;}
  const next=parseMonthPeriod(String(year),months.join(','),new Date(),mode);
  setDateError('');setQueued(false);setSelected(next);
  const p=new URLSearchParams(params);p.delete('from');p.delete('to');p.delete('date_from');p.delete('date_to');p.delete('page');
  p.delete('period_mode');
  for(const [k,v] of new URLSearchParams(monthPeriodQuery(next)))p.set(k,v);
  if(center)p.set('cost_center',center);else p.delete('cost_center');
  if(selection){selection.change(p.toString());return;}
  start(async()=>{
   if(onReportChange){try{await onReportChange(p.toString());}catch{setSelected(period);}}
   else router.replace(pathname+'?'+p,{scroll:false});
  });
 }
 function changeCostCenter(center:string) {
  if(!showDateRange||!params.has('date_from')||!params.has('date_to')||selected.mode==='ytd'){
   change(selected.fiscalYear,selected.months,center,selected.mode);
   return;
  }
  const next=new URLSearchParams(params);
  next.delete('page');
  if(center)next.set('cost_center',center);else next.delete('cost_center');
  if(selection)selection.change(next.toString());
  else start(()=>router.replace(pathname+'?'+next,{scroll:false}));
 }
 function submitDateRange(event:FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const data=new FormData(event.currentTarget);
  const from=String(data.get('from')??'');
  const to=String(data.get('to')??'');
  const range=monthPeriodFromDates(from,to,new Date(),true);
  if(!range){
   setDateError('Välj ett giltigt datumintervall inom samma verksamhetsår (1 september till 31 augusti).');
   return;
  }
  setDateError('');
  const next=new URLSearchParams(params);
  next.delete('period_mode');
  next.delete('page');
  for(const [key,value] of new URLSearchParams(monthPeriodQuery(range)))next.set(key,value);
  next.set('date_from',from);
  next.set('date_to',to);
  if(selection)selection.change(next.toString());
  else start(()=>router.replace(pathname+'?'+next,{scroll:false}));
 }
 // Batch rapid month toggles before starting an expensive Hub report.
 // Once a request starts, lock the period controls to avoid concurrent queries.
 function toggleMonth(month:number) {
  const months=selected.months.includes(month)?selected.months.filter(x=>x!==month):fiscalMonths.filter(x=>selected.months.includes(x)||x===month);
  if(!months.length)return;
  if(selection){change(selected.fiscalYear,months,params.get('cost_center')??'');return;}
  setSelected({...selected,months});setQueued(true);
  if(monthTimer.current!==null)clearTimeout(monthTimer.current);
  monthTimer.current=setTimeout(()=>change(selected.fiscalYear,months),650);
 }
 const years=Array.from({length:Math.max(5,period.currentYear-selected.fiscalYear+2)},(_,i)=>Math.max(period.currentYear+1,selected.fiscalYear)-i);
 const customFrom=showDateRange&&selected.mode!=='ytd'?params.get('date_from'):null;
 const customTo=showDateRange&&selected.mode!=='ytd'?params.get('date_to'):null;
 const firstMonth=selected.months[0];
 const lastMonth=selected.months[selected.months.length-1];
 const rangeStart=new Date(Date.UTC(selected.fiscalYear+(firstMonth<9?1:0),firstMonth-1,1)).toISOString().slice(0,10);
 const rangeEnd=new Date(Date.UTC(selected.fiscalYear+(lastMonth<9?1:0),lastMonth,0)).toISOString().slice(0,10);
 const ytd=selected.fiscalYear<=period.currentYear?fiscalMonths.slice(0,fiscalMonths.indexOf(period.currentMonth)+1):[];
 function groupChange(value:string){const p=new URLSearchParams(params);if(value)p.set('group',value);else p.delete('group');for(const k of ['unit','vehicle','project','page'])p.delete(k);if(selection)selection.change(p.toString());else start(()=>router.push(pathname+'?'+p));}
 function clearObject(){const p=new URLSearchParams(params);for(const k of ['unit','vehicle','project','category','kind','source','page'])p.delete(k);if(!showDateRange){p.delete('date_from');p.delete('date_to');}if(selection)selection.change(p.toString());else start(()=>router.push(pathname+'?'+p));}
 return <section className="fiscal-period panel" aria-label="Periodväljare" aria-busy={pending||queued}>
  <div className="fiscal-controls"><label>Verksamhetsår<select aria-label="Verksamhetsår" value={selected.fiscalYear} disabled={!selection&&pending} onChange={e=>change(Number(e.target.value),selected.months,selection?params.get('cost_center')??'':costCenter,Number(e.target.value)<=period.currentYear?selected.mode:undefined)}>{years.map(y=><option key={y} value={y}>{y}/{y+1}</option>)}</select></label>
  {showFilters&&<><KpiCostCenterFilter value={selection?params.get('cost_center')??'':costCenter} options={costCenters} disabled={!selection&&(pending||queued)} onChange={changeCostCenter}/>
  <KpiGroupFilter value={params.get('group')??''} groups={groups} disabled={!selection&&(pending||queued)} onChange={groupChange}/></>}
  <div className="fiscal-shortcuts"><button disabled={!selection&&pending} onClick={()=>change(selected.fiscalYear,fiscalMonths)}>Hela verksamhetsåret</button><button aria-pressed={selected.mode==='ytd'} disabled={(!selection&&pending)||!ytd.length} title="Från 1 september till dagens datum, jämfört med samma datum föregående verksamhetsår" onClick={()=>change(selected.fiscalYear,ytd,selection?params.get('cost_center')??'':costCenter,'ytd')}>YTD · till idag</button><button disabled={!selection&&pending} onClick={()=>change(selected.fiscalYear,[selected.months.length===1?selected.months[0]:period.currentMonth])}>En månad</button></div></div>
  <span className="section-kicker">Period · klicka för att välja eller ta bort månader</span>
  <div className="fiscal-months">{fiscalMonths.map((m,i)=><button key={m} aria-pressed={selected.months.includes(m)} disabled={(!selection&&pending)||(selected.months.length===1&&selected.months.includes(m))} onClick={()=>toggleMonth(m)}>{monthLabels[i]} {selected.months.includes(m)?'✓':''}</button>)}</div>
  {showDateRange&&<form className="period-form" key={params.toString()} onSubmit={submitDateRange}>
   <label>Från datum<input type="date" name="from" required defaultValue={customFrom??rangeStart}/></label>
   <label>Till datum<input type="date" name="to" required defaultValue={customTo??selected.to??rangeEnd}/></label>
   <button type="submit" disabled={pending}>Visa datumintervall</button>
  </form>}
  {showDateRange&&dateError&&<p role="alert">{dateError}</p>}
  <p aria-live="polite">{pending?'Hämtar från Humla Hub…':queued?'Förbereder månadsurval…':customFrom&&customTo?`${customFrom} – ${customTo}`:selected.mode==='ytd'?`YTD ${selected.fiscalYear}-09-01 – ${selected.to} · jämförs med ${selected.fiscalYear-1}-09-01 – ${previousYearDate(selected.to!)}`:`${selected.months.map(m=>monthLabels[fiscalMonths.indexOf(m)]).join(' + ')} · ${selected.fiscalYear}/${selected.fiscalYear+1}`}</p>
  {(params.has('unit')||params.has('vehicle')||params.has('project')||params.has('category')||params.has('source'))&&<p>Detaljurval: {['unit','vehicle','project','category','source'].filter(k=>params.has(k)).map(k=>k==='unit'?`Enhet: ${unitName??'Vald ekonomisk enhet'}`:`${({vehicle:'Fordon',project:'Projekt',category:'Kategori',source:'Källa'} as Record<string,string>)[k]}: ${params.get(k)}`).join(' · ')} <button className="secondary" disabled={!selection&&(pending||queued)} onClick={clearObject}>Visa hela gruppen igen</button></p>}
 </section>;
}
