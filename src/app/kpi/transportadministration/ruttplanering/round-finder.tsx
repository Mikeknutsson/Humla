'use client';
import {useEffect,useRef,useState} from 'react';
import {googleReturnRouteMatrix} from '@/app/_components/google-address-field';
import {useGoogleMapsKey} from '@/app/_components/google-maps-provider';
import type {RouteOpportunity} from '@/lib/hub/route-opportunities';
import {initialClock,scheduleStep,type Clock,type Leg,type Stop,type Rules} from '@/lib/hub/round-schedule';
import styles from './workspace.module.css';
type CostBasis={miles:number;hours:number;days:number;nights:number};
type Round={emptyReturn?:CostBasis;departureDate:string;legs:{empty:number;loaded:number;minutes:number;deliveryDate:string;dateShift:number}[];jobs:RouteOpportunity[];clock:Clock;stops:Stop[];empty:number;loaded:number;driving:number;place:string};
const dateAdd=(d:string,n:number)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const swedishHour=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',hour:'2-digit',hourCycle:'h23'});
const utcOffset=(date:string)=>60*(Number(swedishHour.format(new Date(date+'T12:00:00Z')))-12);
const minute=(t:string|null)=>t?Number(t.slice(0,2))*60+Number(t.slice(3,5)):undefined;
const location=(p:string)=>/^(NO|DK)-/i.test(p)?p.slice(3)+', '+(p.startsWith('NO')?'Norge':'Danmark'):/,|\b(Sverige|Norge|Danmark)\b/i.test(p)?p:p+', Sverige';
// Daily payroll guarantee applies to every calendar day from departure through return,
 // including skipped service days and weekends. Rest and breaks are not working time.
