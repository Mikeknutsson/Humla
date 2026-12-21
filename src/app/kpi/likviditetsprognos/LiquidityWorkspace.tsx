'use client';
import {useMemo,useState} from 'react';
import {createClient} from '@/lib/supabase/client';
import Link from 'next/link';
const labels={
 customer_construction:'Kundinbetalningar – Entreprenad, Maskin, Skåne',customer_transport:'Kundinbetalningar – Transport, Sortergården',customer_other:'Kundinbetalningar – Övrigt',overdue:'Kundfordringar över en månad',other_in:'Övriga inbetalningar / ej uppdelade',
 supplier_construction:'Leverantörer – Entreprenad, Maskin, Skåne',supplier_transport:'Leverantörer – Transport, Sortergården, Verkstad, Fastighet',supplier_other:'Leverantörer – Övrigt / ej uppdelat',wages:'Löner',payroll_tax:'Arbetsgivaravgifter och skatt',vat:'Moms',pending:'Under betalning',investment:'Kontantinsatser',loans:'Autogiro / lån',other_cost:'Övriga kostnader'
} as const;
type Key=keyof typeof labels;
type Version={id:string;week_start:string;kind:'forecast'|'confirmed'|'outcome';amounts:Partial<Record<Key,number>>;opening_balance:number|null;credit_limit:number|null;source:string;created_at:string};
const keys=Object.keys(labels) as Key[],income=keys.slice(0,5),costs=keys.slice(5);
const sum=(values:Version['amounts'],ks:Key[])=>ks.reduce((n,k)=>n+(values[k]??0),0);
const format=(v:number|null|undefined)=>v==null?'—':new Intl.NumberFormat('sv-SE',{maximumFractionDigits:0}).format(v);
const shift=(day:string,n:number)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const monday=(day:string)=>shift(day,-((new Date(day+'T00:00:00Z').getUTCDay()+6)%7));
const weekNumber=(day:string)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+3);const year=d.getUTCFullYear();const jan=new Date(Date.UTC(year,0,4));const first=monday(jan.toISOString().slice(0,10));return Math.floor((Date.parse(day)-Date.parse(first))/604800000)+1};
export default function LiquidityWorkspace({tenant,today,initial}:{tenant:string;today:string;initial:Version[]}){
 const [versions,setVersions]=useState(initial),[offset,setOffset]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const start=shift(monday(today),offset*7);
 const [selected,setSelected]=useState<string|null>(null),[kind,setKind]=useState<Version['kind']>('forecast'),[amounts,setAmounts]=useState<Version['amounts']>({}),[opening,setOpening]=useState(''),[credit,setCredit]=useState(''),[source,setSource]=useState('');
 const latest=(date:string,k:Version['kind'])=>versions.filter(v=>v.week_start===date&&v.kind===k).sort((a,b)=>b.created_at.localeCompare(a.created_at))[0];
 const weeks=Array.from({length:13},(_,i)=>{const date=shift(start,i*7),forecast=latest(date,'forecast'),confirmed=latest(date,'confirmed'),outcome=latest(date,'outcome');return {date,i,forecast,confirmed,outcome,v:outcome??confirmed??forecast};});
 let running:number|null=null,activeCredit:number|null=null;
 const priorDates=Array.from(new Set(versions.map(v=>v.week_start))).filter(d=>d<start).sort();
 let lastDate:string|null=null;
 for(const d of priorDates){const v=latest(d,'outcome')??latest(d,'confirmed')??latest(d,'forecast');if(!v)continue;
  if(lastDate&&shift(lastDate,7)!==d)running=null;
  const balance:number|null=v.opening_balance??running;running=balance===null?null:balance+sum(v.amounts,income)+sum(v.amounts,costs);activeCredit=v.credit_limit??activeCredit;lastDate=d;
 }
 if(lastDate&&shift(lastDate,7)!==start)running=null;
 const columns=weeks.map(w=>{const v=w.v;const openingBalance:number|null=v?.opening_balance??running;const a=v?.amounts;const totalIn=a?sum(a,income):null,totalOut=a?sum(a,costs):null;const closing:number|null=openingBalance!==null&&totalIn!==null&&totalOut!==null?openingBalance+totalIn+totalOut:null;running=closing;activeCredit=v?.credit_limit??activeCredit;return {...w,openingBalance,totalIn,totalOut,closing,limit:activeCredit,headroom:closing!==null&&activeCredit!==null?closing+activeCredit:null};});
 const ratings=useMemo(()=>Array.from(new Set(versions.filter(v=>v.kind==='outcome').map(v=>v.week_start))).sort().reverse().flatMap(date=>{
  const actual=latest(date,'outcome');const candidates=versions.filter(v=>v.week_start===date&&v.kind==='forecast'&&v.created_at.slice(0,10)<date).sort((a,b)=>a.created_at.localeCompare(b.created_at));const forecast=candidates.filter(v=>v.created_at.slice(0,10)<=shift(date,-28)).at(-1)??candidates[0];if(!actual||!forecast)return [];
  const actualIn=sum(actual.amounts,income),actualOut=sum(actual.amounts,costs),predIn=sum(forecast.amounts,income),predOut=sum(forecast.amounts,costs);
  const gross=Math.abs(actualIn)+Math.abs(actualOut),deviation=Math.abs(actualIn-predIn)+Math.abs(actualOut-predOut);
  return [{date,forecast,actual,score:gross?Math.max(0,100*(1-deviation/gross)):null,deviation,net:actualIn+actualOut-predIn-predOut}];
 }),[versions]);
 const mean=ratings.filter(r=>r.score!==null);const rating=mean.length?mean.reduce((n,r)=>n+(r.score??0),0)/mean.length:null;
 function edit(date:string,k:Version['kind']){const v=latest(date,k);setSelected(date);setKind(k);setAmounts(v?.amounts??{});setOpening(v?.opening_balance==null?'':String(v.opening_balance));setCredit(v?.credit_limit==null?'':String(v.credit_limit));setSource(k==='confirmed'?'Fakturerat underlag – manuellt bekräftat':k==='outcome'?'Verifierat veckoutfall':'Manuell prognos');setError('');setNotice('');}
 async function save(){if(!selected)return;if(kind!=='forecast'&&keys.some(k=>amounts[k]===undefined)){setError('Ange varje kontrollerad post, även noll, innan underlaget markeras som fakturerat eller utfall.');return;}setBusy(true);setError('');try{
  const {error}=await createClient().rpc('hub_liquidity_save_week',{p_tenant:tenant,p_week:selected,p_kind:kind,p_amounts:amounts,p_opening:opening===''?null:Number(opening),p_credit:credit===''?null:Number(credit),p_source:source.trim()});if(error)throw Error(error.message);
  const result=await createClient().rpc('hub_liquidity_weeks',{p_tenant:tenant});if(result.error)throw Error('Sparat, men kunde inte uppdatera vyn.');setVersions(result.data??[]);setNotice('Veckan sparades. Tidigare prognoser finns kvar.');setSelected(null);
 }catch(e){setError(e instanceof Error?e.message:'Kunde inte spara');}finally{setBusy(false);}}
 return <div className="content" style={{maxWidth:1800,margin:'auto'}}>
 <section className="overview-hero"><div><h2>Rullande likviditet</h2><p>Vecka 1–4: fakturerat underlag. Vecka 5–13: prognos. Faktiskt utfall registreras separat för träffsäkerhet.</p></div><Link className="secondary" href="/kpi/betalningsprognos">Betalningsprognos</Link></section>
 <div className="metrics-grid"><article className="metric-card"><span>Veckor med bekräftat fakturaunderlag</span><strong>{columns.slice(0,4).filter(w=>w.confirmed||w.outcome).length} / 4</strong></article><article className="metric-card"><span>Lägsta beräknade kreditutrymme</span><strong>{format(columns.every(w=>w.headroom!==null)?Math.min(...columns.map(w=>w.headroom!)):null)} kr</strong></article><article className="metric-card"><span>Träffsäkerhet</span><strong>{rating===null?'Ej mätbar':Math.round(rating)+' %'}</strong><small>{mean.length} jämförda veckor</small></article></div>
 <p>Fortnox-reskontra är ännu inte verifierat synkad. Importerade prognosvärden är inte faktiska betalningar; bekräfta de första fyra veckornas fakturaunderlag när det finns.</p>
 <section className="panel"><div style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap'}}><button className="secondary" onClick={()=>setOffset(o=>o-1)}>← Föregående</button><button className="secondary" onClick={()=>setOffset(0)}>Aktuell period</button><button className="secondary" onClick={()=>setOffset(o=>o+1)}>Nästa →</button><strong>{start} – {shift(start,90)}</strong></div>
 <div style={{overflowX:'auto',marginTop:16}}><table className="data-table" style={{minWidth:1700}}><thead><tr><th>Rad / vecka</th>{columns.map(w=><th key={w.date} style={{background:w.i<4?'#dbeafe':'#fef3c7',color:'#172554'}}>V{weekNumber(w.date)}<br/><small>{w.date.slice(5)}</small><br/><small title={w.v?.source}>{w.outcome?'Utfall':w.confirmed?'Fakturerat':w.i<4?'Obekräftat':'Prognos'}</small></th>)}</tr></thead><tbody>
 <tr><th>Ingående saldo</th>{columns.map(w=><td key={w.date}>{format(w.openingBalance)}</td>)}</tr>
 {income.map(k=><tr key={k}><th>{labels[k]}</th>{columns.map(w=><td key={w.date}>{format(w.v?.amounts[k])}</td>)}</tr>)}
 <tr><th>Summa inbetalningar</th>{columns.map(w=><td key={w.date}><strong>{format(w.totalIn)}</strong></td>)}</tr>
 {costs.map(k=><tr key={k}><th>{labels[k]}</th>{columns.map(w=><td key={w.date}>{format(w.v?.amounts[k])}</td>)}</tr>)}
 <tr><th>Summa utbetalningar</th>{columns.map(w=><td key={w.date}><strong>{format(w.totalOut)}</strong></td>)}</tr>
 <tr><th>Saldo vid veckans slut</th>{columns.map(w=><td key={w.date}><strong>{format(w.closing)}</strong></td>)}</tr><tr><th>Kreditutrymme</th>{columns.map(w=><td key={w.date} style={{color:w.headroom!==null&&w.headroom<0?'#b91c1c':undefined}}><strong>{format(w.headroom)}</strong></td>)}</tr>
 <tr><th>Redigera underlag</th>{columns.map(w=><td key={w.date}><button className="secondary" onClick={()=>edit(w.date,'forecast')}>Prognos</button>{w.i<4&&<button className="secondary" onClick={()=>edit(w.date,'confirmed')}>Fakturerat</button>}{shift(w.date,7)<=today&&<button className="secondary" onClick={()=>edit(w.date,'outcome')}>Utfall</button>}</td>)}</tr>
 </tbody></table></div></section>
 {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 {selected&&<section className="panel"><h2>{selected} · {kind==='forecast'?'Prognos':kind==='confirmed'?'Fakturerat underlag':'Veckoutfall'}</h2><p>Belopp i kr, utbetalningar anges med minustecken. Spara noll om posten är kontrollerad och saknas.</p><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))',gap:12}}><label>Ingående saldo<input type="number" value={opening} onChange={e=>setOpening(e.target.value)}/></label><label>Checkkredit (positivt belopp)<input type="number" min={0} value={credit} onChange={e=>setCredit(e.target.value)}/></label>{keys.map(k=><label key={k}>{labels[k]}<input type="number" value={amounts[k]??''} onChange={e=>setAmounts(a=>{const b={...a};if(e.target.value==='')delete b[k];else b[k]=Number(e.target.value);return b})}/></label>)}<label>Källa / referens<input value={source} onChange={e=>setSource(e.target.value)}/></label></div><button className="primary" disabled={busy||!source.trim()} onClick={()=>void save()}>Spara version</button> <button className="secondary" onClick={()=>setSelected(null)}>Avbryt</button></section>}
 <section className="panel"><h2>Träffsäkerhet · prognos mot verkligt utfall</h2><p>Jämför den sparade prognosen minst fyra veckor före veckan om en sådan finns, annars första tidigare prognos. Rating = 100 % minus avvikelsen i in- och utbetalningar i förhållande till faktiskt bruttoflöde, lägst 0 %. Prognoser och utfall versioneras.</p><table className="data-table"><thead><tr><th>Vecka</th><th>Prognos sparad</th><th>Rating</th><th>Absolut avvikelse</th><th>Nettoavvikelse</th></tr></thead><tbody>{ratings.map(r=><tr key={r.date}><td>{r.date}</td><td>{r.forecast.created_at.slice(0,10)}</td><td>{r.score===null?'Ej mätbar':Math.round(r.score)+' %'}</td><td>{format(r.deviation)}</td><td>{format(r.net)}</td></tr>)}</tbody></table>{!ratings.length&&<p>Ingen rating ännu. Registrera utfall för en avslutad vecka med tidigare sparad prognos.</p>}</section></div>;
}