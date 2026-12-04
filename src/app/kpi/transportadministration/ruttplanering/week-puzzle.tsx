'use client';

import {useEffect,useRef,useState,type DragEvent} from 'react';
import {googleReturnRouteMatrix} from '@/app/_components/google-address-field';
import {useGoogleMapsKey} from '@/app/_components/google-maps-provider';
import {bestDayOrder,compareExtraLoad,connectedDay,estimateDay,fixedDate,routeAmount,stopIncome,weekDate,weekMonday,type DaySettings,type WeekLeg,type WeekStop} from '@/lib/hub/route-week';
import type {RouteOpportunity} from '@/lib/hub/route-opportunities';
import styles from './workspace.module.css';

type Day = {stops:WeekStop[]; settings:DaySettings};
type Draft = {vehicleRate:string; driverRate:string; days:Record<string,Day>};
type Result = NonNullable<ReturnType<typeof estimateDay>>;
type Suggestion={job:RouteOpportunity; change:NonNullable<ReturnType<typeof compareExtraLoad>>; nextArrival?:number};
const makeStop=(job:RouteOpportunity):WeekStop=>({id:job.id,job,income:'',tons:'',service:'30',locked:['fixed','known','humla'].includes(job.source)});
type Drag = {type:'bank';id:string}|{type:'stop';id:string;day:string};
const blank:Draft={vehicleRate:'',driverRate:'',days:{}};
const defaults:DaySettings={start:'',end:'',departure:'06:00'};
const labels={stena:'Stena · potentiellt',known:'Känt lass',fixed:'Fast körning',humla:'Humla-order',flexible:'Avtal utan fast dag',empty:'Tomsträcka'};
const number=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:1});
const format=(v:number)=>number.format(v);
const hours=(v:number)=>format(v/60)+' h';
const money=(v:number|null)=>v===null?'–':format(v)+' kr';
const time=(v:number)=>[Math.floor(v/60),Math.floor(v%60)].map(n=>String(n).padStart(2,'0')).join(':');
const dayLabel=new Intl.DateTimeFormat('sv-SE',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
const normal=(s:string)=>s.trim().toLocaleLowerCase('sv-SE');
const edge=(from:string,to:string)=>JSON.stringify([normal(from),normal(to)]);
const address=(s:string)=>/^NO-/i.test(s)?s.replace(/^NO-/i,'')+', Norge':/^DK-/i.test(s)?s.replace(/^DK-/i,'')+', Danmark':
  /\b(sverige|norge|danmark|finland|sweden|norway|denmark)\b/i.test(s)?s:s+', Sverige';
const dayFor=(draft:Draft,date:string)=>draft.days[date]??{settings:defaults,stops:[]};

export default function WeekPuzzle({jobs,today,storageScope,reportError}:{
  jobs:RouteOpportunity[];today:string;storageScope:string;reportError:string|null;
}){
  const key=useGoogleMapsKey();
  const [week,setWeek]=useState(()=>weekMonday(today));
  const [vehicle,setVehicle]=useState('');
  const [vehicleInput,setVehicleInput]=useState('');
  const [draft,setDraft]=useState<Draft>(blank);
  const [hydrated,setHydrated]=useState(false);
  const [search,setSearch]=useState('');
  const [source,setSource]=useState('all');
  const [selectedDay,setSelectedDay]=useState(today);
  const [message,setMessage]=useState('');
  const [empty,setEmpty]=useState({origin:'',destination:''});
  const [busy,setBusy]=useState(false);
  const [suggestionPrices,setSuggestionPrices]=useState<Record<string,{income:string;tons:string}>>({});
  const [suggestions,setSuggestions]=useState<{date:string;index:number;options:Suggestion[]}|null>(null);
  const [results,setResults]=useState<Record<string,Result|null>>({});
  const drag=useRef<Drag|null>(null);
  const cache=useRef(new Map<string,WeekLeg>());
  const dates=Array.from({length:7},(_,i)=>weekDate(week,i));
  const storageKey='humla:week-puzzle:v1:'+storageScope+':'+normal(vehicle)+':'+week;
  useEffect(()=>{
    try{
      const data=localStorage.getItem(storageKey);
      setDraft(data?JSON.parse(data) as Draft:blank);
    }catch{setDraft(blank);}
    setHydrated(true);
  },[storageKey]);

  const validDay=dates.includes(selectedDay)?selectedDay:dates[0];
  const stops=dates.flatMap(date=>dayFor(draft,date).stops);
  const available=jobs.filter(job=> job.status!=='cancelled' &&
    (job.source==='flexible'||dates.includes(job.date)) &&
    (source==='all'||source===job.source) &&
    (!search.trim()||normal([job.title,job.origin,job.destination,job.customer,job.reference,job.vehicle].join(' ')).includes(normal(search))));
  const bank=[...new Map(available.map(job=>[job.source==='flexible'?job.reference??job.id:job.id,job])).values()];
  function update(next:Draft, datesChanged:string[]=[]){
    setDraft(next);
    if(datesChanged.length){setResults({});setSuggestions(null);}
    try{localStorage.setItem(storageKey,JSON.stringify(next));}catch{setMessage('Veckan kunde inte sparas i webbläsaren.');}
  }
  function changeDay(date:string,day:Day, invalidate=true){
    update({...draft,days:{...draft.days,[date]:day}},invalidate?[date]:[]);
  }
  function navigate(nextWeek:string,nextVehicle=vehicle){
    if(nextWeek===week&&nextVehicle===vehicle)return;
    setHydrated(false);setWeek(nextWeek);setVehicle(nextVehicle);setResults({});setSuggestions(null);setMessage('');
  }
  function startDrag(event:DragEvent,data:Drag){
    drag.current=data;event.dataTransfer.setData('text/plain',data.id);
    event.dataTransfer.effectAllowed=data.type==='bank'?'copy':'move';
  }
  function place(data:Drag,date:string,index?:number,pricing?:{income:string;tons:string}){
    if(busy||!hydrated)return;
    const origin=data.type==='stop'?dayFor(draft,data.day):null;
    const job=data.type==='bank'?jobs.find(job=>job.id===data.id):null;
    const stop=origin?.stops.find(stop=>stop.id===data.id)??(job?makeStop(job):null);
    if(!stop)return;
    if(fixedDate(stop)&&stop.job.date!==date){setMessage('Den här körningen är daterad till '+stop.job.date+'.');return;}
    if(data.type==='bank'&&stop.job.source!=='flexible'&&stops.some(item=>item.id===stop.id)){
      setMessage('Körningen finns redan i veckan. Dra den från dagen för att flytta den.');return;
    }
    const target=dayFor(draft,date);
    const remaining=target.stops.filter(item=>item.id!==stop.id||data.type==='bank');
    const insertion=index===undefined?remaining.length:target.stops.slice(0,index).filter(item=>item.id!==stop.id).length;
    const planned={...stop,...pricing};
    remaining.splice(insertion,0,data.type==='bank'&&stop.job.source==='flexible'?{...planned,id:crypto.randomUUID()}:planned);
    const days={...draft.days};
    if(data.type==='stop'&&data.day!==date&&origin)days[data.day]={...origin,stops:origin.stops.filter(item=>item.id!==stop.id)};
    days[date]={...target,stops:remaining};
    setMessage('');update({...draft,days},[date,...(data.type==='stop'?[data.day]:[])]);
  }
  function drop(event:DragEvent,date:string,index?:number){
    event.preventDefault();event.stopPropagation();
    if(drag.current)place(drag.current,date,index);
    drag.current=null;
  }
  function addEmpty(){
    if(!empty.origin.trim()||!empty.destination.trim())return;
    const day=dayFor(draft,validDay);
    const stop:WeekStop={id:crypto.randomUUID(),job:{...empty,title:'Tomsträcka',source:'empty',date:validDay,
      timeStart:null,timeEnd:null,vehicle:null,targetPricePerTon:null},income:'',tons:'',service:'0',locked:false};
    changeDay(validDay,{...day,stops:[...day.stops,stop]});
    setEmpty({origin:'',destination:''});
  }
  const leg=(from:string,to:string)=>normal(from)===normal(to)?{miles:0,minutes:0}:cache.current.get(edge(from,to))??null;
  async function loadLegs(mapsKey:string,stops:WeekStop[],settings:DaySettings,optimize=false){
    const needs=new Map<string,Set<string>>();
    const request=(from:string,to:string)=>{
      if(normal(from)===normal(to)||cache.current.has(edge(from,to)))return;
      if(!needs.has(from))needs.set(from,new Set());
      needs.get(from)!.add(to);
    };
    let last=settings.start;
    for(const stop of stops){
      request(last,stop.job.origin);request(stop.job.origin,stop.job.destination);last=stop.job.destination;
    }
    request(last,settings.end);
    if(optimize)for(const from of [settings.start,...stops.map(s=>s.job.destination)])
      for(const to of [settings.end,...stops.map(s=>s.job.origin)])request(from,to);
    for(const [from,targets] of needs){
      const values=[...targets];
      for(let index=0;index<values.length;index+=10){
        const slice=values.slice(index,index+10);
        const found=await googleReturnRouteMatrix(mapsKey,{address:address(from)},slice.map(to=>({address:address(to)})));
        found.forEach((value,i)=>{
          const miles=Number(value?.miles),minutes=Number(value?.driveMinutes);
          if(value?.miles&&value.driveMinutes&&Number.isFinite(miles)&&Number.isFinite(minutes)&&miles>=0&&minutes>=0)
            cache.current.set(edge(from,slice[i]),{miles,minutes:Math.ceil(Math.max(minutes*1.15,miles*10/65*60))});
        });
      }
    }
  }

  async function findNextLoad(date:string,index:number){
    if(!key){setMessage('Google Maps behöver vara anslutet för att söka nästa lass.');return;}
    setSuggestions(null);setSuggestionPrices({});setBusy(true);setMessage('');
    const day=dayFor(draft,date);
    const nextDate=dates.slice(dates.indexOf(date)+1).find(day=>dayFor(draft,day).stops.length);
    const anchor=day.stops[index]??(nextDate?dayFor(draft,nextDate).stops[0]:undefined);
    const compareDates=nextDate?[date,nextDate]:[date];
    async function estimate(days:Draft['days']){
      const results=[];
      for(const keyDate of compareDates){
        const planned=days[keyDate];
        const settings=connectedDay(days,dates,keyDate,defaults);
        await loadLegs(key!,planned.stops,settings);
        const route=estimateDay(planned.stops,settings,leg);
        const [h,m]=settings.departure.split(':').map(Number);
        results.push(route&&h*60+m+route.elapsed<=1440?route:null);
      }
      return results;
    }
    try{
      const used=new Set(stops.map(stop=>stop.id));
      const options=[...new Map(jobs.filter(job=>job.status!=='cancelled'&&!used.has(job.id)&&
        (!job.vehicle||!vehicle||normal(job.vehicle)===normal(vehicle))&&
        (job.source==='flexible'||job.date===date)).map(job=>[job.source==='flexible'?job.reference??job.id:job.id,job])).values()]
        .filter(job=>job.source!=='flexible'||anchor||!/flis/i.test(job.title+' '+job.goods))
        .slice(0,30);
      const baseline=await estimate(draft.days);
      if(baseline.some(r=>!r)){setMessage('Dagens eller nästa planerade rutt behöver kompletta vägsträckor och tider för att jämföra nya lass.');return;}
      const ranked:Suggestion[]=[];
      for(const job of options){
        const updated=[...day.stops];
        updated.splice(index,0,makeStop(job));
        const candidate=await estimate({...draft.days,[date]:{...day,stops:updated}});
        const change=compareExtraLoad(baseline,candidate);
        if(!change)continue;
        const nextArrival=anchor?candidate.flatMap(result=>result?.timeline??[]).find(stop=>stop.id===anchor.id)?.start:undefined;
        ranked.push({job,change,nextArrival});
      }
      ranked.sort((a,b)=>a.change.empty-b.change.empty||a.change.minutes-b.change.minutes);
      setSuggestions({date,index,options:ranked.slice(0,6)});
    }catch{setMessage('Vägsträckorna kunde inte läsas för sökningen. Försök igen.');}
    finally{setBusy(false);}
  }
  async function calculate(only?:string,optimize=false){
    if(!key){setMessage('Google Maps behöver vara anslutet för att beräkna vägsträckorna.');return;}
    setBusy(true);setMessage('');
    const nextDays={...draft.days};
    const computed:Record<string,Result|null>={};
    try{
      for(const date of only?[only]:dates){
        const {stops}=dayFor({ ...draft, days:nextDays },date);
        const settings=connectedDay(nextDays,dates,date,defaults);
        if(!stops.length)continue;
        if(!settings.start.trim()||!settings.end.trim()){computed[date]=null;continue;}
        const doOptimize=optimize&&stops.filter(stop=>!stop.locked).length<=7&&stops.length<=12;
        if(optimize&&!doOptimize)setMessage('Automatisk ordning kan beräknas för högst sju olåsta körningar och tolv körningar totalt per dag.');
        await loadLegs(key,stops,settings,doOptimize);
        if(doOptimize){
          const best=bestDayOrder(stops,settings,leg);
          const proposed={...nextDays,[date]:{...dayFor(draft,date),stops:best.order}};
          const updatedSettings=connectedDay(proposed,dates,date,defaults);
          await loadLegs(key,best.order,updatedSettings);
          const updatedResult=estimateDay(best.order,updatedSettings,leg);
          const originalResult=estimateDay(stops,settings,leg);
          if(updatedResult&&(!originalResult||updatedResult.violations<=originalResult.violations)){
            nextDays[date]=proposed[date];computed[date]=updatedResult;
          }else computed[date]=originalResult;
        }else computed[date]=estimateDay(stops,settings,leg);
      }
      if(optimize){update({...draft,days:nextDays});setSuggestions(null);}
      setResults(previous=>optimize?computed:{...previous,...computed});
    }catch{setMessage('Vägsträckorna kunde inte beräknas just nu. Kontrollera adresser och försök igen.');}
    finally{setBusy(false);}
  }
  const kmCost=routeAmount(draft.vehicleRate),hourCost=routeAmount(draft.driverRate);
  const cost=(r:Result)=>kmCost===null||hourCost===null?null:(r.loaded+r.empty)*kmCost+Math.max(8,r.elapsed/60)*hourCost;
  const income=stops.reduce((sum,stop)=>sum+(stopIncome(stop)??0),0);
  const unpriced=stops.filter(stop=>stopIncome(stop)===null).length;
  const populated=dates.filter(date=>dayFor(draft,date).stops.length);
  const evaluated=populated.flatMap(date=>results[date]?[results[date]]:[]);
  const complete=populated.length>0&&evaluated.length===populated.length;
  const totalCost=complete&&kmCost!==null&&hourCost!==null?evaluated.reduce((sum,r)=>sum+cost(r)!,0):null;
  return <section className={styles.puzzle}>
    <header className={styles.hero}><div><h2>Veckopusslet</h2><p>Dra körningar från banken till rätt dag. Beräkna veckan eller låt Humla föreslå ordningen på en enskild dag.</p></div></header>
    <div className={styles.puzzleStats}><span>Intäkt <strong>{money(income)}</strong>{unpriced>0&&<small>{unpriced} utan pris</small>}</span>
      <span>Kostnad <strong>{money(totalCost)}</strong></span><span>Resultat <strong>{money(totalCost===null||unpriced?null:income-totalCost)}</strong></span>
      <span>Sträcka <strong>{complete?format(evaluated.reduce((a,r)=>a+r.loaded+r.empty,0))+' mil':'–'}</strong></span>
      <span>Planerad tid <strong>{complete?hours(evaluated.reduce((a,r)=>a+r.elapsed,0)):'–'}</strong></span></div>
    <fieldset className={styles.puzzleFieldset} disabled={busy||!hydrated}>
      <div className={styles.puzzleToolbar}>
        <label>Vecka<input type="date" value={week} onChange={e=>{if(e.target.value)navigate(weekMonday(e.target.value));}}/></label>
        <label>Bil<input list="puzzle-vehicles" placeholder="Välj eller skriv regnummer" value={vehicleInput} maxLength={32}
          onChange={e=>setVehicleInput(e.target.value.toUpperCase())} onKeyDown={e=>{
            if(e.key==='Enter'){e.preventDefault();navigate(week,vehicleInput.trim());}
          }}/></label>
        {vehicleInput.trim()!==vehicle&&<button type="button" className="secondary" onClick={()=>navigate(week,vehicleInput.trim())}>Byt bil</button>}
        <datalist id="puzzle-vehicles">{[...new Set(jobs.flatMap(job=>job.vehicle?[job.vehicle]:[]))].map(reg=><option key={reg} value={reg}/>)}</datalist>
        <label>Fordonskostnad (kr/mil)<input inputMode="decimal" value={draft.vehicleRate} onChange={e=>update({...draft,vehicleRate:e.target.value})}/></label>
        <label>Chaufförskostnad (kr/tim)<input inputMode="decimal" value={draft.driverRate} onChange={e=>update({...draft,driverRate:e.target.value})}/></label>
        <button type="button" disabled={!stops.length} onClick={()=>void calculate()}>Beräkna veckan</button>
        <button type="button" className="secondary" disabled={!stops.length} onClick={()=>void calculate(undefined,true)}>Optimera veckan</button>
      </div>
      <p className={styles.puzzleHint}>Plan för {vehicle||'bil utan registreringsnummer'}. Utkast sparas i den här webbläsaren per bil och vecka. Kalkylen använder minst åtta betalda timmar per kördag. Bärighet, raster och vila kontrolleras inför bokning.</p>
      <div className={styles.puzzleGrid}>
        <aside className={styles.puzzleBank}><h3>Körningar att lägga in</h3>
          <label>Sök<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Kund, ort eller uppdrag"/></label>
          <label>Källa<select value={source} onChange={e=>setSource(e.target.value)}><option value="all">Alla</option>{Object.entries(labels).filter(([value])=>value!=='empty').map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
          <label>Lägg till på<select value={validDay} onChange={e=>setSelectedDay(e.target.value)}>{dates.map(day=><option key={day} value={day}>{dayLabel.format(new Date(day+'T12:00Z'))}</option>)}</select></label>
          {reportError&&(source==='all'||source==='stena')&&<small>{reportError}</small>}
          <div className={styles.puzzleBankList}>{bank.map(job=><article key={job.id} draggable onDragStart={e=>startDrag(e,{type:'bank',id:job.id})} onDragEnd={()=>{drag.current=null;}}>
            <small>{labels[job.source]}{job.source!=='flexible'?' · '+job.date:''}</small>
            <strong>{job.origin} → {job.destination}</strong><span>{job.title}</span>
            <button type="button" className="secondary" onClick={()=>place({type:'bank',id:job.id},['fixed','known','humla'].includes(job.source)?job.date:validDay)}>Lägg till</button>
          </article>)}{!bank.length&&<p>Inga körningar matchar.</p>}</div>
          <details><summary>Lägg till tomsträcka</summary>
            <label>Från<input maxLength={160} value={empty.origin} onChange={e=>setEmpty({...empty,origin:e.target.value})}/></label>
            <label>Till<input maxLength={160} value={empty.destination} onChange={e=>setEmpty({...empty,destination:e.target.value})}/></label>
            <button type="button" onClick={addEmpty}>Lägg till tomsträcka</button>
          </details>
        </aside>
        <div className={styles.puzzleDays}>{dates.map(date=>{
          const day=dayFor(draft,date), result=results[date];
          const routeSettings=connectedDay(draft.days,dates,date,defaults);
          const dayIncome=day.stops.reduce((sum,stop)=>sum+(stopIncome(stop)??0),0);
          const missingPrice=day.stops.some(stop=>stopIncome(stop)===null);
          return <section className={styles.puzzleDay} key={date} onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,date)}>
            <header><h3>{dayLabel.format(new Date(date+'T12:00Z'))}</h3>
              <small>{day.stops.length?money(dayIncome)+(missingPrice?' · pris saknas':''):'Ingen körning'}</small></header>
            <p className={styles.puzzleHint}>{routeSettings.start} → {routeSettings.end}</p>
            <details><summary>Start, slut och avresa</summary>
              {(['start','end','departure'] as const).map((field,index)=><label key={field}>{['Startplats','Slutplats','Avresa'][index]}
                <input type={field==='departure'?'time':'text'} maxLength={160} placeholder={routeSettings[field]} value={day.settings[field]}
                  onChange={e=>changeDay(date,{...day,settings:{...day.settings,[field]:e.target.value}})}/></label>)}
            </details>
            {day.stops.map((stop,index)=>{
              const timing=result?.timeline.find(row=>row.id===stop.id);
              return <article className={styles.puzzleStop} data-source={stop.job.source} key={stop.id} draggable
                onDragStart={e=>startDrag(e,{type:'stop',id:stop.id,day:date})} onDragEnd={()=>{drag.current=null;}}
                onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,date,index)}>
                <small>{labels[stop.job.source]}</small><strong>{stop.job.origin} → {stop.job.destination}</strong>
                {stop.job.source==='stena'&&!jobs.some(job=>job.id===stop.id)&&<small className={styles.warning}>Saknas i aktuell anbudsrapport</small>}
                {stop.job.source==='stena'&&stop.job.date!==date&&<small className={styles.warning}>Anbudsdatum {stop.job.date} · kontrollera datumflytt</small>}
                {stop.job.vehicle&&vehicle&&normal(stop.job.vehicle)!==normal(vehicle)&&<small className={styles.warning}>Angiven bil {stop.job.vehicle}</small>}
                {timing&&<small>{time(timing.start)}–{time(timing.finish)} · {format(timing.emptyMiles)} tommil{timing.late?' · utanför tidsfönster':''}</small>}
                <details><summary>{stopIncome(stop)===null?'Pris och tid':money(stopIncome(stop))+' · ändra'}</summary>
                  {stop.job.source!=='empty'&&<label>Intäkt (kr)<input inputMode="decimal" value={stop.income} onChange={e=>changeDay(date,{...day,stops:day.stops.map(s=>s.id===stop.id?{...s,income:e.target.value}:s)},false)}/></label>}
                  {stop.job.source==='stena'&&stop.job.targetPricePerTon!==null&&<label>Ton × målpris {format(stop.job.targetPricePerTon)} kr/ton<input inputMode="decimal" value={stop.tons} onChange={e=>changeDay(date,{...day,stops:day.stops.map(s=>s.id===stop.id?{...s,tons:e.target.value}:s)},false)}/></label>}
                  <label>Lastning/lossning (min)<input inputMode="decimal" value={stop.service} onChange={e=>changeDay(date,{...day,stops:day.stops.map(s=>s.id===stop.id?{...s,service:e.target.value}:s)})}/></label>
                  <label className={styles.puzzleCheck}><input type="checkbox" checked={stop.locked} onChange={e=>changeDay(date,{...day,stops:day.stops.map(s=>s.id===stop.id?{...s,locked:e.target.checked}:s)},false)}/> Behåll plats vid optimering</label>
                  <label>Flytta till<select value={date} onChange={e=>place({type:'stop',id:stop.id,day:date},e.target.value)} disabled={fixedDate(stop)}>{dates.map(day=><option key={day} value={day}>{dayLabel.format(new Date(day+'T12:00Z'))}</option>)}</select></label>
                  <div className={styles.puzzleButtons}>
                    <button type="button" className="secondary" title="Flytta upp" disabled={index===0} onClick={()=>place({type:'stop',id:stop.id,day:date},date,index-1)}>↑</button>
                    <button type="button" className="secondary" title="Flytta ned" disabled={index===day.stops.length-1} onClick={()=>place({type:'stop',id:stop.id,day:date},date,index+2)}>↓</button>
                    <button type="button" className="secondary" onClick={()=>changeDay(date,{...day,stops:day.stops.filter(s=>s.id!==stop.id)})}>Ta bort</button>
                  </div>
                  <button type="button" className="secondary" onClick={()=>void findNextLoad(date,index+1)}>Hitta nästa lass här</button>
                </details>
              </article>;
            })}
            {day.stops.length?<div className={styles.puzzleButtons}><button type="button" className="secondary" onClick={()=>void calculate(date)}>Beräkna</button>
              <button type="button" className="secondary" onClick={()=>void calculate(date,true)}>Optimera</button>
              <button type="button" onClick={()=>void findNextLoad(date,day.stops.length)}>Hitta nästa lass</button></div>:<p className={styles.puzzleTarget}>Släpp körning här</p>}
            {result&&<div className={styles.puzzleResult}>
              <strong>{format(result.loaded+result.empty)} mil · {hours(result.elapsed)}</strong>
              <small>{format(result.empty)} tommil · {hours(result.driving)} körning{result.waiting>0?' · '+hours(result.waiting)+' väntan':''}</small>
              <small>Kostnad {money(cost(result))} · Resultat {money(missingPrice||cost(result)===null?null:dayIncome-cost(result)!)}</small>
              {(result.violations>0||result.elapsed+Number(day.settings.departure.slice(0,2))*60+Number(day.settings.departure.slice(3))>1440)&&<small className={styles.warning}>Kontrollera tidsfönster och dygnsgräns.</small>}
            </div>}
            {result===null&&<small className={styles.warning}>Underlag för hela dagen saknas. Kontrollera orter, avresetid och lastning/lossning.</small>}
          </section>;
        })}</div>
      </div>
    </fieldset>
    {suggestions&&<section className={styles.listCard}>
      <h3>Nästa lass · {suggestions.date}</h3>
      <p>Jämfört med din plan. Förslagen bygger på kör- och hanteringstid. Kontrollera raster, vila och tillgänglighet.</p>
      {!suggestions.options.length&&<p>Inga passande lass hittades bland de granskade körningarna.</p>}
      <div className={styles.puzzleBankList}>{suggestions.options.map(({job,change,nextArrival})=>{
        const extraCost=kmCost===null||hourCost===null?null:change.miles*kmCost+change.paidHours*hourCost;
        const pricing=suggestionPrices[job.id]??{income:'',tons:''};
        const extraIncome=stopIncome({...makeStop(job),...pricing});
        const edit=(field:'income'|'tons',value:string)=>setSuggestionPrices(previous=>({...previous,[job.id]:{...pricing,[field]:value}}));
        return <article key={job.id}>
          <small>{labels[job.source]}</small><strong>{job.origin} → {job.destination}</strong>
          <small>{format(change.empty)} tommil · {format(change.miles)} mil totalt · {hours(change.minutes)} jämfört med planen</small>
          <span>Kostnadsskillnad {money(extraCost)} · Intäkt {money(extraIncome)} · Resultatskillnad {money(extraIncome===null||extraCost===null?null:extraIncome-extraCost)}</span>
          <label>Intäkt (kr)<input value={pricing.income} inputMode="decimal" onChange={e=>edit('income',e.target.value)}/></label>
          {job.targetPricePerTon!==null&&<label>Ton vid målpris {format(job.targetPricePerTon)} kr/ton<input value={pricing.tons} inputMode="decimal" onChange={e=>edit('tons',e.target.value)}/></label>}
          {nextArrival!==undefined&&<small>Planerad start för nästa körning {time(nextArrival)}</small>}
          <button type="button" className="secondary" disabled={busy} onClick={()=>place({type:'bank',id:job.id},suggestions.date,suggestions.index,pricing)}>Lägg in i veckan</button>
        </article>;
      })}</div>
    </section>}
    {busy&&<p role="status">Beräknar vägsträckor och tider…</p>}{message&&<p role="status" className={styles.warning}>{message}</p>}
  </section>;
}