function dailyHours(r:Round){
 const result=Array.from({length:r.clock.day+1},(_,day)=>({day,drive:0,work:0,paid:0}));
 for(const stop of r.stops){
  if(!stop.duration||stop.label==='Rast'||stop.label==='Dygnsvila')continue;
  const row=result[stop.day];if(!row)continue;
  row.work+=stop.duration;
  if(/^(Körning|Tomkörning|Lastad körning|Tom retur)(\s|$)/.test(stop.label))row.drive+=stop.duration;
 }
 for(const row of result)row.paid=Math.max(480,row.work);
 return result;
}
function costBasis(round:Round):CostBasis{
 const days=dailyHours(round);
 return {miles:round.loaded+round.empty,hours:days.reduce((sum,day)=>sum+day.paid,0)/60,days:days.length,nights:round.clock.nights};
}
const amount=(value:string)=>Math.max(0,Number(value)||0);
const fmt=(n:number)=>n.toLocaleString('sv-SE',{maximumFractionDigits:1});
const time=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
function stopTime(date:string,stop:Stop){
 const minuteAt=(minute:number)=>({date:dateAdd(date,stop.day+Math.floor(minute/1440)),time:time(minute%1440)});
 const from=minuteAt(stop.minute);
 if(!stop.duration)return from.date+' '+from.time;
 const end=stop.until?{date:dateAdd(date,stop.until.day),time:time(stop.until.minute)}:minuteAt(stop.minute+stop.duration);
 return from.date+' '+from.time+' – '+(end.date===from.date?'':end.date+' ')+end.time;
}
export default function RoundFinder({jobs,today,automatic=false}:{jobs:RouteOpportunity[];today:string;automatic?:boolean}){
 const key=useGoogleMapsKey();
 const [start,S]=useState('Pukavik'),[end,E]=useState('Pukavik'),[date,D]=useState(today),[days,Y]=useState(5),[nights,N]=useState(4),[sunday,U]=useState(false),[departure,T]=useState('06:00'),[equipment,Q]=useState(''),[reg,G]=useState(''),[rate,R]=useState(125.15),[driverRate,setDriverRate]=useState<number|null>(null),[vehicleRate,setVehicleRate]=useState<number|null>(null),[nightCost,C]=useState(0),[mode,M]=useState('loaded'),[busy,B]=useState(false),[notice,A]=useState(''),[rounds,F]=useState<Round[]>([]),[departureRounds,setDepartureRounds]=useState<Round[]>([]),[resultStart,RS]=useState(''),[resultEnd,RE]=useState('');
 const [firstLimit,setFirstLimit]=useState(5),[linkLimit,setLinkLimit]=useState(5),[homeLimit,setHomeLimit]=useState(10),[emptyLimit,setEmptyLimit]=useState(25);
 const [dateFlex,setDateFlex]=useState(2);
 const [extraDay,setExtraDay]=useState(0),[service,setService]=useState(30);
 const [fuelConsumption,setFuelConsumption]=useState(0),[fuelChange,setFuelChange]=useState(0);
 const [fees,setFees]=useState<Record<string,number>>({});
 const [margin,setMargin]=useState(6),[quotes,setQuotes]=useState<Record<string,{tons:number;price:number}>>({});
 const [distantJobs,setDistantJobs]=useState<{job:RouteOpportunity;miles:number}[]>([]);
 const [gaps,setGaps]=useState<{round:Round;home:number}[]>([]);const started=useRef(false);
 useEffect(()=>{if(automatic&&key&&!started.current){started.current=true;void find();} // One analysis per mounted overview; manual refresh remains available.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[automatic,key]);
 function tripCost(basis:CostBasis,jobs:RouteOpportunity[]){
  if(driverRate===null||vehicleRate===null)return null;
  return basis.miles*vehicleRate+basis.hours*driverRate+basis.days*extraDay+basis.nights*nightCost
   +jobs.reduce((sum,job)=>sum+(fees[job.id]??0),0);
 }
 const exceedsTargets=(r:Round)=>r.legs.slice(1).some(l=>l.empty>linkLimit)||
     r.empty-r.legs.reduce((sum,l)=>sum+l.empty,0)>homeLimit+0.001||
     r.empty/Math.max(0.001,r.empty+r.loaded)*100>emptyLimit;
 async function find(){
  F([]);setDepartureRounds([]);setGaps([]);setDistantJobs([]);A('');if(!key||!start.trim()||!end.trim()||!date||!departure){A('Ange platser, datum och kontrollera Google Maps.');return;}
  B(true);RS(start);RE(end);
  try{
   const plannedDeparture=minute(departure)??360;
   const utcOffsets=Array.from({length:days},(_,day)=>utcOffset(dateAdd(date,day)));
   if(plannedDeparture<300&&utcOffsets[0]!==utcOffset(dateAdd(date,-1))){
    A('Välj avresa tidigast 05.00 den dag då klockan ställs om.');return;
   }
   const cache=new Map<string,Leg|null>();
   async function matrix(from:string,targets:string[]){
    const unique=[...new Set(targets)].filter(to=>!cache.has(JSON.stringify([from,to])));
    for(let i=0;i<unique.length;i+=10){
     const chunk=unique.slice(i,i+10);
     const result=await googleReturnRouteMatrix(key!,{address:location(from)},chunk.map(to=>({address:location(to)})));
     chunk.forEach((to,k)=>{const a=result[k];const miles=Number(a?.miles),minutes=Number(a?.driveMinutes);cache.set(JSON.stringify([from,to]),a&&Number.isFinite(miles)&&Number.isFinite(minutes)&&miles>=0&&minutes>=0?{miles,minutes:Math.ceil(Math.max(minutes*1.15,miles*10/65*60))}:null);});
    }
   }
   function leg(from:string,to:string){return from.trim().toLowerCase()===to.trim().toLowerCase()?{miles:0,minutes:0}:cache.get(JSON.stringify([from,to]))??null;}
   const incomplete:{round:Round;home:number}[]=[];
   const rank=(a:Round,partial=false)=>{
     // During expansion value the work already connected, NOT the distance to the depot.
     // The final return is included only when evaluating a finished round.
     const ratio=a.empty/Math.max(1,a.empty+a.loaded);
     const first=a.legs[0]?.empty??0;
     const shift=a.legs.reduce((s,l)=>s+(Math.abs(l.dateShift)===2?3:Math.abs(l.dateShift)),0)*0.035;
     const daily=dailyHours(a);
     // A partial day's deficit can still be filled by the next leg. A completed
     // calendar day cannot. Penalize idle/short days, not short rounds themselves.
     const evaluated=partial?daily.slice(0,-1):daily;
     const deficit=evaluated.length?evaluated.reduce((sum,d)=>sum+Math.max(0,540-d.drive)/540,0)/evaluated.length:0;
     const paid=daily.reduce((sum,d)=>sum+d.paid,0);
     const productivity=a.driving/Math.max(480,paid);
     const loadedProductivity=productivity*a.loaded/Math.max(.001,a.loaded+a.empty);
     const timeCost=driverRate===null?0:paid/60*driverRate;
     const costPerLoadedMile=driverRate!==null&&vehicleRate!==null&&a.loaded>0?(timeCost+(a.empty+a.loaded)*vehicleRate+a.clock.nights*nightCost)/a.loaded:0;
     return ratio+0.006*first+0.0015*a.empty+shift-a.jobs.length*(mode==='empty'?0.025:0.12)+deficit*0.80-loadedProductivity*0.45+Math.min(2,costPerLoadedMile/500);
   };
   const byPreference=(a:Round,b:Round)=>Number(exceedsTargets(a))-Number(exceedsTargets(b))||rank(a)-rank(b);
   const distant=new Map<string,{job:RouteOpportunity;miles:number}>();
   const shiftOffsets=[0,...Array.from({length:dateFlex},(_,i)=>[-i-1,i+1]).flat()];
   async function searchDeparture(date:string, days:number){
    const rules:Rules={days,nights:Math.min(nights,days-1),sunday,startWeekday:new Date(date+'T12:00:00Z').getUTCDay(),arrival:930,opening:420,closing:960,service,utcOffsets:Array.from({length:days},(_,day)=>utcOffset(dateAdd(date,day)))};
    let beam:Round[]=[{departureDate:date,legs:[],jobs:[],clock:initialClock(plannedDeparture),stops:[{day:0,minute:plannedDeparture,label:'Start '+start}],empty:0,loaded:0,driving:0,place:start}];
    const complete:Round[]=[];
    const candidates=jobs.flatMap(j=>{
      if(['cancelled','reserved'].includes(j.status)||!j.origin.trim()||!j.destination.trim()||
        (reg.trim()&&j.vehicle&&j.vehicle.toUpperCase()!==reg.trim().toUpperCase())||
        (equipment&&j.equipment&&j.equipment.toUpperCase()!==equipment.trim().toUpperCase()&&j.equipment!=='Ej angivet'))return [];
      const originalDay=Math.round((Date.parse(j.date)-Date.parse(date))/86400000);
      const offsets=(j.source==='stena'?shiftOffsets:[0]).filter(shift=>originalDay+shift>=0&&originalDay+shift<days);
      return offsets.length?[{job:j,originalDay,offsets}]:[];
    });
    for(let depth=0;depth<Math.min(14,Math.max(4,days*3))&&beam.length;depth++){
     const next:Round[]=[];
     for(const state of beam){
      // Use the same dated driving and rest schedule for the empty-return alternative.
      const direct=state.jobs.length&&state.jobs.at(-1)?.source!=='flexible'?leg(state.place,end):null;
      const arrival=direct&&scheduleStep(state.clock,direct,rules,false,'Ankomst '+end,undefined,'Tom retur '+state.place+' → '+end);
      const emptyReturn=direct&&arrival?costBasis({
        ...state,clock:arrival.clock,stops:[...state.stops,...arrival.stops],empty:state.empty+direct.miles,
      }):undefined;
      const used=new Set(state.jobs.map(job=>job.id));
      const options=candidates.filter(({job,originalDay,offsets})=>
        !used.has(job.id)&&(depth===0||job.source!=='flexible')&&
        offsets.some(shift=>depth===0?originalDay+shift===0:originalDay+shift>=state.clock.day));
      const origins=options.map(({job})=>job.origin);
      await matrix(state.place,origins);
      const afterStandingLoad=depth===1&&state.jobs[0].source==='flexible';
      if(afterStandingLoad)await matrix(start,origins);
      const nearby=options.flatMap(option=>{
        const {job}=option;
        const approach=leg(state.place,job.origin);
        if(!approach)return [];
        if(depth===0&&approach.miles>firstLimit){
          if(job.source!=='flexible'&&option.originalDay>=0&&option.originalDay<days)distant.set(job.id,{job,miles:approach.miles});
          return [];
        }
        if(afterStandingLoad){
          const direct=leg(start,job.origin);
          if(!direct||approach.miles>=direct.miles)return [];
        }
        return [{...option,approach}];
      }).sort((a,b)=>a.approach.miles-b.approach.miles||
        Number(b.job.source==='flexible'||b.job.source==='fixed')-Number(a.job.source==='flexible'||a.job.source==='fixed'));
      const lanes=new Map<string,number>();
      const nearest=nearby.filter(({job:j})=>{
        const lane=j.origin.toLowerCase()+'|'+j.destination.toLowerCase()+'|'+j.date;
        const count=lanes.get(lane)??0;
        lanes.set(lane,count+1);
        return count<3;
      }).slice(0,26);
      for(const {job:j,approach:a,originalDay,offsets} of nearest){
       await matrix(j.origin,[j.destination]);await matrix(j.destination,[end]);
       const b=leg(j.origin,j.destination),home=leg(j.destination,end);if(!b)continue;
       for(const offset of offsets){
       const day=originalDay+offset;
       if(day<state.clock.day||(depth===0&&day!==0))continue;
       const load=scheduleStep(state.clock,a,rules,true,'Lasta '+j.origin+' – '+j.title,{day,earliest:minute(j.timeStart)},'Tomkörning '+state.place+' → '+j.origin);if(!load)continue;
       const unload=scheduleStep(load.clock,b,rules,true,'Lossa '+j.destination,
         j.source==='flexible'&&!j.timeEnd?undefined:{day,latest:minute(j.timeEnd)},
         'Lastad körning '+j.origin+' → '+j.destination);if(!unload)continue;
       const n:Round={departureDate:date,legs:[...state.legs,{empty:a.miles,loaded:b.miles,minutes:a.minutes+b.minutes+2*service,deliveryDate:dateAdd(date,unload.clock.day),dateShift:j.source==='stena'?offset:0}],jobs:[...state.jobs,j],clock:unload.clock,stops:[...state.stops,...load.stops,...unload.stops],empty:state.empty+a.miles,loaded:state.loaded+b.miles,driving:state.driving+a.minutes+b.minutes,place:j.destination};
       next.push(n);
       // A standing load only positions the truck for the next registered job.
       if(j.source==='flexible'||!home)continue;
       if(home.miles>homeLimit){
        // A return opportunity inherits an actual outbound job and needs time for handling.
        const loadReturn=scheduleStep(n.clock,{miles:0,minutes:0},rules,true,'Lasta retur');
        const unloadReturn=loadReturn&&scheduleStep(loadReturn.clock,home,rules,true,'Lossa retur');
        if(unloadReturn)incomplete.push({round:n,home:home.miles});
       }
       const finish=scheduleStep(n.clock,home,rules,false,'Ankomst '+end,undefined,'Tom retur '+n.place+' → '+end);
       if(finish&&complete.length<3500)complete.push({
        ...n,emptyReturn,clock:finish.clock,stops:[...n.stops,...finish.stops],empty:n.empty+home.miles,
        driving:n.driving+home.minutes,place:end,
       });
       }
      }
     }
     const diversity=new Map<string,number>();beam=next.sort((a,b)=>rank(a,true)-rank(b,true)).filter(n=>{const k=n.place.toLowerCase()+'|'+n.clock.day;const count=diversity.get(k)??0;diversity.set(k,count+1);return count<3;}).slice(0,18);
    }
    return complete;
   }
   const comparison:Round[]=[];
   const finished:Round[]=[];
   for(let offset=0;offset<days;offset++){
    const departureDate=dateAdd(date,offset);
    const weekday=new Date(departureDate+'T12:00:00Z').getUTCDay();
    if((weekday===0&&!sunday)||(plannedDeparture<300&&utcOffsets[offset]!==utcOffset(dateAdd(departureDate,-1))))continue;
    const complete=await searchDeparture(departureDate,days-offset);
    complete.sort(byPreference);
    if(complete.length){
     comparison.push(complete[0]);
     finished.push(...complete);
    }
   }
   const withinTargets=finished.some(round=>!exceedsTargets(round));
   const recommended=withinTargets?comparison.filter(round=>!exceedsTargets(round)):comparison;
   setDepartureRounds(recommended);
   if(!finished.length)setDistantJobs([...distant.values()].sort((a,b)=>a.miles-b.miles||a.job.date.localeCompare(b.job.date)).slice(0,8));
   const seen=new Set<string>();
   F([...recommended,...finished.sort(byPreference)].filter(r=>{
    const id=r.departureDate+'|'+r.jobs.map(j=>j.source==='flexible'?(j.reference??j.id):j.id).join('|');
    if(seen.has(id))return false;
    seen.add(id);
    return true;
   }).slice(0,8));
   const gapSeen=new Set<string>();setGaps(incomplete.sort((a,b)=>rank(a.round,true)-rank(b.round,true)).filter(x=>{const k=x.round.place.toLowerCase();if(gapSeen.has(k))return false;gapSeen.add(k);return true;}).slice(0,6));
   A(withinTargets?'Rundor inom riktvärdena för tomkörning hittades.':finished.length
     ?'Rundorna nedan ryms tidsmässigt och har mer tomkörning än riktvärdena.'
     :'Ingen komplett runda med tillgängliga lass hittades.');
  }catch{A('Ruttberäkningen misslyckades. Kontrollera Google Maps och försök igen.');}finally{B(false);}
 }
 const departureOptions=departureRounds.map(round=>{
  const paidHours=dailyHours(round).reduce((sum,day)=>sum+day.paid,0)/60;
  const prices=round.jobs.map(job=>quotes[job.id]??{tons:34,price:job.targetPricePerTon??0});
  const income=prices.every(quote=>quote.price>0)
    ?prices.reduce((sum,quote)=>sum+Math.max(34,quote.tons)*quote.price,0)
    :null;
  const cost=tripCost(costBasis(round),round.jobs);
  return {round,paidHours,result:income!==null&&cost!==null?income-cost:null};
 });
 const baseline=departureOptions[0];
 const comparable=departureOptions.every(option=>option.result!==null);
 const preferred=[...departureOptions].sort((a,b)=>
  (comparable?(b.result??0)-(a.result??0):0)||
  a.round.empty-b.round.empty||a.paidHours-b.paidHours||
  a.round.legs.filter(l=>l.dateShift!==0).length-b.round.legs.filter(l=>l.dateShift!==0).length||
  b.round.jobs.length-a.round.jobs.length)[0];
 return <section className={styles.formCard}><h2>{automatic?'Dagens rekommendationer':'Hitta en runda'}</h2><p>Sökning bland Stena-anbud, fasta och övriga körningar. Stående lass används som startlass när de ansluter till ett annat uppdrag. Kalkylgrund: BK1, minst 34 ton per lass, kalkylsnitt 65 km/h, max 80 km/h. Google Maps verifierar inte BK1-farbarhet.</p>{automatic&&<div className={styles.stats}><div><span>Tillgängliga anbud</span><strong>{jobs.filter(j=>j.source==='stena'&&j.date>=today&&!['cancelled','reserved'].includes(j.status)).length}</strong></div><div><span>Rundalternativ</span><strong>{rounds.length}</strong></div><div><span>Returbehov</span><strong>{gaps.length}</strong></div><div><span>Bästa lastandel</span><strong>{rounds.length?fmt(Math.max(...rounds.map(r=>100*r.loaded/Math.max(.001,r.loaded+r.empty))))+' %':'–'}</strong></div></div>}<div className={styles.formGrid}>
 <label>Tidigaste avresedag<input type="date" value={date} onChange={e=>D(e.target.value)}/></label>
 <label>Planeringsperiod<select value={days} onChange={e=>{const d=Number(e.target.value);Y(d);N(d-1);}}>{[1,2,3,4,5,6,7].map(n=><option key={n} value={n}>{n===1?'Endagsrunda':n===2?'1–2 dagar':'Upp till '+n+' dagar'}</option>)}</select></label>
 <label><input type="checkbox" checked={nights>0} disabled={days===1} onChange={e=>N(e.target.checked?days-1:0)}/> Tillåt övernattning</label>
 <label><input type="checkbox" checked={sunday} onChange={e=>U(e.target.checked)}/> Tillåt söndagskörning</label>
 </div><p><strong>{start} → {end}</strong> · {equipment||'Alla fordonstyper'} · Justerbara riktvärden för tomkörning · Alla tillgängliga källor · Stena datumflex ±{dateFlex} dagar</p>
 <details><summary>Avancerade inställningar – ändra endast vid behov</summary><div className={styles.formGrid}>
 <label>Startplats<input value={start} onChange={e=>S(e.target.value)}/></label><label>Slutplats<input value={end} onChange={e=>E(e.target.value)}/></label>
 <label>Avresetid<input type="time" value={departure} onChange={e=>T(e.target.value)}/></label>
 
 
 <label>Lastbärartyp (tomt = alla)<input value={equipment} onChange={e=>Q(e.target.value)}/></label><label>Registreringsnummer (valfritt)<input value={reg} onChange={e=>G(e.target.value)}/></label>
 <label>Historisk delkostnad kr/mil (referens)<input type="number" min="0" value={rate} onChange={e=>R(Math.max(0,Number(e.target.value)))}/></label>
 <label>Fordonskostnad exkl. chaufför, kr/mil<input type="number" min="0" placeholder="Ange verifierad kostnad" value={vehicleRate??''} onChange={e=>setVehicleRate(e.target.value===''?null:Math.max(0,Number(e.target.value)))}/></label>
 <label>Chaufförskostnad inkl. PO, kr/betald timme<input type="number" min="0" placeholder="Ange verifierad kostnad" value={driverRate??''} onChange={e=>setDriverRate(e.target.value===''?null:Math.max(0,Number(e.target.value)))}/></label><label>Merkostnad kr/natt<input type="number" min="0" value={nightCost} onChange={e=>C(amount(e.target.value))}/></label>
 <label>Tid per lastning eller lossning inkl. väntan (min)<input type="number" min="0" max="180" value={service} onChange={e=>setService(Math.round(Math.min(180,amount(e.target.value))))}/></label>
 <label>Fast extrakostnad kr/dag, utöver milpriset<input type="number" min="0" value={extraDay} onChange={e=>setExtraDay(amount(e.target.value))}/></label>
 <label>Dieselförbrukning i snitt (l/mil)<input type="number" min="0" step="0.1" value={fuelConsumption||''} onChange={e=>setFuelConsumption(amount(e.target.value))}/></label>
 <label>Testa ändrat dieselpris (kr/l exkl. moms)<input type="number" step="0.1" value={fuelChange||''} onChange={e=>setFuelChange(Number(e.target.value)||0)}/></label>
 <label>Max tommil till första lass<input type="number" min="0" max="100" step="1" value={firstLimit} onChange={e=>setFirstLimit(Math.max(0,Number(e.target.value)))}/></label>
 <label>Riktvärde tommil mellan lass<input type="number" min="0" max="100" step="1" value={linkLimit} onChange={e=>setLinkLimit(Math.max(0,Number(e.target.value)))}/></label>
 <label>Riktvärde tommil hem<input type="number" min="0" max="100" step="1" value={homeLimit} onChange={e=>setHomeLimit(Math.max(0,Number(e.target.value)))}/></label>
 <label>Riktvärde tomkörningsandel %<input type="number" min="0" max="100" value={emptyLimit} onChange={e=>setEmptyLimit(Math.min(100,Math.max(0,Number(e.target.value))))}/></label>
 <label>Datumflexibilitet Stena (± kalenderdagar)<input type="number" min="0" max="2" step="1" value={dateFlex} onChange={e=>setDateFlex(Math.min(2,Math.max(0,Math.floor(Number(e.target.value)))))}/></label>
 <label>Marginalmål %<input type="number" min="0" max="95" value={margin} onChange={e=>setMargin(Math.min(95,Math.max(0,Number(e.target.value))))}/></label><label>Prioritering<select value={mode} onChange={e=>M(e.target.value)}><option value="loaded">Hög lastandel och fler uppdrag</option><option value="empty">Lägsta tomkörningsandel</option></select></label>
 
 </div><p>Max nätter borta: {Math.min(nights,days-1)}. Ordinarie inställningar används automatiskt.</p></details><p>Planeringsmål: 9 timmar faktisk körtid per kalenderdag när kör- och vilotider medger det. Minst 8 timmar betald tid varje kalenderdag i rundan, inklusive dagar utan körning. Arbete över 8 timmar räknas fullt. För ekonomisk kalkyl krävs separata verifierade kostnader för fordon och chaufför; historisk milkostnad är endast referens. Standard: vardagar 07–16, senast 15.30, 30 min per hantering. Högst 9 h körtid per pass, 45 min rast senast efter 4 h 30 min körning och minst 11 h dygnsvila. Väntan räknas som arbetstid med 0 min körtid. Planerade raster och vilor förutsätter att föraren disponerar tiden fritt och kan stanna lämpligt. Lastbil max 80 km/h även på motorväg. Körtid per delsträcka = högsta av Google personbilstid +15 % och sträckan vid 65 km/h. Uppskattning, inte lastbilsspecifik vägprofil. Ingen färdskrivarkontroll.</p>
 <button type="button" disabled={busy} onClick={find}>{busy?'Beräknar rundor…':'Hitta en runda'}</button><p role="status">{notice}</p>
 {baseline&&preferred&&<section className={styles.routeCard}>
  <h3>Jämför avresedagar</h3>
  <p>{exceedsTargets(preferred.round)?'Avresealternativ utanför riktvärdena · ':''}{departureOptions.length===1?'Genomförbar avresa':comparable?'Bäst kalkylerat täckningsbidrag':'Minst tomkörning bland alternativen'} <strong>{preferred.round.departureDate}</strong>.
   {comparable?'':' Ange pris för alla lass och kostnad för fordon och chaufför för en ekonomisk rekommendation.'}</p>
  {preferred!==baseline&&<p>Mot avresa {baseline.round.departureDate}: {fmt(preferred.round.empty-baseline.round.empty)} tommil, {fmt(preferred.paidHours-baseline.paidHours)} h betald tid{comparable?', '+fmt((preferred.result??0)-(baseline.result??0))+' kr i kalkylerat täckningsbidrag':''}.</p>}
  <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Avresa</th><th>Första lasset</th><th>Lass</th><th>Tommil</th><th>Betald tid</th><th>Kalkylerat täckningsbidrag</th></tr></thead>
  <tbody>{departureOptions.map(({round,paidHours,result})=><tr key={round.departureDate}>
   <td>{round.departureDate}</td><td>{round.jobs[0].origin} → {round.jobs[0].destination}</td><td>{round.jobs.length}</td>
   <td>{fmt(round.empty)}</td><td>{fmt(paidHours)} h</td><td>{result===null?'–':fmt(result)+' kr'}</td>
  </tr>)}</tbody></table></div>
 </section>}
 {rounds.map((r,i)=>{
 const daily=dailyHours(r),paidHours=daily.reduce((sum,d)=>sum+d.paid,0)/60,workHours=daily.reduce((sum,d)=>sum+d.work,0)/60;
 const estimate=tripCost(costBasis(r),r.jobs);
 const costReady=estimate!==null;
 const totalMiles=r.loaded+r.empty, effectiveRate=vehicleRate??0, totalCost=estimate??0;
 const jobFees=r.jobs.reduce((sum,job)=>sum+(fees[job.id]??0),0);
 const rows=r.jobs.map((j,k)=>{const l=r.legs[k],direct=(l.empty+l.loaded)*effectiveRate+(fees[j.id]??0);const share=totalMiles>0?(l.empty+l.loaded)/Math.max(0.001,r.legs.reduce((s,x)=>s+x.empty+x.loaded,0)):1/r.jobs.length;const common=totalCost-r.legs.reduce((s,x)=>s+(x.empty+x.loaded)*effectiveRate,0)-jobFees;const cost=direct+common*share;const entered=quotes[j.id]??{tons:34,price:j.targetPricePerTon??0};const q={...entered,tons:Math.max(34,entered.tons)};return {j,l,cost,q,revenue:q.tons*q.price};});
 const last=rows.at(-1);
 const prefix=rows.slice(0,-1);
 const priorRevenue=prefix.every(x=>x.q.price>0)?prefix.reduce((sum,row)=>sum+row.revenue,0):null;
 const emptyCost=r.emptyReturn?tripCost(r.emptyReturn,r.jobs.slice(0,-1)):null;
 const extraCost=costReady&&emptyCost!==null?totalCost-emptyCost:null;
 const floor=totalCost/(1-margin/100);
 const homeMiles=r.empty-r.legs.reduce((sum,leg)=>sum+leg.empty,0);
 const warnings=[
  r.legs.slice(1).some(l=>l.empty>linkLimit)?'tomkörning mellan lass':null,
  homeMiles>homeLimit+0.001?'tomretur':null,
  r.empty/Math.max(0.001,totalMiles)*100>emptyLimit?'total tomkörningsandel':null,
 ].filter(Boolean);
 const allPriced=rows.every(x=>x.q.tons>0&&x.q.price>0);const revenue=rows.reduce((s,x)=>s+x.revenue,0);
 return <article key={i} className={styles.routeCard}><h3>Runda {i+1} · Avresa {r.departureDate} · {r.jobs.length} uppdrag</h3>{warnings.length>0&&<p className={styles.warning}>Över riktvärdet för {warnings.join(', ')}.</p>}<p><strong>{fmt(r.loaded+r.empty)} mil</strong> totalt · {fmt(r.empty)} mil tomt · {fmt(r.driving/60)} h körning · {r.clock.nights} nätter</p><p>{costReady?'Kalkylkostnad '+fmt(totalCost)+' kr':'Kostnad ej komplett – ange separata fordons- och chaufförskostnader. Historisk referens '+fmt(totalMiles*rate)+' kr.'} Intäkter och budpris ej verifierade. Körningen är preliminär och kräver kontroll av tillgänglig mängd, aktuella anbud, BK1-vägar och förarhistorik.</p>{r.legs.some(l=>l.dateShift!==0)&&<p className={styles.warning} role="status"><strong>Kolla om datumflytt är möjlig.</strong> Rundan förutsätter godkänd ändring av Stenas leveransdatum.</p>}<p>Tomkörningsandel {fmt(r.empty/Math.max(0.001,totalMiles)*100)} % · Första tomsträckan {fmt(r.legs[0]?.empty??0)} mil · Avslutande tommil {fmt(r.empty-r.legs.reduce((s,x)=>s+x.empty,0))}</p>
 <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Dag</th><th>Körtid (mål 9 h)</th><th>Arbetstid</th><th>Betald tid (min 8 h)</th><th>Chaufförskostnad</th></tr></thead><tbody>{daily.map(d=><tr key={d.day}><td>{dateAdd(r.departureDate,d.day)}</td><td>{fmt(d.drive/60)} h {d.drive===0?'· Stillastående':''}</td><td>{fmt(d.work/60)} h</td><td>{fmt(d.paid/60)} h</td><td>{driverRate===null?'–':fmt(d.paid/60*driverRate)+' kr'}</td></tr>)}</tbody></table></div><p><strong>{fmt(paidHours)} h betald tid</strong> · {fmt(workHours)} h arbete · {fmt(r.driving/60/daily.length)} h körtid/dag i snitt · {fmt(paidHours-workHours)} h garantibetald tid.</p>
 <div className={styles.chain}><strong>Rundans körkedja</strong><ol>{r.jobs.map((j,k)=><li key={k}><span>{k+1}</span><div><strong>{j.origin} → {j.destination}</strong><small>{r.legs[k].deliveryDate} · {j.source==='stena'?'Stena-anbud – ej bokat':j.source==='flexible'?'Stående möjlighet – bekräfta avrop':'Registrerat uppdrag'} · {fmt(r.legs[k].loaded)} lastade mil</small></div></li>)}</ol><small>Slutpunkt: {resultEnd} · {fmt(r.empty-r.legs.reduce((sum,l)=>sum+l.empty,0))} mil avslutande tomkörning.</small></div>
 <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Lass</th><th>Lastat / tomt mil</th><th>Delkostnad inkl gemensamt</th><th>Kalkylton (min 34)</th><th>Bud kr/ton</th><th>Extra avgift kr</th><th>Intäkt</th><th>Resultat</th><th>Bud vid marginalmål</th></tr></thead><tbody>{rows.map(({j,l,cost,q,revenue:income})=><tr key={j.id+'-'+l.deliveryDate+'-'+l.empty}><td>{j.origin} → {j.destination}<small>{j.title} · Målpris {j.targetPricePerTon??'saknas'}{j.source==='flexible'&&!j.quantity?' · Tillgänglig mängd ej bekräftad':''}</small><small>Leverans: {l.deliveryDate}</small>{l.dateShift!==0&&<small className={styles.warning}>Kolla om datumflytt är möjlig: {j.date} → {l.deliveryDate} ({l.dateShift>0?'+':''}{l.dateShift} dagar)</small>}</td><td>{fmt(l.loaded)} / {fmt(l.empty)}</td><td>{costReady?fmt(cost)+' kr':'–'}</td><td><input aria-label="Kalkylton (minst 34)" type="number" min="34" value={quotes[j.id]?.tons??34} onChange={e=>setQuotes(v=>({...v,[j.id]:{...q,tons:Math.max(0,Number(e.target.value))}}))}/></td><td><input aria-label="Bud kr per ton" type="number" min="0" value={q.price||''} onChange={e=>setQuotes(v=>({...v,[j.id]:{...q,price:Math.max(0,Number(e.target.value))}}))}/></td><td><input aria-label="Extra avgift för lasset i kronor" type="number" min="0" placeholder="0" value={fees[j.id]??''} onChange={e=>setFees(v=>({...v,[j.id]:amount(e.target.value)}))}/></td><td>{q.tons>0&&q.price>0?fmt(income)+' kr':'–'}</td><td>{costReady&&q.tons>0&&q.price>0?fmt(income-cost)+' kr':'–'}</td><td>{costReady&&q.tons>0?fmt(cost/(1-margin/100)/q.tons)+' kr/ton':'–'}{costReady&&q.tons>0&&rows.filter(x=>x.j.id!==j.id).every(x=>x.q.tons>0&&x.q.price>0)&&<small>Villkorat rundbud: {fmt(Math.max(0,totalCost/(1-margin/100)-(revenue-income))/q.tons)} kr/ton</small>}</td></tr>)}</tbody></table></div>
 <p><strong>Hela rundan:</strong> {costReady?<>kalkylkostnad {fmt(totalCost)} kr · {allPriced?'Intäkt '+fmt(revenue)+' kr · Resultat '+fmt(revenue-totalCost)+' kr · Marginal '+fmt((revenue-totalCost)/revenue*100)+' %':'Komplettera pris på samtliga lass för resultat.'} · Intäktskrav {fmt(totalCost/(1-margin/100))} kr.</>:<>Komplettera fordonskostnad och chaufförskostnad för resultat och budpris.</>}</p><p>Extra avgifter hör till respektive lass. Gemensamma kostnader fördelas efter mil.</p>
  {costReady&&<div className={styles.stats}>
   <div><span>Nollresultat</span><strong>{fmt(Math.ceil(totalCost))} kr</strong></div>
   <div><span>Kundpris vid {fmt(margin)} % marginal</span><strong>{fmt(Math.ceil(floor))} kr</strong></div>
   {allPriced&&paidHours>0&&<div><span>Resultat per betald timme</span><strong>{fmt((revenue-totalCost)/paidHours)} kr</strong></div>}
  </div>}
  {costReady&&fuelConsumption>0&&fuelChange!==0&&<p>Vid {fuelChange>0?'+':''}{fmt(fuelChange)} kr/l ändras rundkostnaden med <strong>{fmt(totalMiles*fuelConsumption*fuelChange)} kr</strong>. Kundpris vid marginalmålet blir <strong>{fmt(Math.ceil(Math.max(0,totalCost+totalMiles*fuelConsumption*fuelChange)/(1-margin/100)))} kr</strong>.</p>}
  {last&&r.jobs.length>1&&<div className={styles.chain}>
   <strong>Sista lasset eller tom retur</strong>
   {extraCost!==null?<><p>Tom retur efter föregående lass {fmt(emptyCost!)} kr i rundkostnad · med sista lasset {fmt(totalCost)} kr.</p>
    <p>För att matcha resultatet med tom retur behöver sista lasset ge minst <strong>{fmt(Math.ceil(Math.max(0,extraCost)))} kr</strong>.
     {priorRevenue!==null&&<> Vid {fmt(margin)} % marginal för hela rundan krävs <strong>{fmt(Math.ceil(Math.max(0,floor-priorRevenue)))} kr</strong> från sista lasset.</>}</p>
    {last.q.price>0&&<p>Resultatförändring med sista lasset <strong>{fmt(last.revenue-extraCost)} kr</strong>.</p>}
   </>:<p>En jämförbar tom retur och kompletta kostnadsuppgifter behövs för att visa skillnaden.</p>}
  </div>}
  <p> Villkorat rundbud förutsätter alla övriga lass. Kalkylen räknar minst 34 ton per lass; BK1 är obligatorisk kalkylgrund; kontrollera faktisk tillåten lastvikt och debiterbar mängd.</p><ol>{r.stops.map((s,k)=><li key={k}>{stopTime(r.departureDate,s)} · {s.label}</li>)}</ol><a target="_blank" rel="noreferrer" href={'https://www.google.com/maps/dir/?'+new URLSearchParams({api:'1',travelmode:'driving',origin:location(resultStart),destination:location(resultEnd),waypoints:r.jobs.flatMap(j=>[location(j.origin),location(j.destination)]).join('|')})}>Visa runda i Google Maps</a><p>Stena-anbud är inte bokade. Endast BK1 som kalkylgrund. Kontrollera faktisk BK1-farbarhet, axeltryck, bruttovikt, parkering, veckovila och övrig arbetstid innan tilldelning.</p></article>})}
 {distantJobs.length>0&&<section className={styles.routeCard}>
  <h3>Kända lass längre från startplatsen</h3>
  <p>Fristående uppdrag med mer än {fmt(firstLimit)} mil till första hämtningen.</p>
  <ul>{distantJobs.map(({job,miles})=><li key={job.id}>{job.date} · {job.origin} → {job.destination} · {fmt(miles)} tommil till hämtning{job.source==='stena'?' · Stena-anbud – ej bokat':''}</li>)}</ul>
 </section>}
 {gaps.length>0&&<details><summary>Möjliga returlass efter utgående uppdrag</summary>
 <section className={styles.routeCard}><p>Sök retur från sista lossningen efter ett utgående uppdrag. Returerna behöver bokas separat.</p>{gaps.map(({round:r,home})=><article key={r.place} className={styles.candidate}><div className={styles.candidateBody}><strong>{r.jobs.map(j=>j.origin+' → '+j.destination).join(' / ')}</strong>{r.legs.some(l=>l.dateShift!==0)&&<p className={styles.warning}>Kolla om datumflytt är möjlig: {r.jobs.map((j,k)=>r.legs[k].dateShift!==0?j.origin+' → '+j.destination+': '+j.date+' → '+r.legs[k].deliveryDate:null).filter(Boolean).join(' · ')}</p>}<p>{r.legs.at(-1)?.deliveryDate} · Sök returlass från {r.place} mot {resultEnd}. Utgående tommil: {fmt(r.empty)}.</p><small>Direkt tomretur: {fmt(home)} mil · historisk kostnadsreferens {fmt(home*rate)} kr (inte garanterad besparing)</small></div></article>)}</section>
 </details>}
 </section>;
}
