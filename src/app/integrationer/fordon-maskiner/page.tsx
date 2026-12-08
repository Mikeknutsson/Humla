"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
type TechnicalRun={started_at:string;state:'ok'|'partial'|'error';summary:{received?:number;registry?:number;expected?:number;unmapped?:number;message?:string;manual?:boolean}};
const labels={ok:'Klar',partial:'Delvis synkroniserad',error:'Fel'};
export default function Page(){
 const [technical,setTechnical]=useState<TechnicalRun[]>([]),[technicalError,setTechnicalError]=useState('');
 useEffect(()=>{
   let active=true;
   fetch('/api/integrationer/fordonskontrollen/teknisk-status').then(r=>{
     if(!r.ok)throw Error('Synkstatus kunde inte läsas.');
     return r.json();
   }).then(rows=>{if(active)setTechnical(rows);}).catch(e=>{if(active)setTechnicalError(e.message);});
   return ()=>{active=false;};
 },[]);
 const [busy,setBusy]=useState(false),[result,setResult]=useState(""),[details,setDetails]=useState("");
 async function run(action:string){setBusy(true);setResult("");try{
 const r=await fetch("/api/integrationer/fordonskontrollen",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action})});
 const j=await r.json();setDetails(JSON.stringify(j,null,2));setResult(r.ok?"Synkronisering utförd – kontrollera resultatet nedan.":j.error||"Synkronisering misslyckades");
 }catch(e){setResult(String(e));}finally{setBusy(false);}}
 return <><Link href="/integrationer" className="backlink">← Alla integrationsområden</Link>
 <header className="topbar"><div><span className="eyebrow">HUM LA HUB</span><h1>Fordonskontrollen</h1><p>Synkronisera fordon och fordonsnummer till gemensamma Humla-identiteter.</p></div></header>
 <section className="section"><h2>Identifieringsunderlag</h2><p>Hämta fordon först. Fordonskontrollens externa ID och registreringsnummer behålls som källidentiteter. NEXT-projektnummer kopplas till samma Humla-enhet när kopplingen är verifierad.</p>
 <button disabled={busy} onClick={()=>run("vehicles")}>{busy?"Synkroniserar...":"Hämta fordon från Fordonskontrollen"}</button>
 <p><Link href="/integrationer/fordonskontrollen/reparationskostnader">Granska reparationskostnader från NEXT →</Link></p>
 <button disabled={busy} onClick={()=>run("units")}>Hämta maskiner/enheter</button>
 <h2>Mätarhistorik</h2><p>Hämtar registrerade mätarställningar i kilometer genom befintlig connector. Historiken kan ge körsträcka först när den täcker vald period.</p><button disabled={busy} onClick={()=>run("odometer_readings")}>Hämta mätarhistorik</button><p><Link href="/kpi/korstracka">Körsträcka och kostnad per mil i KPI →</Link></p>{result&&<p role="status">{result}</p>}{details&&<pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{details}</pre>}</section>
 <section className="section"><h2>Systemhälsa för tekniska fordonsuppgifter</h2>
  <p><Link href="/kpi/transportadministration/fordonsunderlag">Fordonsunderlag och manuell synkronisering →</Link></p>
  {technicalError&&<p role="alert">{technicalError}</p>}
  {technical.length>0?<table><thead><tr><th>Tid</th><th>Status</th><th>Resultat</th></tr></thead><tbody>
    {technical.map((run,i)=><tr key={run.started_at+i}><td>{new Date(run.started_at).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm'})}</td>
      <td>{labels[run.state]}{run.summary.manual?' · manuell':''}</td>
      <td>{run.summary.message??(run.summary.received+' / '+run.summary.expected+' matchade fordon, '+run.summary.registry+' med registeruppgifter')}{Boolean(run.summary.unmapped)&&' · '+run.summary.unmapped+' fordon saknar källkoppling'}</td></tr>)}
  </tbody></table>:!technicalError&&<p>Ingen teknisk synkronisering har loggats.</p>}
 </section></>;
}