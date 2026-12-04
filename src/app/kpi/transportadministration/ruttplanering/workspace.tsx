'use client';

import {useMemo,useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {googleReturnRouteMatrix} from '@/app/_components/google-address-field';
import {useGoogleMapsKey} from '@/app/_components/google-maps-provider';
import {routeMapUrl,type RouteOpportunity,type SavedRouteJob} from '@/lib/hub/route-opportunities';
import type {RoutePlannerData} from '@/lib/hub/route-planner-server';
import {saveRouteJob,type RouteJobInput} from './actions';
import styles from './workspace.module.css';
import RoundFinder from './round-finder';
import BearingPlanner from './bearing-planner';
import WeekPuzzle from './week-puzzle';

const dateLabel=(date:string)=>new Intl.DateTimeFormat('sv-SE',{day:'numeric',month:'short',weekday:'short',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
const stamp=(date:string)=>new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Stockholm'}).format(new Date(date));
const weekdayNames=['Mån','Tis','Ons','Tor','Fre','Lör','Sön'];
type Match={job:RouteOpportunity; miles:number|null; minutes:number|null; equipmentWarning:boolean};
type KindFilter='all'|'stena'|'known'|'fixed'|'humla'|'flexible';
function countryPlace(place:string){
 if(/^NO-|\bNorge\b|\bNorway\b/i.test(place))return place.replace(/^NO-/i,'')+', Norge';
 if(/^DK-|\bDanmark\b/i.test(place))return place.replace(/^DK-/i,'')+', Danmark';
 return place+', Sverige';
}
function nextDay(date:string,days:number){
 return new Date(Date.parse(date+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
}
const startingForm=(today:string):RouteJobInput=>({
 kind:'known',title:'',customer:'',origin:'',destination:'',
 firstDate:today,lastDate:today,weekdays:[1,2,3,4,5],startTime:'',endTime:'',
 equipment:'',vehicle:'',quantity:null,notes:'',status:'planned',
});
const labels:Record<RouteOpportunity['source'],string>={
 stena:'Stena anbud',known:'Känt lass',fixed:'Fast körning',humla:'Humla-order',flexible:'Stående lass',
};
const statusLabels:Record<string,string>={
 available:'Tillgänglig',planned:'Planerad',reserved:'Reserverad',cancelled:'Avslutad',
};
function getStatus(job:RouteOpportunity){return statusLabels[job.status]??job.status;}

export default function RoutePlannerWorkspace({data,today,storageScope}:{data:RoutePlannerData;today:string;storageScope:string}){
 const router=useRouter();
 const mapsKey=useGoogleMapsKey();
 const [tab,setTab]=useState<'puzzle'|'overview'|'round'|'bearing'|'bank'>('puzzle');
 const [query,setQuery]=useState('');
 const [sourceFilter,setSourceFilter]=useState<KindFilter>('all');
 const [dateFrom,setDateFrom]=useState(today);
 const [dateTo,setDateTo]=useState(nextDay(today,21));
 const [anchorId,setAnchorId]=useState('');
 const [chain,setChain]=useState<RouteOpportunity[]>([]);
 const [matches,setMatches]=useState<Match[]>([]);
 const [evaluated,setEvaluated]=useState(false);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [form,setForm]=useState<RouteJobInput>(()=>startingForm(today));
 const [formOpen,setFormOpen]=useState(false);
 const all=useMemo(()=>data.opportunities.filter(job=>job.source==='stena'||job.date>=today),[data.opportunities,today]);
 const visible=useMemo(()=>{
   const term=query.toLocaleLowerCase('sv-SE').trim();
   return all.filter(job=>{
     if(sourceFilter!=='all'&&job.source!==sourceFilter)return false;
     if(job.source!=='flexible'&&(job.date<dateFrom||job.date>dateTo))return false;
     return !term||[job.origin,job.destination,job.title,job.customer,job.goods,job.notes,job.reference]
       .join(' ').toLocaleLowerCase('sv-SE').includes(term);
   }).sort((a,b)=>a.date.localeCompare(b.date)||a.origin.localeCompare(b.origin,'sv'));
 },[all,query,sourceFilter,dateFrom,dateTo]);
 const anchor=all.find(job=>job.id===anchorId)??null;
 const sourceCounts={
   stena:all.filter(j=>j.source==='stena').length,
   known:data.saved.filter(j=>j.kind==='known'&&j.status!=='cancelled').length,
   fixed:data.saved.filter(j=>j.kind==='fixed'&&j.status!=='cancelled').length,
   humla:all.filter(j=>j.source==='humla').length,
 };
 function choose(job:RouteOpportunity){
   setAnchorId(job.id);setChain([job]);setMatches([]);setEvaluated(false);
   setNotice('Vald utgångskörning: '+job.origin+' – '+job.destination+'. Välj "Hitta anslutande lass".');
 }
 async function calculate(){
   if(!anchor)return;
   setMatches([]);setEvaluated(false);setNotice('');
   if(!mapsKey){setNotice('Google Maps måste vara anslutet under Integrationer / Google för att beräkna vägsträckor.');return;}
   // Stena's delivery date is not a guaranteed loading time. Search only plausible neighboring dates.
   const lastDate=nextDay(anchor.date,2);
   const used=new Set(chain.map(j=>j.id));
   const options=all.filter(j=>!used.has(j.id)&&j.date>=anchor.date&&j.date<=lastDate
     &&j.status!=='cancelled'&&j.origin.trim()&&j.destination.trim()).slice(0,150);
   if(options.length===0){setEvaluated(true);setNotice('Inga uppdrag inom tre kalenderdagar efter den valda körningen.');return;}
   setBusy(true);
   try {
     const estimates:({miles:string;driveMinutes:string}|undefined)[]=[];
     for(let i=0;i<options.length;i+=10){
       const slice=options.slice(i,i+10);
       const result=await googleReturnRouteMatrix(mapsKey,
         {address:countryPlace(anchor.destination)},slice.map(j=>({address:countryPlace(j.origin)})));
       estimates.push(...result);
     }
     setMatches(options.map((job,index)=>{
       const route=estimates[index];
       const miles=route&&Number.isFinite(Number(route.miles))?Number(route.miles):null;
       const minutes=route&&Number.isFinite(Number(route.driveMinutes))?Number(route.driveMinutes):null;
       return {job,miles,minutes,equipmentWarning:!!(anchor.equipment&&job.equipment
         &&anchor.equipment!=='Ej angivet'&&job.equipment!=='Ej angivet'
         &&anchor.equipment.toLocaleUpperCase('sv')!==job.equipment.toLocaleUpperCase('sv'))};
     }).sort((a,b)=>(a.miles??999999)-(b.miles??999999)).slice(0,40));
     setEvaluated(true);
     setNotice('Beräknade tomsträckor från första körningens lossningsort till nästa lastningsort. Kontrollera alltid tider och lastbärare.');
   }catch {
     setNotice('Google kunde inte beräkna vägrutterna. Kontrollera Maps-anslutningen och orterna.');
   }finally {setBusy(false);}
 }
 function appendToChain(job:RouteOpportunity){
   if(!anchor||chain.length>=12)return;
   setChain(previous=>[...(previous.length?previous:[anchor]),job]);
   setAnchorId(job.id);setMatches([]);setEvaluated(false);
   setNotice('Lasset är tillagt i körkedjan. Sök från nästa lossningsort för att bygga vidare.');
 }
 function chainUrl(){
   const points=chain.flatMap(job=>[countryPlace(job.origin),countryPlace(job.destination)]);
   if(points.length<2)return '';
   const query=new URLSearchParams({api:'1',travelmode:'driving',origin:points[0],destination:points[points.length-1]});
   if(points.length>2)query.set('waypoints',points.slice(1,-1).join('|'));
   return 'https://www.google.com/maps/dir/?'+query.toString();
 }
 function edit(job:SavedRouteJob){
   setForm({
     objectId:job.object_id,kind:job.kind,title:job.title,customer:job.customer??'',
     origin:job.origin,destination:job.destination,firstDate:job.first_date,lastDate:job.last_date,
     weekdays:job.weekdays,startTime:job.start_time??'',endTime:job.end_time??'',
     equipment:job.equipment??'',vehicle:job.vehicle??'',quantity:job.quantity,
     notes:job.notes??'',status:job.status as RouteJobInput['status'],
   });
   setFormOpen(true);setNotice('Redigerar '+job.title);
 }
 async function submit(event:FormEvent<HTMLFormElement>){
   event.preventDefault();setBusy(true);setNotice('');
   try {
     const result=await saveRouteJob(form);
     if(result.error){setNotice(result.error);return;}
     setForm(startingForm(today));setFormOpen(false);
     setNotice('Körningen är sparad i Humla Hub.');
     router.refresh();
   }catch{setNotice('Körningen kunde inte sparas.');}
   finally{setBusy(false);}
 }
 const controls=(name:keyof RouteJobInput,value:string)=>
   setForm(prev=>({...prev,[name]:value}));
 return <div className={'content '+styles.workspace}>
   <div className={styles.formActions}><button type="button" className={tab==='puzzle'?'':'secondary'} onClick={()=>setTab('puzzle')}>Veckopusslet</button><button type="button" className={tab==='overview'?'':'secondary'} onClick={()=>setTab('overview')}>Automatiska förslag</button><button type="button" className={tab==='round'?'':'secondary'} onClick={()=>setTab('round')}>Hitta en runda</button><button type="button" className={tab==='bank'?'':'secondary'} onClick={()=>setTab('bank')}>Körningsbank / register</button>
     <button type="button" className={tab==='bearing'?'':'secondary'} onClick={()=>setTab('bearing')}>Bärighet på rutten</button></div>
   {tab==='puzzle'?<WeekPuzzle jobs={data.opportunities} today={today} storageScope={storageScope} reportError={data.reportError}/>:tab==='bearing'?<BearingPlanner/>:tab!=='bank'?<RoundFinder key={tab} jobs={all} today={today} automatic={tab==='overview'}/>:<>
   <section className={styles.hero}>
     <div><h2>Gemensam körningsbank</h2><p>Matcha Stenas dagliga anbud med fasta körningar, kända lass och verifierade planerade Humla-ordrar.</p></div>
     <button type="button" onClick={()=>{setForm(startingForm(today));setFormOpen(v=>!v);}}>
       {formOpen?'Stäng registrering':'+ Lägg till körning'}
     </button>
   </section>
   <div className={styles.stats}>
     <div><span>Stena – senaste rapporten</span><strong>{sourceCounts.stena}</strong></div>
     <div><span>Kända enstaka lass</span><strong>{sourceCounts.known}</strong></div>
     <div><span>Fasta körningsupplägg</span><strong>{sourceCounts.fixed}</strong></div>
     <div><span>Planerade Hub-ordrar med platser</span><strong>{sourceCounts.humla}</strong></div>
   </div>
   <section className={styles.report}>
     <strong>Rapport från Stena:</strong> {data.reportAt?stamp(data.reportAt):'Ingen rapport ännu'}
     {data.reportError&&<span className={styles.warning} role="alert"> {data.reportError}</span>}
     <p>Gmail-importen sparar Excel-filen i Hub. Anbuden tolkas från den senast mottagna rapporten när denna vy öppnas. Saknas en körning i morgondagens rapport betyder det inte att den är vunnen.</p>
   </section>

   {formOpen&&<section className={styles.formCard}>
     <h3>{form.objectId?'Redigera körning':'Registrera känt eller fast uppdrag'}</h3>
     <form onSubmit={submit}>
       <div className={styles.formGrid}>
         <label>Typ<select value={form.kind} onChange={e=>setForm(v=>({...v,kind:e.target.value as RouteJobInput['kind'],lastDate:e.target.value==='known'?v.firstDate:v.lastDate}))}>
           <option value="known">Enstaka känt lass</option><option value="fixed">Fast / återkommande körning</option><option value="flexible">Stående lass – utan datum</option>
         </select></label>
         <label>Status<select value={form.status} onChange={e=>setForm(v=>({...v,status:e.target.value as RouteJobInput['status']}))}>
           <option value="available">Tillgänglig / möjlig</option><option value="planned">Redan planerad körning</option>
           <option value="reserved">Reserverad</option><option value="cancelled">Avslutad</option>
         </select></label>
         <label>Rubrik<input required maxLength={160} value={form.title} onChange={e=>controls('title',e.target.value)} placeholder="Till exempel Karlshamn – Jönköping"/></label>
         <label>Kund / uppdragsgivare<input value={form.customer} onChange={e=>controls('customer',e.target.value)}/></label>
         <label>Lastningsort<input required maxLength={160} value={form.origin} onChange={e=>controls('origin',e.target.value)}/></label>
         <label>Lossningsort<input required maxLength={160} value={form.destination} onChange={e=>controls('destination',e.target.value)}/></label>
         {form.kind!=='flexible'&&<label>{form.kind==='fixed'?'Gäller från':'Datum'}<input type="date" required value={form.firstDate} onChange={e=>setForm(v=>({...v,firstDate:e.target.value,lastDate:v.kind==='known'?e.target.value:v.lastDate}))}/></label>}
         {form.kind==='fixed'&&<label>Gäller till<input type="date" required value={form.lastDate} min={form.firstDate} onChange={e=>controls('lastDate',e.target.value)}/></label>}
         <label>Tidigast / avgångstid<input type="time" value={form.startTime} onChange={e=>controls('startTime',e.target.value)}/></label>
         <label>Senast / sluttid<input type="time" value={form.endTime} onChange={e=>controls('endTime',e.target.value)}/></label>
         <label>Fordon / lastbärartyp<input value={form.equipment} onChange={e=>controls('equipment',e.target.value)} placeholder="Till exempel LVX, bil och släp"/></label>
         <label>Registreringsnummer, om känt<input value={form.vehicle} onChange={e=>controls('vehicle',e.target.value)} placeholder="Valfritt"/></label>
         <label>Antal lass / lastbärare<input type="number" min={1} max={999} value={form.quantity??''}
           onChange={e=>setForm(v=>({...v,quantity:e.target.value?Number(e.target.value):null}))}/></label>
       </div>
       {form.kind==='fixed'&&<div className={styles.weekdays}>
         <strong>Återkommer veckodagar</strong>
         {weekdayNames.map((day,index)=><label key={day}>
           <input type="checkbox" checked={form.weekdays.includes(index+1)}
             onChange={e=>setForm(v=>({...v,weekdays:e.target.checked?
               [...v.weekdays,index+1].sort():v.weekdays.filter(d=>d!==index+1)}))}/>{day}
         </label>)}
       </div>}
       <label className={styles.noteLabel}>Övrig information<textarea rows={2} maxLength={2500} value={form.notes}
         onChange={e=>controls('notes',e.target.value)} placeholder="Lastplats, lossning, tidsfönster, instruktioner eller möjlig returlast"/></label>
       <div className={styles.formActions}>
         <button type="submit" disabled={busy}>{busy?'Sparar…':'Spara i körningsbanken'}</button>
         <button className="secondary" type="button" onClick={()=>{setForm(startingForm(today));setFormOpen(false);}}>Avbryt</button>
       </div>
     </form>
   </section>}

   {data.saved.length>0&&<section className={styles.saved}>
     <h3>Mina registrerade körningsupplägg</h3>
     <div className={styles.savedRows}>{data.saved.slice(0,60).map(job=><div key={job.object_id}>
       <span>{job.kind==='fixed'?'Fast körning':job.kind==='flexible'?'Stående lass':'Känt lass'} · {job.title} · {job.origin} – {job.destination}</span>
       <button className="secondary" type="button" onClick={()=>edit(job)}>Ändra</button>
     </div>)}</div>
   </section>}

   <section className={styles.listCard}>
     <div className={styles.head}><div><h3>Alla körningar</h3>
       <p>Välj ett uppdrag som utgångspunkt. Sökningen visar möjligheter till nästa lass från samma eller närliggande ort.</p></div>
       <strong>{visible.length} visade</strong></div>
     <div className={styles.filters}>
       <label>Sök<input type="search" placeholder="Ort, artikel, kund, anbudsnummer" value={query} onChange={e=>setQuery(e.target.value)}/></label>
       <label>Källa<select value={sourceFilter} onChange={e=>setSourceFilter(e.target.value as KindFilter)}>
         <option value="all">Alla källor</option>
         <option value="stena">Stena anbud</option><option value="known">Kända lass</option>
         <option value="fixed">Fasta körningar</option><option value="humla">Humla-ordrar</option><option value="flexible">Stående lass</option>
       </select></label>
       <label>Från<input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/></label>
       <label>Till<input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)}/></label>
     </div>
     <div className={styles.tableScroll}>
       <table className={styles.table}><thead><tr>
         <th>Datum</th><th>Källa</th><th>Från</th><th>Till</th><th>Last / uppdrag</th><th>Status</th><th></th>
       </tr></thead><tbody>
         {visible.slice(0,250).map(job=><tr key={job.id} className={anchorId===job.id?styles.selected:undefined}>
           <td>{job.source==='flexible'?'Flexibelt':dateLabel(job.date)}{job.timeStart&&<small>Från {job.timeStart}</small>}</td>
           <td><span className={styles.source}>{labels[job.source]}</span></td>
           <td><strong>{job.origin}</strong></td><td><strong>{job.destination}</strong></td>
           <td>{job.goods||job.title}<small>{job.equipment}{job.quantity?' · '+job.quantity+' st':''}{job.loadStatus?' · '+job.loadStatus:''}</small></td>
           <td>{getStatus(job)}</td>
           <td><button type="button" className={anchorId===job.id?styles.chosen:''} onClick={()=>choose(job)}>Välj</button></td>
         </tr>)}
       </tbody></table>
       {!visible.length&&<p className={styles.empty}>Inga körningar i urvalet. Ändra datum eller lägg till ett känt lass.</p>}
       {visible.length>250&&<p>Visar de 250 första körningarna. Filtrera på ort, kund eller datum för fler.</p>}
     </div>
   </section>

   <section className={styles.routeCard}>
     {chain.length>0&&<div className={styles.chain}>
       <div className={styles.head}><h3>Vald körkedja · {chain.length} körning{chain.length===1?'':'ar'}</h3>
         <a href={chainUrl()} target="_blank" rel="noreferrer">Visa hela körkedjan i Google Maps</a>
       </div>
       <ol>{chain.map((job,index)=><li key={job.id}>
         <span>{index+1}</span><div><strong>{job.origin} → {job.destination}</strong>
         <small>{dateLabel(job.date)} · {labels[job.source]} · {getStatus(job)}</small></div>
       </li>)}</ol>
       {chain.length>=12&&<p>Max tolv körningar i den manuella körkedjan.</p>}
     </div>}
     <div className={styles.head}><div><h3>Hitta nästa lass eller returkörning</h3>
       <p>{anchor?anchor.origin+' → '+anchor.destination+' · '+dateLabel(anchor.date):'Välj först en körning i listan ovan.'}</p>
       </div>
       <button type="button" disabled={!anchor||busy} onClick={()=>void calculate()}>{busy?'Beräknar…':'Hitta anslutande lass'}</button>
     </div>
     {anchor&&<div className={styles.anchor}>
       <strong>{labels[anchor.source]} · {anchor.title}</strong>
       <span>{anchor.date} · {anchor.equipment} · {getStatus(anchor)}</span>
       <p>{anchor.notes||'Inga särskilda instruktioner angivna.'}</p>
     </div>}
     {notice&&<p className={styles.notice} role="status">{notice}</p>}
     {evaluated&&<div className={styles.candidates}>
       {!matches.length?<p>Inga beräknade förslag inom datumintervallet.</p>:matches.map((item,index)=><article key={item.job.id} className={styles.candidate}>
         <div className={styles.rank}>{index+1}</div>
         <div className={styles.candidateBody}>
           <div className={styles.candidateTop}><strong>{item.job.origin} → {item.job.destination}</strong>
             <span>{labels[item.job.source]} · {dateLabel(item.job.date)}</span></div>
           <p>{item.job.goods||item.job.title} · {getStatus(item.job)}</p>
           {item.equipmentWarning&&<p className={styles.warning}>Olika lastbärartyper – kontrollera fordonskompatibilitet.</p>}
           {item.job.timeStart&&<small>Starttid: {item.job.timeStart} {item.job.timeEnd?'– '+item.job.timeEnd:''}</small>}
         </div>
         <div className={styles.distance}><strong>{item.miles==null?'Ej beräknad':item.miles.toLocaleString('sv-SE',{maximumFractionDigits:1})+' mil'}</strong>
           <small>{item.minutes==null?'':Math.round(item.minutes)+' min'} tomkörning</small></div>
         <div className={styles.matchActions}>
           <button type="button" disabled={chain.length>=4} onClick={()=>appendToChain(item.job)}>Lägg i körkedja</button>
           <a href={routeMapUrl(anchor!,item.job)} target="_blank" rel="noreferrer">Visa Google-rutt</a>
         </div>
       </article>)}
     </div>}
     <p className={styles.disclaimer}>
       Ruttförslagen är beslutsstöd, inte bokade transporter. Stena anger leveransdatum och orter men normalt inte fullständiga tidsfönster.
       Google Maps vägsträcka är inte lastbilsanpassad; kontrollera BK1/BK4, totalvikt, höjd, lastning, kör- och vilotid och tillgänglig kapacitet.
       Priser eller besparingar visas inte utan verifierade underlag.
     </p>
   </section>
 </>}
 </div>;
}
