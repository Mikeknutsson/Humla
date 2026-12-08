'use client';
import {useState} from 'react';

type Unit={id:string;name:string;registrations:string[];projects:string[];enabled:boolean;unit_type?:string};
export function TrailerTransfer({units,onSaved}:{units:Unit[];onSaved:()=>void}) {
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [source,setSource]=useState('');
  const singles=units.filter(u=>u.enabled&&u.unit_type==='vehicle'&&u.registrations.length===1);
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm'}).format(new Date());
  const selected=singles.find(u=>u.id===source);
  async function save(form:FormData){
    setBusy(true);setMessage('');
    try {
      const response=await fetch('/api/kpi/units/trailer-transfer',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({source,target:form.get('target'),day:form.get('day')})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error);
      setMessage('Släpet och dess projekt har flyttats från '+form.get('day')+'. Historiken finns kvar.');
      setSource('');onSaved();
    }catch(error){setMessage(error instanceof Error?error.message:'Flytten kunde inte sparas.');}
    finally{setBusy(false);}
  }
  return <details className="panel"><summary>Flytta släp från separat enhet</summary>
    <p>Från ändringsdatumet följer släpets projekt med till lastbilen. Den separata enheten avslutas och tidigare perioder bevaras.</p>
    <form action={save}>
      <label>Separat släpenhet<select required value={source} onChange={e=>setSource(e.target.value)}><option value="">Välj enhet</option>
        {singles.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
      {selected&&<p>Projekt som flyttas · {selected.projects.join(', ')||'inga projekt'}</p>}
      <label>Mottagande bilenhet<select required name="target" defaultValue=""><option value="">Välj enhet</option>
        {singles.filter(u=>u.id!==source).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
      <label>Ändringen gäller från<input type="date" name="day" required min={today} defaultValue={today}/></label>
      <button className="primary" disabled={busy||!source}>{busy?'Flyttar…':'Flytta släp och projekt'}</button>
    </form>
    {message&&<p role="status">{message}</p>}
  </details>;
}
