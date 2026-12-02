'use client';
import {useEffect,useRef,useState} from 'react';
import {googleReturnRouteMatrix} from '@/app/_components/google-address-field';
import {useGoogleMapsKey} from '@/app/_components/google-maps-provider';
import type {RouteOpportunity} from '@/lib/hub/route-opportunities';
import {initialClock,scheduleStep,type Clock,type Leg,type Stop,type Rules} from '@/lib/hub/round-schedule';
import styles from './workspace.module.css';
type Round={departureDate:string;legs:{empty:number;loaded:number;minutes:number;deliveryDate:string;dateShift:number}[];jobs:RouteOpportunity[];clock:Clock;stops:Stop[];empty:number;loaded:number;driving:number;place:string};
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
 const [margin,setMargin]=useState(6),[quotes,setQuotes]=useState<Record<string,{tons:number;price:number}>>({});
 const [missing,setMissing]=useState<{from:string;to:string;miles:number;date:string;before:string;after:string;home:number;shift:number;finish:boolean}[]>([]);
 const [gaps,setGaps]=useState<{round:Round;home:number}[]>([]);const started=useRef(false);
 useEffect(()=>{if(automatic&&key&&!started.current){started.current=true;void find();} // One analysis per mounted overview; manual refresh remains available.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[automatic,key]);
 async function find(){
  F([]);setDepartureRounds([]);setGaps([]);setMissing([]);A('');if(!key||!start.trim()||!end.trim()||!date||!departure){A('Ange platser, datum och kontrollera Google Maps.');return;}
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
   const missingLinks:{from:string;to:string;miles:number;date:string;before:string;after:string;home:number;shift:number;finish:boolean}[]=[];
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
   let rejectedFirst=0,rejectedLink=0,rejectedReturn=0,rejectedRatio=0;
   async function searchDeparture(date:string, days:number, primary:boolean){
    const rules:Rules={days,nights:Math.min(nights,days-1),sunday,startWeekday:new Date(date+'T12:00:00Z').getUTCDay(),arrival:930,opening:420,closing:960,service:30,utcOffsets:Array.from({length:days},(_,day)=>utcOffset(dateAdd(date,day)))};
    let beam:Round[]=[{departureDate:date,legs:[],jobs:[],clock:initialClock(plannedDeparture),stops:[{day:0,minute:plannedDeparture,label:'Start '+start}],empty:0,loaded:0,driving:0,place:start}];
    const complete:Round[]=[];
    const alternate:Round[]=[];
    const pool=jobs.filter(j=>(j.source==='flexible'||(j.date>=dateAdd(date,j.source==='stena'?-dateFlex:0)&&j.date<=dateAdd(date,days-1+(j.source==='stena'?dateFlex:0))))&&!['cancelled','reserved'].includes(j.status)&&(!reg.trim()||!j.vehicle||j.vehicle.toUpperCase()===reg.trim().toUpperCase())&&(!equipment||!j.equipment||j.equipment.toUpperCase()===equipment.trim().toUpperCase()||j.equipment==='Ej angivet'));
    const candidates=pool.filter((j,i)=>j.source!=='flexible'||pool.findIndex(x=>x.source==='flexible'&&(x.reference||x.id)===(j.reference||j.id))===i);
    for(let depth=0;depth<Math.min(14,Math.max(4,days*3))&&beam.length;depth++){
     const next:Round[]=[];
     for(const state of beam){
      const used=new Map<string,number>();
      for(const j of state.jobs){const id=j.source==='flexible'?(j.reference??j.id):j.id;used.set(id,(used.get(id)??0)+1);}
      // An unquantified standing load is usable only once; confirmed quantities cap repetition.
      const options=candidates.filter(j=>{const id=j.source==='flexible'?(j.reference??j.id):j.id;
        const available=j.source==='flexible'?Math.min(20,Math.max(1,j.quantity??1)):1;
        return (used.get(id)??0)<available;});
      await matrix(state.place,options.map(j=>j.origin));
      const limit=depth===0?firstLimit:linkLimit;
      // A deadhead target is a preference, not a cut-off. Include more distant high-value
      // opportunities so the beam can discover complete multi-day chains.
      const nearby=options.filter(j=>{const l=leg(state.place,j.origin);if(!l)return false;if(l.miles>limit){if(primary){if(depth===0)rejectedFirst++;else rejectedLink++;}}return true;}).sort((a,b)=>leg(state.place,a.origin)!.miles-leg(state.place,b.origin)!.miles||Number(b.source==='flexible'||b.source==='fixed')-Number(a.source==='flexible'||a.source==='fixed'));
      const farther=nearby.filter(j=>(leg(state.place,j.origin)?.miles??0)>limit).sort((a,b)=>(b.targetPricePerTon??0)-(a.targetPricePerTon??0)||Number(b.source==='flexible')-Number(a.source==='flexible'));
      const shortList=[...nearby.slice(0,26),...farther.slice(0,12)];
      const lanes=new Map<string,number>(),seenJobs=new Set<string>();const nearest=shortList.filter(j=>{
        if(seenJobs.has(j.id))return false;seenJobs.add(j.id);
        const k=j.origin.toLowerCase()+'|'+j.destination.toLowerCase();const n=lanes.get(k)??0;
        lanes.set(k,n+1);return n<3;
      }).slice(0,36);
      // Inspect missing links beyond the normal deadhead preference, without inventing revenue or an available job.
      const remote=options.filter(j=>{const a=leg(state.place,j.origin);return a&&a.miles>limit;}).sort((a,b)=>leg(state.place,a.origin)!.miles-leg(state.place,b.origin)!.miles);
      const uniqueRemote=new Map<string,number>();
      const probes=remote.filter(j=>{const k=j.origin.toLowerCase();const c=uniqueRemote.get(k)??0;uniqueRemote.set(k,c+1);return c<2;}).slice(0,depth===0?35:6);
      for(const j of primary?probes:[]){
       await matrix(j.origin,[j.destination]);await matrix(j.destination,[end]);
       const a=leg(state.place,j.origin),b=leg(j.origin,j.destination),home=leg(j.destination,end);if(!a||!b||!home)continue;
       const hypotheticalLoad=scheduleStep(state.clock,{miles:0,minutes:0},rules,true,'Hypotetisk lastning');if(!hypotheticalLoad)continue;
       const hypotheticalUnload=scheduleStep(hypotheticalLoad.clock,a,rules,true,'Hypotetisk lossning');if(!hypotheticalUnload)continue;
       const originalDay=Math.round((Date.parse(j.date)-Date.parse(date))/86400000);
       const offsets=j.source==='stena'?[0,...Array.from({length:dateFlex},(_,i)=>[-i-1,i+1]).flat()]:[0];
       for(const shift of offsets){
        const day=originalDay+shift;if(j.source!=='flexible'&&(day<hypotheticalUnload.clock.day||day>=days))continue;
        const load=scheduleStep(hypotheticalUnload.clock,{miles:0,minutes:0},rules,true,'Lasta '+j.origin,j.source==='flexible'?undefined:{day,earliest:minute(j.timeStart)});if(!load)continue;
        const unload=scheduleStep(load.clock,b,rules,true,'Lossa '+j.destination,j.source==='flexible'?undefined:{day,latest:minute(j.timeEnd)},'Lastad körning '+j.origin+' → '+j.destination);if(!unload)continue;
        const finish=scheduleStep(unload.clock,home,rules,false,'Ankomst '+end);
        missingLinks.push({from:state.place,to:j.origin,miles:a.miles,date:dateAdd(date,hypotheticalLoad.clock.day),before:state.jobs.map(x=>x.origin+' → '+x.destination).join(' / '),after:j.origin+' → '+j.destination,home:home.miles,shift,finish:!!finish});break;
       }
      }
      for(const j of nearest){
       await matrix(j.origin,[j.destination]);await matrix(j.destination,[end]);
       const a=leg(state.place,j.origin),b=leg(j.origin,j.destination),home=leg(j.destination,end);if(!a||!b)continue;
       const originalDay=Math.round((Date.parse(j.date)-Date.parse(date))/86400000);
       const offsets=j.source==='stena'?[0,...Array.from({length:dateFlex},(_,i)=>[-i-1,i+1]).flat()]:[0];
       for(const offset of offsets){
       const day=originalDay+offset;
       if(j.source!=='flexible'&&(day<0||day>=days||day<state.clock.day))continue;
       const load=scheduleStep(state.clock,a,rules,true,'Lasta '+j.origin+' – '+j.title,j.source==='flexible'?undefined:{day,earliest:minute(j.timeStart)},'Tomkörning '+state.place+' → '+j.origin);if(!load)continue;
       const unload=scheduleStep(load.clock,b,rules,true,'Lossa '+j.destination,j.source==='flexible'?undefined:{day,latest:minute(j.timeEnd)},'Lastad körning '+j.origin+' → '+j.destination);if(!unload)continue;
       // An itinerary that first goes on duty on a later date is evaluated from that date.
       if(depth===0&&![...load.stops,...unload.stops].some(stop=>stop.day===0&&stop.duration&&stop.label!=='Rast'&&stop.label!=='Dygnsvila'))continue;
       const n:Round={departureDate:date,legs:[...state.legs,{empty:a.miles,loaded:b.miles,minutes:a.minutes+b.minutes+60,deliveryDate:dateAdd(date,unload.clock.day),dateShift:j.source==='stena'?offset:0}],jobs:[...state.jobs,j],clock:unload.clock,stops:[...state.stops,...load.stops,...unload.stops],empty:state.empty+a.miles,loaded:state.loaded+b.miles,driving:state.driving+a.minutes+b.minutes,place:j.destination};
       next.push(n);
       if(!home)continue;
       if(primary&&home.miles>homeLimit){rejectedReturn++;incomplete.push({round:n,home:home.miles});}
       const ratio=(n.empty+home.miles)/Math.max(0.001,n.empty+home.miles+n.loaded)*100;
       if(primary&&ratio>emptyLimit)rejectedRatio++;
       const finish=scheduleStep(n.clock,home,rules,false,'Ankomst '+end,undefined,'Tom retur '+n.place+' → '+end);
       if(finish){const final={...n,clock:finish.clock,stops:[...n.stops,...finish.stops],empty:n.empty+home.miles,driving:n.driving+home.minutes,place:end};
       if(n.legs.every((l,k)=>l.empty<=(k===0?firstLimit:linkLimit))&&home.miles<=homeLimit&&ratio<=emptyLimit){if(complete.length<3500)complete.push(final);}else if(alternate.length<3500)alternate.push(final);}
       }
      }
     }
     const diversity=new Map<string,number>();beam=next.sort((a,b)=>rank(a,true)-rank(b,true)).filter(n=>{const k=n.place.toLowerCase()+'|'+n.clock.day;const count=diversity.get(k)??0;diversity.set(k,count+1);return count<3;}).slice(0,18);
    }
    return {complete,alternate,candidateCount:candidates.length};
   }
   const {complete,alternate,candidateCount}=await searchDeparture(date,days,true);
   const comparison:Round[]=[];
   for(let offset=0;offset<days;offset++){
    const departureDate=dateAdd(date,offset);
    const weekday=new Date(departureDate+'T12:00:00Z').getUTCDay();
    if((weekday===0&&!sunday)||(plannedDeparture<300&&utcOffsets[offset]!==utcOffset(dateAdd(departureDate,-1))))continue;
    const result=offset===0?{complete,alternate}:await searchDeparture(departureDate,days-offset,false);
    const finished=[...result.complete,...result.alternate];
    const multiLoad=finished.filter(round=>round.jobs.length>=2);
    const best=(multiLoad.length?multiLoad:finished).sort((a,b)=>rank(a)-rank(b))[0];
    if(best)comparison.push(best);
   }
   setDepartureRounds(comparison);
   const missingCount=(r:Round)=>r.legs.filter((l,k)=>l.empty>(k===0?firstLimit:linkLimit)).length;
   // Reserve some space for feasible multi-gap candidates even when they are not yet economical.
   const exploratory=alternate.filter(r=>missingCount(r)>=2).sort((a,b)=>rank(a)-rank(b)).slice(0,3);
   const allFinished=[...complete,...alternate];
   const multi=allFinished.filter(r=>r.jobs.length>=2);
   const main=(multi.length?multi:allFinished).sort((a,b)=>rank(a)-rank(b));
   const seen=new Set<string>();F([...comparison,...main,...exploratory,...allFinished.sort((a,b)=>rank(a)-rank(b))].filter(r=>{const id=r.departureDate+'|'+r.jobs.map(j=>j.source==='flexible'?j.reference:j.id).join('|');if(seen.has(id))return false;seen.add(id);return true;}).slice(0,8));
   const linkSeen=new Set<string>();setMissing(missingLinks.sort((a,b)=>Number(Boolean(b.before))-Number(Boolean(a.before))||Math.abs(a.shift)-Math.abs(b.shift)||a.miles-b.miles).filter(x=>{const k=x.from.toLowerCase()+'|'+x.to.toLowerCase();if(linkSeen.has(k))return false;linkSeen.add(k);return true;}).slice(0,20));
   const gapSeen=new Set<string>();setGaps(incomplete.sort((a,b)=>b.round.jobs.length-a.round.jobs.length||rank(a.round,true)-rank(b.round,true)).filter(x=>{const k=x.round.place.toLowerCase();if(gapSeen.has(k))return false;gapSeen.add(k);return true;}).slice(0,6));
   A('Kandidater vid första avresedagen: '+candidateCount+'. Överskridna riktvärden – första tomsträckan: '+rejectedFirst+', mellan lass: '+rejectedLink+', retur: '+rejectedReturn+', tomandel: '+rejectedRatio+'. '+(comparison.length?'Genomförbara rundor visas för '+comparison.length+' avresedagar.':'Ingen komplett runda hittades. Se eventuella saknade länkar nedan.'));
  }catch{A('Ruttberäkningen misslyckades. Kontrollera Google Maps och försök igen.');}finally{B(false);}
 }
 const departureOptions=departureRounds.map(round=>{
  const paidHours=dailyHours(round).reduce((sum,day)=>sum+day.paid,0)/60;
  const prices=round.jobs.map(job=>quotes[job.id]??{tons:34,price:job.targetPricePerTon??0});
  const income=prices.every(quote=>quote.price>0)
    ?prices.reduce((sum,quote)=>sum+Math.max(34,quote.tons)*quote.price,0)
    :null;
  const cost=driverRate!==null&&vehicleRate!==null
    ?paidHours*driverRate+(round.loaded+round.empty)*vehicleRate+round.clock.nights*nightCost
    :null;
  return {round,paidHours,result:income!==null&&cost!==null?income-cost:null};
 });
 const baseline=departureOptions[0];
 const comparable=departureOptions.every(option=>option.result!==null);
 const preferred=[...departureOptions].sort((a,b)=>
  (comparable?(b.result??0)-(a.result??0):0)||
  a.round.empty-b.round.empty||a.paidHours-b.paidHours||
  b.round.jobs.length-a.round.jobs.length)[0];
 return <section className={styles.formCard}><h2>{automatic?'Dagens rekommendationer':'Hitta en runda'}</h2><p>Automatisk sökning bland Stena-anbud, stående lass, fasta och övriga körningar. Utan valt startlass. Kalkylgrund: BK1, minst 34 ton per lass, kalkylsnitt 65 km/h, max 80 km/h. Google Maps verifierar inte BK1-farbarhet.</p>{automatic&&<div className={styles.stats}><div><span>Tillgängliga anbud</span><strong>{jobs.filter(j=>j.source==='stena'&&j.date>=today&&!['cancelled','reserved'].includes(j.status)).length}</strong></div><div><span>Rundalternativ</span><strong>{rounds.length}</strong></div><div><span>Returbehov</span><strong>{gaps.length}</strong></div><div><span>Bästa lastandel</span><strong>{rounds.length?fmt(Math.max(...rounds.map(r=>100*r.loaded/Math.max(.001,r.loaded+r.empty))))+' %':'–'}</strong></div></div>}<div className={styles.formGrid}>
 <label>Tidigaste avresedag<input type="date" value={date} onChange={e=>D(e.target.value)}/></label>
 <label>Planeringsperiod<select value={days} onChange={e=>{const d=Number(e.target.value);Y(d);N(d-1);}}>{[1,2,3,4,5,6,7].map(n=><option key={n} value={n}>{n===1?'Endagsrunda':n===2?'1–2 dagar':'Upp till '+n+' dagar'}</option>)}</select></label>
 <label><input type="checkbox" checked={nights>0} disabled={days===1} onChange={e=>N(e.target.checked?days-1:0)}/> Tillåt övernattning</label>
 <label><input type="checkbox" checked={sunday} onChange={e=>U(e.target.checked)}/> Tillåt söndagskörning</label>
 </div><p><strong>{start} → {end}</strong> · {equipment||'Alla fordonstyper'} · Minsta möjliga tomkörning med justerbara gränser · Alla tillgängliga källor · Stena datumflex ±{dateFlex} dagar</p>
 <details><summary>Avancerade inställningar – ändra endast vid behov</summary><div className={styles.formGrid}>
 <label>Startplats<input value={start} onChange={e=>S(e.target.value)}/></label><label>Slutplats<input value={end} onChange={e=>E(e.target.value)}/></label>
 <label>Avresetid<input type="time" value={departure} onChange={e=>T(e.target.value)}/></label>
 
 
 <label>Lastbärartyp (tomt = alla)<input value={equipment} onChange={e=>Q(e.target.value)}/></label><label>Registreringsnummer (valfritt)<input value={reg} onChange={e=>G(e.target.value)}/></label>
 <label>Historisk delkostnad kr/mil (referens)<input type="number" min="0" value={rate} onChange={e=>R(Math.max(0,Number(e.target.value)))}/></label>
 <label>Fordonskostnad exkl. chaufför, kr/mil<input type="number" min="0" placeholder="Ange verifierad kostnad" value={vehicleRate??''} onChange={e=>setVehicleRate(e.target.value===''?null:Math.max(0,Number(e.target.value)))}/></label>
 <label>Chaufförskostnad inkl. PO, kr/betald timme<input type="number" min="0" placeholder="Ange verifierad kostnad" value={driverRate??''} onChange={e=>setDriverRate(e.target.value===''?null:Math.max(0,Number(e.target.value)))}/></label><label>Merkostnad kr/natt<input type="number" min="0" value={nightCost} onChange={e=>C(Number(e.target.value))}/></label>
 <label>Riktvärde tommil till första lass<input type="number" min="0" max="100" step="1" value={firstLimit} onChange={e=>setFirstLimit(Math.max(0,Number(e.target.value)))}/></label>
 <label>Riktvärde tommil mellan lass<input type="number" min="0" max="100" step="1" value={linkLimit} onChange={e=>setLinkLimit(Math.max(0,Number(e.target.value)))}/></label>
 <label>Riktvärde tommil hem<input type="number" min="0" max="100" step="1" value={homeLimit} onChange={e=>setHomeLimit(Math.max(0,Number(e.target.value)))}/></label>
 <label>Riktvärde tomkörningsandel %<input type="number" min="0" max="100" value={emptyLimit} onChange={e=>setEmptyLimit(Math.min(100,Math.max(0,Number(e.target.value))))}/></label>
 <label>Datumflexibilitet Stena (± kalenderdagar)<input type="number" min="0" max="2" step="1" value={dateFlex} onChange={e=>setDateFlex(Math.min(2,Math.max(0,Math.floor(Number(e.target.value)))))}/></label>
 <label>Marginalmål %<input type="number" min="0" max="95" value={margin} onChange={e=>setMargin(Math.min(95,Math.max(0,Number(e.target.value))))}/></label><label>Prioritering<select value={mode} onChange={e=>M(e.target.value)}><option value="loaded">Hög lastandel och fler uppdrag</option><option value="empty">Lägsta tomkörningsandel</option></select></label>
 
 </div><p>Max nätter borta: {Math.min(nights,days-1)}. Ordinarie inställningar används automatiskt.</p></details><p>Planeringsmål: 9 timmar faktisk körtid per kalenderdag när kör- och vilotider medger det. Minst 8 timmar betald tid varje kalenderdag i rundan, inklusive dagar utan körning. Arbete över 8 timmar räknas fullt. För ekonomisk kalkyl krävs separata verifierade kostnader för fordon och chaufför; historisk milkostnad är endast referens. Standard: vardagar 07–16, senast 15.30, 30 min per hantering. Högst 9 h körtid per pass, 45 min rast senast efter 4 h 30 min körning och minst 11 h dygnsvila. Väntan räknas som arbetstid med 0 min körtid. Planerade raster och vilor förutsätter att föraren disponerar tiden fritt och kan stanna lämpligt. Lastbil max 80 km/h även på motorväg. Körtid per delsträcka = högsta av Google personbilstid +15 % och sträckan vid 65 km/h. Uppskattning, inte lastbilsspecifik vägprofil. Ingen färdskrivarkontroll.</p>
 <button type="button" disabled={busy} onClick={()=>void find()}>{busy?'Beräknar rundor…':'Hitta en runda'}</button><p role="status">{notice}</p>
 {baseline&&preferred&&<section className={styles.routeCard}>
  <h3>Jämför avresedagar</h3>
  <p>{departureOptions.length===1?'Genomförbar avresa':comparable?'Bäst kalkylerat täckningsbidrag':'Minst tomkörning bland alternativen'} <strong>{preferred.round.departureDate}</strong>.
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
 const costReady=vehicleRate!==null&&driverRate!==null;
 const totalMiles=r.loaded+r.empty, effectiveRate=vehicleRate??0, totalCost=totalMiles*effectiveRate+r.clock.nights*nightCost+paidHours*(driverRate??0);
 const rows=r.jobs.map((j,k)=>{const l=r.legs[k],direct=(l.empty+l.loaded)*effectiveRate;const share=totalMiles>0?(l.empty+l.loaded)/Math.max(0.001,r.legs.reduce((s,x)=>s+x.empty+x.loaded,0)):1/r.jobs.length;const common=totalCost-r.legs.reduce((s,x)=>s+(x.empty+x.loaded)*effectiveRate,0);const cost=direct+common*share;const entered=quotes[j.id]??{tons:34,price:j.targetPricePerTon??0};const q={...entered,tons:Math.max(34,entered.tons)};return {j,l,cost,q,revenue:q.tons*q.price};});
 const allPriced=rows.every(x=>x.q.tons>0&&x.q.price>0);const revenue=rows.reduce((s,x)=>s+x.revenue,0);
 return <article key={i} className={styles.routeCard}><h3>{r.legs.some((l,k)=>l.empty>(k===0?firstLimit:linkLimit))||r.empty-r.legs.reduce((s,l)=>s+l.empty,0)>homeLimit||r.empty/Math.max(.001,totalMiles)*100>emptyLimit?'Alternativ runda':'Runda inom riktvärden'} {i+1} · Avresa {r.departureDate} · {r.jobs.length} uppdrag</h3><p><strong>{fmt(r.loaded+r.empty)} mil</strong> totalt · {fmt(r.empty)} mil tomt · {fmt(r.driving/60)} h körning · {r.clock.nights} nätter</p><p>{costReady?'Kalkylkostnad '+fmt(totalCost)+' kr':'Kostnad ej komplett – ange separata fordons- och chaufförskostnader. Historisk referens '+fmt(totalMiles*rate)+' kr.'} Intäkter och budpris ej verifierade. Körningen är preliminär och kräver kontroll av tillgänglig mängd, aktuella anbud, BK1-vägar och förarhistorik.</p>{r.legs.some(l=>l.dateShift!==0)&&<p className={styles.warning} role="status"><strong>Kolla om datumflytt är möjlig.</strong> Rundan förutsätter godkänd ändring av Stenas leveransdatum.</p>}<p>Tomkörningsandel {fmt(r.empty/Math.max(0.001,totalMiles)*100)} % · Första tomsträckan {fmt(r.legs[0]?.empty??0)} mil · Avslutande tommil {fmt(r.empty-r.legs.reduce((s,x)=>s+x.empty,0))}</p>
 <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Dag</th><th>Körtid (mål 9 h)</th><th>Arbetstid</th><th>Betald tid (min 8 h)</th><th>Chaufförskostnad</th></tr></thead><tbody>{daily.map(d=><tr key={d.day}><td>{dateAdd(r.departureDate,d.day)}</td><td>{fmt(d.drive/60)} h {d.drive===0?'· Stillastående':''}</td><td>{fmt(d.work/60)} h</td><td>{fmt(d.paid/60)} h</td><td>{driverRate===null?'–':fmt(d.paid/60*driverRate)+' kr'}</td></tr>)}</tbody></table></div><p><strong>{fmt(paidHours)} h betald tid</strong> · {fmt(workHours)} h arbete · {fmt(r.driving/60/daily.length)} h körtid/dag i snitt · {fmt(paidHours-workHours)} h garantibetald tid.</p>
 <div className={styles.chain}><strong>Rundans körkedja</strong><ol>{r.jobs.map((j,k)=><li key={k}><span>{k+1}</span><div>{r.legs[k].empty>(k===0?firstLimit:linkLimit)&&<small className={styles.warning}>Sök anslutande lass: {k===0?resultStart:r.jobs[k-1].destination} → {j.origin} · {fmt(r.legs[k].empty)} mil</small>}<strong>{j.origin} → {j.destination}</strong><small>{r.legs[k].deliveryDate} · {j.source==='stena'?'Stena-anbud – ej bokat':j.source==='flexible'?'Stående möjlighet – bekräfta avrop':'Registrerat uppdrag'} · {fmt(r.legs[k].loaded)} lastade mil</small></div></li>)}</ol><small>Slutpunkt: {resultEnd} · {fmt(r.empty-r.legs.reduce((sum,l)=>sum+l.empty,0))} mil avslutande tomkörning. Saknade lass kräver ny tidsprövning.</small></div>
 <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Lass</th><th>Lastat / tomt mil</th><th>Delkostnad inkl gemensamt</th><th>Kalkylton (min 34)</th><th>Bud kr/ton</th><th>Intäkt</th><th>Resultat</th><th>Bud vid marginalmål</th></tr></thead><tbody>{rows.map(({j,l,cost,q,revenue:income})=><tr key={j.id+'-'+l.deliveryDate+'-'+l.empty}><td>{j.origin} → {j.destination}<small>{j.title} · Målpris {j.targetPricePerTon??'saknas'}{j.source==='flexible'&&!j.quantity?' · Tillgänglig mängd ej bekräftad':''}</small><small>Leverans: {l.deliveryDate}</small>{l.dateShift!==0&&<small className={styles.warning}>Kolla om datumflytt är möjlig: {j.date} → {l.deliveryDate} ({l.dateShift>0?'+':''}{l.dateShift} dagar)</small>}</td><td>{fmt(l.loaded)} / {fmt(l.empty)}</td><td>{costReady?fmt(cost)+' kr':'–'}</td><td><input aria-label="Kalkylton (minst 34)" type="number" min="34" value={quotes[j.id]?.tons??34} onChange={e=>setQuotes(v=>({...v,[j.id]:{...q,tons:Math.max(0,Number(e.target.value))}}))}/></td><td><input aria-label="Bud kr per ton" type="number" min="0" value={q.price||''} onChange={e=>setQuotes(v=>({...v,[j.id]:{...q,price:Math.max(0,Number(e.target.value))}}))}/></td><td>{q.tons>0&&q.price>0?fmt(income)+' kr':'–'}</td><td>{costReady&&q.tons>0&&q.price>0?fmt(income-cost)+' kr':'–'}</td><td>{costReady&&q.tons>0?fmt(cost/(1-margin/100)/q.tons)+' kr/ton':'–'}{costReady&&q.tons>0&&rows.filter(x=>x.j.id!==j.id).every(x=>x.q.tons>0&&x.q.price>0)&&<small>Villkorat rundbud: {fmt(Math.max(0,totalCost/(1-margin/100)-(revenue-income))/q.tons)} kr/ton</small>}</td></tr>)}</tbody></table></div>
 <p><strong>Hela rundan:</strong> {costReady?<>kalkylkostnad {fmt(totalCost)} kr · {allPriced?'Intäkt '+fmt(revenue)+' kr · Resultat '+fmt(revenue-totalCost)+' kr · Marginal '+fmt((revenue-totalCost)/revenue*100)+' %':'Komplettera pris på samtliga lass för resultat.'} · Intäktskrav {fmt(totalCost/(1-margin/100))} kr.</>:<>Komplettera fordonskostnad och chaufförskostnad för resultat och budpris.</>}</p><p>Fordonskostnad och chaufförskostnad beräknas separat. Gemensam retur, chaufförskostnad och nattkostnad fördelas proportionellt efter mil. Villkorat rundbud förutsätter alla övriga lass. Kalkylen räknar minst 34 ton per lass; BK1 är obligatorisk kalkylgrund; kontrollera faktisk tillåten lastvikt och debiterbar mängd.</p><ol>{r.stops.map((s,k)=><li key={k}>{stopTime(r.departureDate,s)} · {s.label}</li>)}</ol><a target="_blank" rel="noreferrer" href={'https://www.google.com/maps/dir/?'+new URLSearchParams({api:'1',travelmode:'driving',origin:location(resultStart),destination:location(resultEnd),waypoints:r.jobs.flatMap(j=>[location(j.origin),location(j.destination)]).join('|')})}>Visa runda i Google Maps</a><p>Stena-anbud är inte bokade. Endast BK1 som kalkylgrund. Kontrollera faktisk BK1-farbarhet, axeltryck, bruttovikt, parkering, veckovila och övrig arbetstid innan tilldelning.</p></article>})}
 <details><summary>Kompletterande affärsmöjligheter och returlass</summary>
 {missing.length>0&&<section className={styles.routeCard}><h3>Affärsmöjligheter – saknade lass</h3><p>Förslag på utgående lass och länkar mellan verkliga uppdrag. Ett hypotetiskt kompletteringslass har tidsprövats med 30 minuter lastning och lossning. Det är inte bokat och ger ingen säker intäkt.</p>{[false,true].map(intermediate=>{const items=missing.filter(x=>Boolean(x.before)===intermediate);return items.length>0&&<div key={String(intermediate)}><h4>{intermediate?'Kompletteringslass mellan orter':'Utgående lass att söka'}</h4>{items.slice(0,8).map(x=><article key={x.from+'|'+x.to} className={styles.candidate}><div className={styles.candidateBody}><strong>Sök lass: {x.from} → {x.to}</strong><p>{x.date} · {fmt(x.miles)} mil som kan ersätta en tomsträcka.</p>{x.before&&<p>Föregående uppdrag: {x.before}</p>}<p>Därefter tillgängligt uppdrag: {x.after}</p><small>{x.finish?'Hemkomst ryms preliminärt':'Ytterligare planering krävs för hemkomst'} · återstående direkt hemsträcka {fmt(x.home)} mil{ x.shift!==0?' · Stena-datum måste godkännas ('+x.shift+' dagar)':''}</small></div></article>)}</div>;})}</section>}
 {gaps.length>0&&<section className={styles.routeCard}><h3>Affärsmöjligheter – returlass saknas</h3><p>Genomförbara utgående körkedjor där en lång tomretur hindrar en rekommendation. Sök last från sista lossningsorten mot hemorten. Ingen retur är bokad.</p>{gaps.map(({round:r,home})=><article key={r.place} className={styles.candidate}><div className={styles.candidateBody}><strong>{r.jobs.map(j=>j.origin+' → '+j.destination).join(' / ')}</strong>{r.legs.some(l=>l.dateShift!==0)&&<p className={styles.warning}>Kolla om datumflytt är möjlig: {r.jobs.map((j,k)=>r.legs[k].dateShift!==0?j.origin+' → '+j.destination+': '+j.date+' → '+r.legs[k].deliveryDate:null).filter(Boolean).join(' · ')}</p>}<p>Sök returlass från {r.place} mot {resultEnd}. Utgående tommil: {fmt(r.empty)}.</p><small>Direkt tomretur: {fmt(home)} mil · historisk kostnadsreferens {fmt(home*rate)} kr (inte garanterad besparing)</small></div></article>)}</section>}
 {rounds.some(r=>r.legs.filter((l,k)=>l.empty>(k===0?firstLimit:linkLimit)).length>=2)&&<section className={styles.routeCard}><h3>Flera saknade lass i samma körkedja</h3><p>Här visas vilka tomsträckor som behöver ersättas för att göra en längre körkedja mer lönsam. Nuvarande tidsschema räknar sträckorna som tomkörning. Kompletteringslass är inte bokade och kräver en ny tidsprövning med lastning och lossning.</p>{rounds.filter(r=>r.legs.filter((l,k)=>l.empty>(k===0?firstLimit:linkLimit)).length>=2).slice(0,3).map((r,i)=><div key={i}><strong>Kedja med {r.jobs.length} uppdrag och {r.legs.filter((l,k)=>l.empty>(k===0?firstLimit:linkLimit)).length} kompletteringsbehov</strong><ol>{r.legs.map((l,k)=>l.empty>(k===0?firstLimit:linkLimit)?<li key={k}>Sök lass: {k===0?resultStart:r.jobs[k-1].destination} → {r.jobs[k].origin} ({fmt(l.empty)} mil) före {r.jobs[k].title}, leverans {l.deliveryDate}</li>:null)}</ol></div>)}</section>}

 </details>
 </section>;
}
