'use client';
import Link from 'next/link';
import {useState} from 'react';
import {Download,Printer} from 'lucide-react';
import styles from './report.module.css';

type Summary={code:string|null;article:string|null;unit:string|null;quantity:number|null;rows:number;amount:number|null};
type Entry={date:string|null;reference:string|null;title?:string|null;comment?:string|null;machine_match?:string|null;time_code?:string|null;code:string|null;article:string|null;quantity:number|null;unit:string|null;amount:number|null;resource?:string|null;status?:string|null;verified?:boolean;performed?:boolean;invoiced?:boolean};
type Source={count:number;summary:Summary[];rows:Entry[]};
type Snapshot={file_name:string;period_start:string|null;period_end:string|null;completed_at:string};
export type ActivityData={id:string;number:string;name:string;customer:string|null;address:string|null;manager:string|null;center:string|null;workify:Source&{orders:number;performed:number;unverified:number};next:Source&{snapshot:Snapshot|null;excluded_transfers?:number};time?:Source&{snapshot:Snapshot|null;hours:number}};
const fmt=(n:number|null)=>n==null?'—':new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2}).format(n);
const labels:Record<string,string>={invoiced:'Fakturerad',readyforinvoicing:'Klar för fakturering',reported:'Rapporterad',done:'Utförd',assigned:'Tilldelad',confirmed:'Bekräftad',inprogress:'Pågår',unassigned:'Ej tilldelad'};
const matchLabels:Record<string,string>={exact_ao:'Samma person, datum och AO',possible_day:'Möjlig – samma person och datum',multiple_ao:'Flera maskiner på samma AO',multiple_day:'Flera möjliga maskiner samma dag',unmatched:'Maskin ej identifierad'};
const status=(r:Entry)=>r.status?(labels[r.status.toLowerCase()]??r.status):r.invoiced===true?'Fakturerad':r.invoiced===false?'Ej fakturerad':'—';
type SourceName='Workify'|'NeXT'|'NeXT tid';
type BlockKey='time'|'machines'|'transport'|'material'|'waste'|'other';
const blocks:{key:BlockKey;title:string;description:string}[]=[
 {key:'time',title:'Arbetstid',description:'Rapporterade personaltimmar per roll och maskin. Maskinkopplingar på samma arbetsdag utan samma AO är möjliga, inte verifierade.'},
 {key:'machines',title:'Maskiner och utrustning',description:'Maskintid, hyror och redskap.'},
 {key:'transport',title:'Transporter och fordon',description:'Lastbilar, ekipage, maskinflyttar och övriga fordonsresurser.'},
 {key:'material',title:'Material och grusleveranser',description:'Levererat material och förbrukningsmaterial.'},
 {key:'waste',title:'Avfall och mottagning',description:'Tippavgifter, deponi och avfallsbehandling.'},
 {key:'other',title:'Övriga tjänster och artiklar',description:'Övrigt underlag som inte säkert hör till de andra blocken.'},
];
// Presentation-only grouping: never changes ledger classification or underlying rows.
function blockFor(source:SourceName,r:Pick<Summary,'code'|'article'>):BlockKey {
 if(source==='NeXT tid')return 'time';
 const code=(r.code||'').trim().toUpperCase(),name=(r.article||'').toLocaleLowerCase('sv-SE');
 if(/tippavgift|behandlingsavgift|mottagningsavgift|deponi|avfallsmottagning|avfallsbehandling|sorteringsavgift/.test(name))return 'waste';
 if(/^transport\b|^tonkörning|maskinflytt|ekipage|enkelbil|kranbil|lastväxlare|lastbil|följebil|servicebil|personbilsläp|traktor\s*\+|slambåt|slamsug/.test(name)||source==='Workify'&&/^(12|13)-/.test(code)||source==='NeXT'&&/^PB\d/.test(code))return 'transport';
 if(/fraktion |mkm-massor|km-massor|sandlådesand|bergkross|förstärkningslager|slitlager|bärlager|makadam|stenmjöl|matjord|finfyll|grus|krossmaterial|asfaltskross|råberg|ballast|rörisolering|förbrukningsmaterial|inköpt material|stenlim|tigersågsblad|gräsfrö|murblock|rördel|flexböj|markböj|stigarrör|diesel|^salt\b/.test(name)||source==='NeXT'&&/^(VA|LA)\d/.test(code))return 'material';
 if(/maskinhyra|grävmaskin|bandgrävare|hjulgräv|hjullastare|inhyrd maskin|maskin över|maskin under|minigrävare|dumper|trädklipp|padda|rundpadda|rörlaser|tvåfallslaser|enfallslaser|körplåt|skopa|pe-svets|pe-svarv|motorsåg|motorkap|slagborr|\bvibrationsvält\b/.test(name)||source==='NeXT'&&/^(M|PA|RE|IN)\d/.test(code))return 'machines';
 if(/anläggare|anläggningsarbetare|maskinförare|arbetsledare|projektledare|projektering|lärling|stensättare|svetsare|mekaniker|övertid|^personal\b|^al\/pl\/pc|^pl\/al\/pc/.test(name))return 'time';
 return 'other';
}
function sourcesOf(report:ActivityData):{name:SourceName;source:Source}[]{
 return [{name:'Workify',source:report.workify},{name:'NeXT',source:report.next},...(report.time?[{name:'NeXT tid' as const,source:report.time}]:[])];
}
function blockSource(source:Source,name:SourceName,key:BlockKey):Source {
 const summary=source.summary.filter(r=>blockFor(name,r)===key),rows=source.rows.filter(r=>blockFor(name,r)===key);
 return {summary,rows,count:rows.length};
}
function quantities(source:Source){
 const units=new Map<string,number>();
 for(const r of source.summary)if(r.unit&&r.quantity!=null)units.set(r.unit,(units.get(r.unit)??0)+r.quantity);
 return [...units.entries()].map(([u,q])=>fmt(q)+' '+u).join(' · ');
}
function exportCsv(report:ActivityData,from:string,to:string){
 const rows:unknown[][]=[['Projektrapport',report.number,report.name],['Period',from||'Alla datum',to||'Alla datum'],['Källorna kan överlappa; summera inte mellan systemen.'],['Block','Källa','Datum','Order/AO','AO-benämning','Artikelnummer/rollkod','Artikel/roll och maskin','ArtikelKommentar','Mängd','Enhet','Resurs','Maskinkoppling','Tidkod','Status','Belopp i källan','Verifierad Workify-version']];
 for(const {name,source} of sourcesOf(report))for(const r of source.rows)rows.push([blocks.find(b=>b.key===blockFor(name,r))?.title,name,r.date,r.reference,r.title,r.code,r.article,r.comment,r.quantity,r.unit,r.resource,r.machine_match?matchLabels[r.machine_match]:'',r.time_code,status(r),r.amount,r.verified===undefined?'':r.verified?'Ja':'Nej']);
 const cell=(v:unknown)=>{let s=v==null?'':typeof v==='number'?String(v).replace('.',','):String(v);if(typeof v==='string'&&/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
 const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='Projektrapport_'+report.number.replace(/[^A-Za-z0-9_-]/g,'-')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function SummaryTable({source,showAmount=true,time=false}:{source:Source;showAmount?:boolean;time?:boolean}){
 return <div className={styles.scroll}><table className={styles.table}><thead><tr><th>{time?'Roll / maskin':'Artikel'}</th><th>Mängd</th><th>Enhet</th><th>Rader</th>{showAmount&&<th>Källbelopp (kr)</th>}</tr></thead><tbody>
 {source.summary.map((r,i)=><tr key={i}><td><strong>{r.article||'Artikel saknas'}</strong><small>{r.code}</small></td><td>{fmt(r.quantity)}</td><td>{r.unit||'—'}</td><td>{r.rows}</td>{showAmount&&<td>{fmt(r.amount)}</td>}</tr>)}</tbody></table></div>;
}
function Details({source,workify,showAmount=true}:{source:Source;workify:boolean;showAmount?:boolean}){
 const [search,setSearch]=useState(''),[page,setPage]=useState(0),[onlyPerformed,setOnlyPerformed]=useState(false);
 const rows=source.rows.filter(r=>(!onlyPerformed||r.performed)&&[r.date,r.reference,r.title,r.article,r.code,r.comment,r.resource,r.time_code,r.machine_match?matchLabels[r.machine_match]:'',status(r)].join(' ').toLowerCase().includes(search.toLowerCase()));
 const size=50,max=Math.max(0,Math.ceil(rows.length/size)-1),index=Math.min(page,max);
 return <details className={styles.noPrint}><summary>Visa detaljerade rader ({source.count})</summary>
 <div className={styles.filter}><label>Sök i underlag<input value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} placeholder="Order, artikel, datum, fordon"/></label>
 {workify&&<label className={styles.check}><input type="checkbox" checked={onlyPerformed} onChange={e=>{setOnlyPerformed(e.target.checked);setPage(0)}}/>Enbart utfört/rapporterat</label>}</div>
 <div className={styles.scroll}><table className={styles.table}><thead><tr><th>Datum</th><th>Order / AO</th><th>Artikel</th><th>Mängd</th><th>Resurs</th><th>Status</th>{showAmount&&<th>Källbelopp (kr)</th>}</tr></thead><tbody>
 {rows.slice(index*size,(index+1)*size).map((r,i)=><tr key={i}><td>{r.date||'—'}</td><td>{r.reference||'—'}<small>{r.title}</small></td><td>{r.article||'—'}<small>{r.code}</small>{r.comment&&<small>ArtikelKommentar: {r.comment}</small>}</td><td>{fmt(r.quantity)} {r.unit}</td><td>{r.resource||'—'}{r.machine_match&&<small>{matchLabels[r.machine_match]}</small>}</td><td>{status(r)}{r.time_code&&<small>Tidkod: {r.time_code}</small>}{r.verified===false&&<small>Ej verifierad orderversion</small>}</td>{showAmount&&<td>{fmt(r.amount)}</td>}</tr>)}</tbody></table></div>
 {source.count>source.rows.length&&<p>Detaljunderlaget är begränsat till {source.rows.length} rader. Begränsa perioden för fullständigt raduttag.</p>}
 <div className={styles.links}><button className="secondary" disabled={index===0} onClick={()=>setPage(index-1)}>Föregående</button><span>{rows.length} träffar · sida {index+1} av {max+1}</span><button className="secondary" disabled={index===max} onClick={()=>setPage(index+1)}>Nästa</button></div></details>;
}
export function ActivityReport({report,from,to}:{report:ActivityData;from:string;to:string}){
 const w=report.workify,n=report.next,t=report.time;
 return <div className={styles.report}>
 <section className="panel"><div className={styles.header}><div><small>Projektrapport · {from||'Alla datum'} – {to||'senaste underlag'}</small><h2>{report.number} · {report.name}</h2><p>{[report.customer,report.address,report.manager&&'Projektledare: '+report.manager,report.center&&'KST '+report.center].filter(Boolean).join(' · ')}</p></div><div className={`${styles.links} ${styles.noPrint}`}><button className="secondary" onClick={()=>exportCsv(report,from,to)}><Download size={16}/>Exportera CSV</button><button className="primary" onClick={()=>window.print()}><Printer size={16}/>Skriv ut / PDF</button></div></div>
 <div className={styles.metrics}><div><small>Workify · utförda order</small><strong>{w.orders}</strong></div><div><small>Workify · utförda artikelrader</small><strong>{w.performed}</strong></div><div><small>NeXT · resursrader</small><strong>{n.count}</strong></div>{t&&<div><small>NeXT · rapporterade timmar</small><strong>{fmt(t.hours)}</strong></div>}</div>
 <p className={styles.note}>HY1007 Transport/Material från Workify är exkluderad ur NeXT-resurserna. Övriga källor kan fortfarande överlappa, särskilt resursrader och tidrapporter; summera inte mellan systemen. Källbeloppen är inte projektets bokförda intäkt eller resultat.</p></section>
 {blocks.map(block=>{
  const groups=sourcesOf(report).map(({name,source})=>({name,source:blockSource(source,name,block.key)})).filter(({source})=>source.summary.length||source.rows.length);
  if(!groups.length&&block.key!=='material'&&block.key!=='time')return null;
  return <section className={`panel ${styles.activityBlock}`} data-block={block.key} key={block.key}>
   <div className={styles.blockHeader}><div><h2>{block.title}</h2><p>{block.description}</p></div>
    {block.key==='time'&&t&&<strong className={styles.blockMetric}>{fmt(t.hours)} tim <small>rapporterad personaltid</small></strong>}
    {block.key==='material'&&<Link className="secondary" prefetch={false} href={`/kpi/transportadministration/grusrapport?projekt=${encodeURIComponent(report.number)}&fran=${encodeURIComponent(from)}&till=${encodeURIComponent(to)}`}>Grusleveranser / vågkvitton</Link>}
   </div>
   {groups.map(({name,source})=><div className={styles.sourceGroup} key={name}>
    <div className={styles.header}><h3>{name==='NeXT tid'?'NeXT · tidrapporter':name==='NeXT'?'NeXT · resursuppföljning':'Workify'}</h3><span className={styles.groupQuantity}>{quantities(source)}</span></div>
    {name==='NeXT tid'&&<p className={styles.note}>Tidkoder som flex, OB och övertid visas separat. Personaltimmar är inte samma sak som maskintimmar.</p>}
    {name==='Workify'&&source.summary.length===0?<p>Inga utförda eller rapporterade rader i detta block.</p>:source.summary.length>0&&<SummaryTable source={source} showAmount={name!=='NeXT tid'} time={name==='NeXT tid'}/>}
    {!!source.rows.length&&<Details source={source} workify={name==='Workify'} showAmount={name!=='NeXT tid'}/>}
   </div>)}
   {!groups.length&&<p>Inget registrerat underlag i urvalet.</p>}
  </section>;
 })}
 <section className="panel"><h2>Underlag och avgränsningar</h2>
  <p className={styles.note}>Workify: {w.count} rader, {w.performed} utförda/rapporterade. {w.unverified} rader från äldre eller ännu ej verifierade importversioner. Övriga statusar visas i detaljunderlaget.</p>
  <p className={styles.note}>NeXT resurser: {n.snapshot?`${n.snapshot.file_name} (${n.snapshot.period_start||'—'} – ${n.snapshot.period_end||'—'})`:'Inget komplett sparat resursuttag hittades'}. {n.excluded_transfers||0} HY1007-rader undantagna.</p>
  <p className={styles.note}>NeXT tid: {t?.snapshot?`${t.snapshot.file_name} (${t.snapshot.period_start||'—'} – ${t.snapshot.period_end||'—'})`:'Ingen sparad tidrapport hittades'}. Källor visas separat för att undvika dubbelräkning. Filernas omfattning kan vara kortare än projektets livstid.</p>
  {sourcesOf(report).some(({source})=>source.count>source.rows.length)&&<p role="status">Detaljunderlaget och CSV är begränsade till maximalt 5 000 rader per källa. Begränsa perioden för fullständigt raduttag.</p>}
 </section>
 </div>;
}
