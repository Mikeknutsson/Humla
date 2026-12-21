'use client';
import {useState} from 'react';
import {Download,Printer} from 'lucide-react';
import styles from './report.module.css';

type Summary={code:string|null;article:string|null;unit:string|null;quantity:number|null;rows:number;amount:number|null};
type Entry={date:string|null;reference:string|null;title?:string|null;code:string|null;article:string|null;quantity:number|null;unit:string|null;amount:number|null;resource?:string|null;status?:string|null;verified?:boolean;performed?:boolean;invoiced?:boolean};
type Source={count:number;summary:Summary[];rows:Entry[]};
type Snapshot={file_name:string;period_start:string|null;period_end:string|null;completed_at:string};
export type ActivityData={id:string;number:string;name:string;customer:string|null;address:string|null;manager:string|null;center:string|null;workify:Source&{orders:number;performed:number;unverified:number};next:Source&{snapshot:Snapshot|null;excluded_transfers?:number};time?:Source&{snapshot:Snapshot|null;hours:number}};
const fmt=(n:number|null)=>n==null?'—':new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2}).format(n);
const labels:Record<string,string>={invoiced:'Fakturerad',readyforinvoicing:'Klar för fakturering',reported:'Rapporterad',done:'Utförd',assigned:'Tilldelad',confirmed:'Bekräftad',inprogress:'Pågår',unassigned:'Ej tilldelad'};
const status=(r:Entry)=>r.status?(labels[r.status.toLowerCase()]??r.status):r.invoiced===true?'Fakturerad':r.invoiced===false?'Ej fakturerad':'—';
function exportCsv(report:ActivityData,from:string,to:string){
 const rows:unknown[][]=[['Projektrapport',report.number,report.name],['Period',from||'Alla datum',to||'Alla datum'],['Källorna kan överlappa; summera inte mellan systemen.'],['Källa','Datum','Order/AO','Artikelnummer','Artikel','Mängd','Enhet','Fordon','Status','Belopp i källan','Verifierad Workify-version']];
 for(const [name,source] of [['Workify',report.workify],['NeXT',report.next],['NeXT tid',report.time]] as const)if(source)for(const r of source.rows)rows.push([name,r.date,r.reference,r.code,r.article,r.quantity,r.unit,r.resource,status(r),r.amount,r.verified===undefined?'':r.verified?'Ja':'Nej']);
 const cell=(v:unknown)=>{let s=v==null?'':typeof v==='number'?String(v).replace('.',','):String(v);if(typeof v==='string'&&/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
 const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='Projektrapport_'+report.number.replace(/[^A-Za-z0-9_-]/g,'-')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function SummaryTable({source,showAmount=true}:{source:Source;showAmount?:boolean}){
 return <div className={styles.scroll}><table className={styles.table}><thead><tr><th>Artikel</th><th>Mängd</th><th>Enhet</th><th>Rader</th>{showAmount&&<th>Källbelopp (kr)</th>}</tr></thead><tbody>
 {source.summary.map((r,i)=><tr key={i}><td><strong>{r.article||'Artikel saknas'}</strong><small>{r.code}</small></td><td>{fmt(r.quantity)}</td><td>{r.unit||'—'}</td><td>{r.rows}</td>{showAmount&&<td>{fmt(r.amount)}</td>}</tr>)}</tbody></table></div>;
}
function Details({source,workify}:{source:Source;workify:boolean}){
 const [search,setSearch]=useState(''),[page,setPage]=useState(0),[onlyPerformed,setOnlyPerformed]=useState(false);
 const rows=source.rows.filter(r=>(!onlyPerformed||r.performed)&&[r.date,r.reference,r.title,r.article,r.code,r.resource,status(r)].join(' ').toLowerCase().includes(search.toLowerCase()));
 const size=50,max=Math.max(0,Math.ceil(rows.length/size)-1),index=Math.min(page,max);
 return <details className={styles.noPrint}><summary>Visa detaljerade rader ({source.count})</summary>
 <div className={styles.filter}><label>Sök i underlag<input value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} placeholder="Order, artikel, datum, fordon"/></label>
 {workify&&<label className={styles.check}><input type="checkbox" checked={onlyPerformed} onChange={e=>{setOnlyPerformed(e.target.checked);setPage(0)}}/>Enbart utfört/rapporterat</label>}</div>
 <div className={styles.scroll}><table className={styles.table}><thead><tr><th>Datum</th><th>Order / AO</th><th>Artikel</th><th>Mängd</th><th>Resurs</th><th>Status</th><th>Källbelopp (kr)</th></tr></thead><tbody>
 {rows.slice(index*size,(index+1)*size).map((r,i)=><tr key={i}><td>{r.date||'—'}</td><td>{r.reference||'—'}<small>{r.title}</small></td><td>{r.article||'—'}<small>{r.code}</small></td><td>{fmt(r.quantity)} {r.unit}</td><td>{r.resource||'—'}</td><td>{status(r)}{r.verified===false&&<small>Ej verifierad orderversion</small>}</td><td>{fmt(r.amount)}</td></tr>)}</tbody></table></div>
 {source.count>source.rows.length&&<p>Detaljunderlaget är begränsat till {source.rows.length} rader. Begränsa perioden för fullständigt raduttag.</p>}
 <div className={styles.links}><button className="secondary" disabled={index===0} onClick={()=>setPage(index-1)}>Föregående</button><span>{rows.length} träffar · sida {index+1} av {max+1}</span><button className="secondary" disabled={index===max} onClick={()=>setPage(index+1)}>Nästa</button></div></details>;
}
export function ActivityReport({report,from,to}:{report:ActivityData;from:string;to:string}){
 const w=report.workify,n=report.next,t=report.time;
 return <div className={styles.report}>
 <section className="panel"><div className={styles.header}><div><small>Projektrapport · {from||'Alla datum'} – {to||'senaste underlag'}</small><h2>{report.number} · {report.name}</h2><p>{[report.customer,report.address,report.manager&&'Projektledare: '+report.manager,report.center&&'KST '+report.center].filter(Boolean).join(' · ')}</p></div><div className={`${styles.links} ${styles.noPrint}`}><button className="secondary" onClick={()=>exportCsv(report,from,to)}><Download size={16}/>Exportera CSV</button><button className="primary" onClick={()=>window.print()}><Printer size={16}/>Skriv ut / PDF</button></div></div>
 <div className={styles.metrics}><div><small>Workify · utförda order</small><strong>{w.orders}</strong></div><div><small>Workify · utförda artikelrader</small><strong>{w.performed}</strong></div><div><small>NeXT · resursrader</small><strong>{n.count}</strong></div>{t&&<div><small>NeXT · rapporterade timmar</small><strong>{fmt(t.hours)}</strong></div>}</div>
 <p className={styles.note}>HY1007 Transport/Material från Workify är exkluderad ur NeXT-resurserna. Övriga källor kan fortfarande överlappa, särskilt resursrader och tidrapporter; summera inte mellan systemen. Källbeloppen är inte projektets bokförda intäkt eller resultat.</p></section>
 <section className="panel"><div className={styles.header}><h2>Workify · transporter, material och tjänster</h2><span className={styles.source}>{w.count} rader</span></div>
 <p className={styles.note}>Summering av utförda, rapporterade, fakturaklara och fakturerade orderrader. Övriga statusar visas endast i detaljunderlaget. {w.unverified>0?`Varav ${w.unverified} rader från äldre eller ännu ej verifierade importversioner i detaljunderlaget.`:''}</p>
 {w.summary.length?<SummaryTable source={w}/>:<p>Inga utförda Workify-rader i urvalet.</p>}
 {!!w.count&&<Details source={w} workify/>}</section>
 <section className="panel"><div className={styles.header}><h2>NeXT · resursuppföljning</h2><span className={styles.source}>{n.count} rader</span></div>
 {n.snapshot?<p className={styles.note}>Senaste komplett sparade resursfil som innehåller projektet: {n.snapshot.file_name} ({n.snapshot.period_start||'—'} – {n.snapshot.period_end||'—'}). Avser filens omfattning, inte nödvändigtvis hela projektets livstid.</p>:<p>Inget komplett sparat resursuttag hittades för projektet.</p>}
 {!!n.excluded_transfers&&<p className={styles.note}>{n.excluded_transfers} överförda HY1007-rader undantagna för att undvika dubbelräkning.</p>}
 {n.summary.length?<SummaryTable source={n}/>:<p>Inga NeXT-resursrader i urvalet.</p>}
 {!!n.count&&<Details source={n} workify={false}/>}</section>
 {t&&<section className="panel"><div className={styles.header}><h2>NeXT · rapporterad arbetstid per AO/ÄTA</h2><span className={styles.source}>{t.count} rader · {fmt(t.hours)} tim</span></div>
 {t.snapshot?<p className={styles.note}>Senaste sparade tidrapport som innehåller projektet: {t.snapshot.file_name} ({t.snapshot.period_start||'—'} – {t.snapshot.period_end||'—'}). Kan överlappa med resursuppföljningen; visas separat.</p>:<p>Ingen sparad tidrapport hittades för projektet.</p>}
 {t.summary.length?<SummaryTable source={t} showAmount={false}/>:<p>Inga tidrader i urvalet.</p>}{!!t.count&&<Details source={t} workify={false}/>}</section>}
 </div>;
}
