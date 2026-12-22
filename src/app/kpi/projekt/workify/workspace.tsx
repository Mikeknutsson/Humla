'use client';
import {useEffect,useMemo,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import Link from 'next/link';
import {groupingLabels,groupWorkifyRows,workifyCategories,workifyTotals,type WorkifyCategory,type WorkifyGrouping,type WorkifyReport} from '@/lib/hub/project-workify-report';
import styles from './workify-print.module.css';
const money=(value:number)=>value.toLocaleString('sv-SE',{minimumFractionDigits:2,maximumFractionDigits:2});
const quantity=(value:number|null)=>value===null?'–':value.toLocaleString('sv-SE',{maximumFractionDigits:3});
const statusLabels:Record<string,string>={new:'I projektutfall',review:'Granska',changed:'Ändrad – kontrollera export',exported:'Exporterad',posted:'Bokförd'};
const cats=Object.keys(workifyCategories) as WorkifyCategory[];
export function ProjectWorkifyPrint(){
 const params=useSearchParams();
 const from=params.get('from')??'',to=params.get('to')??'',project=params.get('project')??'',months=params.get('months');
 const initial=params.get('grouping')??'all';
 const [grouping,setGrouping]=useState<WorkifyGrouping>(Object.hasOwn(groupingLabels,initial)?initial as WorkifyGrouping:'all');
 const [categories,setCategories]=useState<WorkifyCategory[]>(cats);
 const [detail,setDetail]=useState(true);
 const [transferredOnly,setTransferredOnly]=useState(false);
 const [report,setReport]=useState<WorkifyReport|null>(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  const q=new URLSearchParams({project,from,to});if(months)q.set('months',months);
  fetch('/api/kpi/project-workify-report?'+q,{signal:controller.signal,cache:'no-store'}).then(async response=>{
   const result=await response.json();if(!response.ok)throw Error(result.error??'Underlaget kunde inte läsas.');
   if(!controller.signal.aborted)setReport(result);
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
  return ()=>controller.abort();
 },[project,from,to,months,attempt]);
 const filtered=useMemo(()=>(report?.rows??[]).filter(r=>categories.includes(r.category)&&(!transferredOnly||r.status==='exported'||r.status==='posted')),[report,categories,transferredOnly]);
 const groups=useMemo(()=>groupWorkifyRows(filtered,grouping),[filtered,grouping]);
 const totals=workifyTotals(filtered);
 const back=new URLSearchParams({project,from,to});
 // Preserve the original report link, including a non-consecutive month selection.
 const backQuery=params.get('back');
 const backHref='/kpi/projekt?'+(backQuery?new URLSearchParams(backQuery).toString():back.toString());
 return <main className={styles.page}>
  <div className={styles.controls}>
   <Link href={backHref} prefetch={false}>← Tillbaka till projektrapporten</Link>
   <div className={styles.toolbar}>
    <label>Uppställning<select value={grouping} onChange={e=>setGrouping(e.target.value as WorkifyGrouping)}>{Object.entries(groupingLabels).map(([v,label])=><option value={v} key={v}>{label}</option>)}</select></label>
    <label>Detaljnivå<select value={detail?'rows':'summary'} onChange={e=>setDetail(e.target.value==='rows')}><option value="rows">Sammanställning och orderrader</option><option value="summary">Endast sammanställning</option></select></label>
    <label>Status<select value={transferredOnly?'exported':'all'} onChange={e=>setTransferredOnly(e.target.value==='exported')}><option value="all">Alla inräknade i projektet</option><option value="exported">Endast exporterade / bokförda</option></select></label>
    <button className="primary" type="button" disabled={!report||!!error||!categories.length} onClick={()=>window.print()}>Skriv ut / Spara PDF</button>
   </div>
   <fieldset className={styles.categoryControls}><legend>Inkludera</legend>{cats.map(c=><label key={c}><input type="checkbox" checked={categories.includes(c)} onChange={e=>setCategories(old=>e.target.checked?[...old,c]:old.filter(k=>k!==c))}/>{workifyCategories[c]}</label>)}</fieldset>
  </div>
  {error?<div className={styles.controls} role="alert"><p>{error}</p><button className="secondary" onClick={()=>{setReport(null);setError('');setAttempt(x=>x+1);}}>Försök igen</button></div>:!report?<p role="status">Hämtar samtliga Workify-orderrader för projektet…</p>:
  <article className={styles.document}>
   <header className={styles.header}><div><p className={styles.eyebrow}>ELLEHOLMS MASKIN AB</p><h1>Workify – Projektunderlag</h1><h2>{report.projectNumber} · {report.projectName}</h2></div><div className={styles.meta}><strong>{report.from} – {report.to}</strong><span>{groupingLabels[grouping]}</span><span>{transferredOnly?'Exporterade / bokförda':'Inräknade i projektutfallet'}</span>{report.months&&report.months.length<12&&<span>Valda månader: {report.months.join(', ')}</span>}</div></header>
   <div className={styles.totals}>{cats.filter(c=>categories.includes(c)).map(c=><div key={c}><span>{workifyCategories[c]}</span><strong>{money(totals[c])} kr</strong></div>)}<div className={styles.total}><span>Totalt exkl. moms</span><strong>{money(totals.total)} kr</strong></div></div>
   <p className={styles.note}>{totals.rows} orderrader · Summa ursprungliga Workify-belopp, före avräkning mot konto 4600. Kostnadstillägg som ingår i projektrapporten efter avräkning: {money(totals.charged)} kr. Ingen ny överföring eller bokföring skapas.</p>
   {report.otherRows>0&&<p className={styles.note}>{report.otherRows} övriga, ej kategoriserade Workify-rader i projektutfallet ingår inte i dessa tre kategorier.</p>}
   {grouping==='ao'&&<p className={styles.note}>Arbetsorder / objekt från Workifys objektnummer. Rader utan referens samlas separat; referenserna är inte en oberoende kontroll mot NeXT:s arbetsorderregister.</p>}
   {groups.length===0?<p>Inga orderrader i urvalet.</p>:<>
    <h3>Sammanställning</h3>
    <table className={styles.table}><thead><tr><th>Grupp</th>{cats.filter(c=>categories.includes(c)).map(c=><th className={styles.num} key={c}>{workifyCategories[c]}</th>)}<th className={styles.num}>Totalt (kr)</th><th className={styles.num}>Rader</th></tr></thead><tbody>
     {groups.map(g=><tr key={g.label}><th>{g.label}</th>{cats.filter(c=>categories.includes(c)).map(c=><td className={styles.num} key={c}>{money(g.totals[c])}</td>)}<td className={styles.num}>{money(g.totals.total)}</td><td className={styles.num}>{g.totals.rows}</td></tr>)}
    </tbody><tfoot><tr><th>SUMMA</th>{cats.filter(c=>categories.includes(c)).map(c=><th className={styles.num} key={c}>{money(totals[c])}</th>)}<th className={styles.num}>{money(totals.total)}</th><th className={styles.num}>{totals.rows}</th></tr></tfoot></table>
    {detail&&groups.map(g=><section className={styles.group} key={g.label}><h3>{g.label} · {money(g.totals.total)} kr</h3>
     <table className={styles.table}><thead><tr><th>Datum</th><th>Workify-order</th><th>AO / objekt</th><th>Artikel och beskrivning</th><th>Kategori</th><th className={styles.num}>Mängd</th><th>Enhet</th><th className={styles.num}>Belopp (kr)</th></tr></thead><tbody>
     {g.rows.map(r=><tr key={r.id}><td className={styles.nowrap}>{r.date}</td><td>{r.order}</td><td>{r.reference||'–'}</td><td>{r.article} · {r.description}{r.comment&&<small className={styles.comment}>{r.comment}</small>}{['changed','review'].includes(r.status)&&<small className={styles.comment}>{statusLabels[r.status]}</small>}</td><td>{workifyCategories[r.category]}</td><td className={styles.num}>{quantity(r.quantity)}</td><td>{r.unit}</td><td className={styles.num}>{money(r.amount)}</td></tr>)}
     </tbody><tfoot><tr><th colSpan={7}>Delsumma · {g.rows.length} rader</th><th className={styles.num}>{money(g.totals.total)}</th></tr></tfoot></table>
    </section>)}
   </>}
  </article>}
 </main>;
}
