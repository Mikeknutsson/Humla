'use client';
import Link from 'next/link';
import {Suspense,useState} from 'react';
import {Download,Printer} from 'lucide-react';
import styles from './report.module.css';
import {ProjectEconomy,type ProjectEconomyData,type ProjectScope} from './project-economy';
import {ActivityTrend,type ActivityTrendSeries} from './activity-trend';

const activityScopes={contract:'Grundåtagande',variation:'ÄTA',unknown:'Saknar AO-/ÄTA-koppling'} as const;
type ActivityScope=Exclude<ProjectScope,'all'>;
type Summary={code:string|null;article:string|null;unit:string|null;quantity:number|null;rows:number;amount:number|null};
type Entry={task_scope?:ActivityScope;date:string|null;reference:string|null;title?:string|null;comment?:string|null;machine_match?:string|null;time_code?:string|null;code:string|null;article:string|null;quantity:number|null;unit:string|null;amount:number|null;resource?:string|null;status?:string|null;verified?:boolean;performed?:boolean;invoiced?:boolean};
type Source={count:number;summary:Summary[];rows:Entry[];scope_counts?:Partial<Record<ActivityScope,number>>;scoped_summary?:(Summary&{task_scope:ActivityScope})[]};
type Snapshot={file_name:string;period_start:string|null;period_end:string|null;completed_at:string};
type LaborCost=Partial<Record<'operator'|'groundworker',{rate:number;cost:number}>>;
type WeeklyActivity=Pick<Summary,'code'|'article'|'unit'>&{
 source:'workify'|'next'|'time';task_scope:ActivityScope;week:string;quantity:number;
};
export type ActivityData={weekly_activity?:WeeklyActivity[];labor_standard_cost?:Partial<Record<ActivityScope|'all',LaborCost>>;id:string;number:string;name:string;customer:string|null;address:string|null;manager:string|null;center:string|null;workify:Source&{orders:number;performed:number;unverified:number};next:Source&{snapshot:Snapshot|null;excluded_transfers?:number};time?:Source&{snapshot:Snapshot|null;hours:number}};
const fmt=(n:number|null)=>n==null?'—':new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2}).format(n);
const labels:Record<string,string>={invoiced:'Fakturerad',readyforinvoicing:'Klar för fakturering',reported:'Rapporterad',done:'Utförd',assigned:'Tilldelad',confirmed:'Bekräftad',inprogress:'Pågår',unassigned:'Ej tilldelad'};
const matchLabels:Record<string,string>={exact_ao:'Samma person, datum och AO',possible_day:'Möjlig – samma person och datum',multiple_ao:'Flera maskiner på samma AO',multiple_day:'Flera möjliga maskiner samma dag',unmatched:'Maskin ej identifierad'};
const status=(r:Entry)=>r.status?(labels[r.status.toLowerCase()]??r.status):r.invoiced===true?'Fakturerad':r.invoiced===false?'Ej fakturerad':'—';
type SourceName='Workify'|'NeXT'|'NeXT tid';
type BlockKey='time'|'machines'|'transport'|'material'|'waste'|'other';
const blocks:{key:BlockKey;title:string;description:string}[]=[
 {key:'time',title:'Arbetstid',description:'Personaltimmar per roll och tidtyp.'},
 {key:'machines',title:'Maskiner och utrustning',description:'Maskintid, hyror och redskap.'},
 {key:'transport',title:'Transporter och fordon',description:'Lastbilar, ekipage, maskinflyttar och övriga fordonsresurser.'},
 {key:'material',title:'Material och grusleveranser',description:'Levererat material och förbrukningsmaterial.'},
 {key:'waste',title:'Avfall och mottagning',description:'Tippavgifter, deponi och avfallsbehandling.'},
 {key:'other',title:'Övriga tjänster och artiklar',description:'Övrigt underlag som inte säkert hör till de andra blocken.'},
];
// Presentation-only grouping: never changes ledger classification or underlying rows.
function blockFor(source:SourceName,r:Pick<Summary,'code'|'article'>):BlockKey {
 if(source==='NeXT tid')return 'time';
 if(source==='NeXT')return 'machines';
 const code=(r.code||'').trim().toUpperCase(),name=(r.article||'').toLocaleLowerCase('sv-SE');
 if(/tippavgift|behandlingsavgift|mottagningsavgift|deponi|avfallsmottagning|avfallsbehandling|sorteringsavgift/.test(name))return 'waste';
 if(/^transport\b|^tonkörning|maskinflytt|ekipage|enkelbil|kranbil|lastväxlare|lastbil|följebil|servicebil|personbilsläp|traktor\s*\+|slambåt|slamsug/.test(name)||source==='Workify'&&/^(12|13)-/.test(code))return 'transport';
 if(/fraktion |mkm-massor|km-massor|sandlådesand|bergkross|förstärkningslager|slitlager|bärlager|makadam|stenmjöl|matjord|finfyll|grus|krossmaterial|asfaltskross|råberg|ballast|rörisolering|förbrukningsmaterial|inköpt material|stenlim|tigersågsblad|gräsfrö|murblock|rördel|flexböj|markböj|stigarrör|diesel|^salt\b/.test(name))return 'material';
 if(/maskinhyra|grävmaskin|bandgrävare|hjulgräv|hjullastare|inhyrd maskin|maskin över|maskin under|minigrävare|dumper|trädklipp|padda|rundpadda|rörlaser|tvåfallslaser|enfallslaser|körplåt|skopa|pe-svets|pe-svarv|motorsåg|motorkap|slagborr|\bvibrationsvält\b/.test(name))return 'machines';
 if(/anläggare|anläggningsarbetare|maskinförare|arbetsledare|projektledare|projektering|lärling|stensättare|svetsare|mekaniker|övertid|^personal\b|^al\/pl\/pc|^pl\/al\/pc/.test(name))return 'time';
 return 'other';
}
function sourcesOf(report:ActivityData):{name:SourceName;source:Source}[]{
 return [{name:'Workify',source:report.workify},{name:'NeXT',source:report.next},...(report.time?[{name:'NeXT tid' as const,source:report.time}]:[])];
}
function blockSource(source:Source,name:SourceName,key:BlockKey):Source {
 const summary=source.summary.filter(r=>blockFor(name,r)===key),rows=source.rows.filter(r=>blockFor(name,r)===key);
 const mapped=name==='Workify'&&key==='transport'
  ? groupedArticles(summary,row=>{const label=transportGroup(name,row);return label==='Övrig transport'?null:label;})
  : key==='time'?groupedArticles(summary,row=>laborGroup(name,row))
  : name==='NeXT'&&key==='machines'?groupedArticles(summary,row=>siteLaborCode(row)?'Anläggare':null):summary;
 return {summary:mapped,rows,count:rows.length};
}
const unitLabels:Record<string,string>={tim:'Timmar',ton:'Ton',st:'Styck',lass:'Lass',dag:'Dagar',dygn:'Dygn'};
function normalizedUnit(unit:string|null) {
 const value=(unit??'').trim().toLocaleLowerCase('sv-SE');
 return /^(tim|h|timme|timmar)$/.test(value)?'tim':value==='t'?'ton':value;
}
function quantityTotals(rows:Summary[]) {
 const totals=new Map<string,number>();
 for(const row of rows){
  const unit=normalizedUnit(row.unit);
  if(unit&&row.quantity!==null)totals.set(unit,(totals.get(unit)??0)+row.quantity);
 }
 return totals;
}
const quantityText=(rows:Summary[])=>[...quantityTotals(rows)].map(([unit,quantity])=>fmt(quantity)+' '+unit).join(' · ');
const transportNames=['Lastbil och släp','Lastbil','Maskinflytt','Övrig transport'] as const;
function transportGroup(source:SourceName,row:Summary) {
 const name=(row.article??'').trim().toLocaleLowerCase('sv-SE');
 if(/maskinflytt/.test(name))return 'Maskinflytt';
 if(source==='Workify'&&/^ekipage\b/.test(name))return 'Lastbil och släp';
 if(source==='Workify'&&/\benkelbil\b/.test(name))return 'Lastbil';
 return 'Övrig transport';
}
function groupedArticles(rows:Summary[],labelFor:(row:Summary)=>string|null) {
 const groups=new Map<string,Summary>();
 const unchanged:Summary[]=[];
 for(const row of rows){
  const article=labelFor(row);
  if(article===null){unchanged.push(row);continue;}
  const unit=normalizedUnit(row.unit);
  const key=JSON.stringify([article,unit]);
  const existing=groups.get(key);
  groups.set(key,existing?{
   ...existing,rows:existing.rows+row.rows,
   quantity:existing.quantity===null&&row.quantity===null?null:(existing.quantity??0)+(row.quantity??0),
   amount:existing.amount===null&&row.amount===null?null:(existing.amount??0)+(row.amount??0),
  }:{...row,article,code:null,unit});
 }
 return [...groups.values(),...unchanged];
}
function isMachineHour(row:Pick<Summary,'article'|'code'|'unit'>) {
 const name=(row.article??'').trim().toLocaleLowerCase('sv-SE');
 const machine=/^M[0-9]/i.test(row.code??'')||
  /gräv(maskin|are)|hjullastare|dumper|volvo 260|liebherr|bobcat|materialhanterare|inhyrd maskin|^traktor/.test(name);
 return normalizedUnit(row.unit)==='tim'&&machine&&!/maskinflytt|redskap|skopa|padda|trädklipp|vagn till/.test(name);
}
const isOvertimeAndFlex=(row:Pick<Summary,'code'|'article'>)=>
 /^ÖT-?[1-5]$/i.test((row.code??'').trim())||
 / · tidkod (ÖT-?[1-5]|ÖK-?[12])$/i.test(row.article??'');
const regularSiteLabor=(row:Summary)=>/^(AN1|UEA)$/i.test(row.code??'')&&!/ · tidkod /i.test(row.article??'');
const siteLaborCode=(row:Pick<Summary,'code'>)=>/^(PE1003|UEA1003)$/i.test((row.code??'').trim());
const resourceSiteLabor=(row:Summary)=>siteLaborCode(row)||/^anläggare\b/i.test(row.article??'');
const hours=(rows:Summary[])=>quantityTotals(rows).get('tim');

const laborGroups=['Maskinförare','Anläggare','ÖT och flex','Övrig tid'] as const;
function laborGroup(source:SourceName,row:Summary):typeof laborGroups[number] {
 if(isOvertimeAndFlex(row))return 'ÖT och flex';
 const code=(row.code??'').trim();
 if(source==='NeXT tid'){
  if(regularSiteLabor(row))return 'Anläggare';
  if(/^(MA|UEM)$/i.test(code)&&!/ · tidkod /i.test(row.article??''))return 'Maskinförare';
 }else{
  if(resourceSiteLabor(row))return 'Anläggare';
  if(/^PE1002$/i.test(code)||/^maskinförare\b/i.test(row.article??''))return 'Maskinförare';
 }
 return 'Övrig tid';
}

function LaborSummary({groups,costs}:{groups:ReturnType<typeof sourcesOf>;costs:LaborCost}){
 const columns=groups.filter(({source})=>source.summary.some(row=>normalizedUnit(row.unit)==='tim'&&row.quantity!==null));
 if(!columns.length)return null;
 return <>
  <div className={styles.scroll}>
   <table className={`${styles.table} ${styles.overviewTable}`}>
    <thead><tr><th scope="col">Personaltid</th>{columns.map(({name})=><th scope="col" key={name}>{name}</th>)}<th scope="col">Schablon</th><th scope="col">Beräknad kostnad</th></tr></thead>
    <tbody>{laborGroups.map(label=>{
     const values=columns.map(({source})=>hours(source.summary.filter(row=>row.article===label)));
     const cost=label==='Maskinförare'?costs.operator:label==='Anläggare'?costs.groundworker:undefined;
     return values.some(value=>value!==undefined)?<tr key={label}>
      <th scope="row">{label}</th>
      {values.map((value,index)=><td key={columns[index].name}>{value===undefined?'—':fmt(value)+' tim'}</td>)}
      <td>{cost?fmt(cost.rate)+' kr/tim':'—'}</td><td>{cost?<strong>{fmt(cost.cost)} kr</strong>:'—'}</td>
     </tr>:null;
    })}</tbody>
   </table>
  </div>
  <p className={styles.note}>Schablonkostnaden bygger på ordinarie rolltimmar i NeXT tid och visas som kalkylunderlag.</p>
 </>;
}

function ActivityOverview({report}:{report:ActivityData}) {
 const workify=report.workify.summary;
 const next=report.next.summary;
 const time=report.time?.summary??[];
 const timeSource='NeXT tid';
 const workifyTransport=workify.filter(row=>blockFor('Workify',row)==='transport');
 const byBlock=(source:SourceName,rows:Summary[],block:BlockKey)=>rows.filter(row=>blockFor(source,row)===block);
 const workifyMaterial=byBlock('Workify',workify,'material');
 const workifyWaste=byBlock('Workify',workify,'waste');
 const metrics=[
  {label:'Maskintimmar',source:'NeXT resurser',tone:'machines',value:hours(next.filter(isMachineHour))},
  {label:'Anläggartimmar',source:timeSource,tone:'time',value:hours(time.filter(regularSiteLabor))},
  {label:'ÖT och flex',source:timeSource,tone:'overtime',value:hours(time.filter(isOvertimeAndFlex))},
 ];
 const chart=new Map<string,{label:string;source:string;tone:string;value:number}[]>();
 function addBar(unit:string,label:string,source:string,tone:string,value:number) {
  const bars=chart.get(unit)??[];
  bars.push({label,source,tone,value});
  chart.set(unit,bars);
 }
 for(const metric of metrics)if(metric.value!==undefined)addBar('tim',metric.label,metric.source,metric.tone,metric.value);
 const series=[
  ['Transport','transport',workifyTransport],
  ['Material','material',workifyMaterial],
  ['Tipp och mottagning','waste',workifyWaste],
 ] as const;
 for(const [label,tone,w] of series){
  for(const [unit,value] of quantityTotals(w))addBar(unit,label,'Workify',tone,value);
 }
 const unitOrder=['tim','ton','st','lass','dag','dygn'];
 const unitRank=(unit:string)=>unitOrder.includes(unit)?unitOrder.indexOf(unit):unitOrder.length;
 const panels=[...chart].sort(([first],[second])=>unitRank(first)-unitRank(second)||first.localeCompare(second,'sv'));
 return <section className="panel" aria-labelledby="activity-overview">
  <h2 id="activity-overview">Överblick över utfört arbete</h2>
  {!!panels.length&&<div className={styles.activityCharts} aria-label="Stapeldiagram efter enhet">
   {panels.map(([unit,bars])=>{
    const max=Math.max(1,...bars.map(bar=>Math.abs(bar.value)));
    return <section key={unit} className={styles.activityChart}>
     <h3>{unitLabels[unit]??unit}</h3>
     <ul>{bars.map(({label,source,tone,value})=><li key={label+source} data-tone={tone}>
      <span>{label}<small>{source}</small></span><strong>{fmt(value)} {unit}</strong>
      <span className={styles.barTrack} aria-hidden="true"><span style={{width:Math.abs(value)/max*100+'%'}} data-negative={value<0}/></span>
     </li>)}</ul>
    </section>;
   })}
  </div>}
  <p className={styles.note}>Varje enhet har en egen skala. Workify och NeXT visas var för sig där underlagen kan överlappa.</p>
  <div className={styles.overviewMetrics}>{metrics.map(({label,source,tone,value})=><div key={label} data-tone={tone}>
   <small>{label}</small><strong>{value===undefined?'—':fmt(value)+' tim'}</strong><span>{source}</span>
  </div>)}</div>
  <div className={styles.scroll}>
   <table className={`${styles.table} ${styles.overviewTable}`}>
    <thead><tr><th scope="col">Transport och material</th><th scope="col">Workify</th></tr></thead>
    <tbody>
     {transportNames.map(label=><tr key={label}><th scope="row">{label}</th>
      <td>{quantityText(workifyTransport.filter(row=>transportGroup('Workify',row)===label))||'—'}</td></tr>)}
     {series.slice(1).map(([label,,w])=><tr key={label}><th scope="row">{label}</th>
      <td>{quantityText(w)||'—'}</td></tr>)}
    </tbody>
   </table>
  </div>
 </section>;
}
function exportCsv(report:ActivityData,from:string,to:string,scope:ActivityScope|'all'){
 const rows:unknown[][]=[['Projektrapport',report.number,report.name],['Åtagande',scope==='all'?'Hela projektet':activityScopes[scope]],['Period',from||'Alla datum',to||'Alla datum'],['Källorna kan överlappa; summera inte mellan systemen.'],['Block','Källa','Datum','Order/AO','AO-benämning','Artikelnummer/rollkod','Artikel/roll och maskin','ArtikelKommentar','Mängd','Enhet','Resurs','Maskinkoppling','Tidkod','Status','Belopp i källan','Verifierad Workify-version','Grundåtagande / ÄTA']];
 for(const {name,source} of sourcesOf(report))for(const r of source.rows)rows.push([blocks.find(b=>b.key===blockFor(name,r))?.title,name,r.date,r.reference,r.title,r.code,r.article,r.comment,r.quantity,r.unit,r.resource,r.machine_match?matchLabels[r.machine_match]:'',r.time_code,status(r),r.amount,r.verified===undefined?'':r.verified?'Ja':'Nej',activityScopes[r.task_scope??'unknown']]);
 const cell=(v:unknown)=>{let s=v==null?'':typeof v==='number'?String(v).replace('.',','):String(v);if(typeof v==='string'&&/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
 const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='Projektrapport_'+report.number.replace(/[^A-Za-z0-9_-]/g,'-')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function SummaryTable({source,showAmount=true,time=false}:{source:Source;showAmount?:boolean;time?:boolean}){
 return <div className={styles.scroll}><table className={styles.table}><thead><tr><th>{time?'Roll / maskin':'Artikel'}</th><th>Mängd</th><th>Enhet</th><th>Rader</th>{showAmount&&<th>Källbelopp (kr)</th>}</tr></thead><tbody>
 {source.summary.map((r,i)=><tr key={i}><td><strong>{r.article||'Artikel saknas'}</strong><small>{r.code}</small></td><td>{fmt(r.quantity)}</td><td>{r.unit||'—'}</td><td>{r.rows}</td>{showAmount&&<td>{fmt(r.amount)}</td>}</tr>)}</tbody></table></div>;
}
function Details({source,workify,showAmount=true,label='Visa detaljerade rader'}:{source:Source;workify:boolean;showAmount?:boolean;label?:string}){
 const [search,setSearch]=useState(''),[page,setPage]=useState(0),[onlyPerformed,setOnlyPerformed]=useState(false);
 const rows=source.rows.filter(r=>(!onlyPerformed||r.performed)&&[r.date,r.reference,r.title,r.article,r.code,r.comment,r.resource,r.time_code,r.machine_match?matchLabels[r.machine_match]:'',status(r)].join(' ').toLowerCase().includes(search.toLowerCase()));
 const size=50,max=Math.max(0,Math.ceil(rows.length/size)-1),index=Math.min(page,max);
 return <details className={styles.noPrint}><summary>{label} ({source.count})</summary>
 <div className={styles.filter}><label>Sök i underlag<input value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} placeholder="Order, artikel, datum, fordon"/></label>
 {workify&&<label className={styles.check}><input type="checkbox" checked={onlyPerformed} onChange={e=>{setOnlyPerformed(e.target.checked);setPage(0)}}/>Enbart utfört/rapporterat</label>}</div>
 <div className={styles.scroll}><table className={styles.table}><thead><tr><th>Datum</th><th>Order / AO</th><th>Artikel</th><th>Mängd</th><th>Resurs</th><th>Status</th>{showAmount&&<th>Källbelopp (kr)</th>}</tr></thead><tbody>
 {rows.slice(index*size,(index+1)*size).map((r,i)=><tr key={i}><td>{r.date||'—'}</td><td>{r.reference||'—'}<small>{r.title}</small></td><td>{r.article||'—'}<small>{r.code}</small>{r.comment&&<small>ArtikelKommentar: {r.comment}</small>}</td><td>{fmt(r.quantity)} {r.unit}</td><td>{r.resource||'—'}{r.machine_match&&<small>{matchLabels[r.machine_match]}</small>}</td><td>{status(r)}{r.time_code&&<small>Tidkod: {r.time_code}</small>}{r.verified===false&&<small>Ej verifierad orderversion</small>}</td>{showAmount&&<td>{fmt(r.amount)}</td>}</tr>)}</tbody></table></div>
 {source.count>source.rows.length&&<p>Detaljunderlaget är begränsat till {source.rows.length} rader. Begränsa perioden för fullständigt raduttag.</p>}
 <div className={styles.links}><button className="secondary" disabled={index===0} onClick={()=>setPage(index-1)}>Föregående</button><span>{rows.length} träffar · sida {index+1} av {max+1}</span><button className="secondary" disabled={index===max} onClick={()=>setPage(index+1)}>Nästa</button></div></details>;
}
function filterActivity(report:ActivityData,scope:ActivityScope|'all'):ActivityData {
 if(scope==='all')return report;
 const select=<T extends Source>(source:T):T=>({
  ...source,count:source.scope_counts?.[scope]??0,
  rows:source.rows.filter(row=>(row.task_scope??'unknown')===scope),
  summary:(source.scoped_summary??[]).filter(row=>row.task_scope===scope),
 });
 const workify=select(report.workify);
 const time=report.time&&select(report.time);
 return {
  ...report,next:select(report.next),
  workify:{...workify,performed:workify.summary.reduce((sum,row)=>sum+row.rows,0)},
  time:time&&{...time,hours:hours(time.summary)??0},
 };
}
function activityTrends(rows:WeeklyActivity[],scope:ProjectScope) {
 const sources={workify:'Workify',next:'NeXT',time:'NeXT tid'} as const;
 const grouped=new Map<BlockKey,Map<string,ActivityTrendSeries>>();
 for(const row of rows){
  if(scope!=='all'&&row.task_scope!==scope)continue;
  const source=sources[row.source];
  const block=blockFor(source,row);
  const unit=normalizedUnit(row.unit);
  if(!unit||block==='machines'&&unit==='tim'&&!isMachineHour(row))continue;
  const label=source==='NeXT'?'NeXT resurser':source;
  const key=label+' · '+unit;
  const series=grouped.get(block)??new Map<string,ActivityTrendSeries>();
  const trend=series.get(key)??{key,label,unit,weeks:new Map<string,number>()};
  trend.weeks.set(row.week,(trend.weeks.get(row.week)??0)+row.quantity);
  series.set(key,trend);
  grouped.set(block,series);
 }
 return grouped;
}

type PrintGrouping='all'|'ao'|'category'|'order';
const printGroupings:Record<PrintGrouping,string>={all:'Samlat',ao:'Per NeXT-arbetsorder / ÄTA',category:'Per material, transport och tipp',order:'Per Workify-order'};
const printCategory=(r:Entry)=>{
 const block=blockFor('Workify',r);
 return block==='transport'?'Transport':block==='material'?'Material':block==='waste'?'Tipp / mottagning':'Övrigt';
};
function printAo(r:Entry){
 const marker=(r.title??'').match(/^\s*(AO|ÄTA|Ä)\s*-?\s*(\d+)(?:[\s\p{P}]|$)/iu);
 if(!marker||!r.task_scope||r.task_scope==='unknown')return 'Saknar säker AO-/ÄTA-koppling';
 return (r.task_scope==='contract'?'AO ':'ÄTA ')+marker[2].replace(/^0+(?=\d)/,'');
}
function printSummary(rows:Entry[]){
 const grouped=new Map<string,Summary&{category:string}>();
 for(const row of rows){
  const category=printCategory(row),unit=normalizedUnit(row.unit),key=JSON.stringify([category,row.code,row.article,unit]),old=grouped.get(key);
  grouped.set(key,{category,code:row.code,article:row.article,unit,rows:(old?.rows??0)+1,
   quantity:old?.quantity==null&&row.quantity==null?null:(old?.quantity??0)+(row.quantity??0),
   amount:old?.amount==null&&row.amount==null?null:(old?.amount??0)+(row.amount??0)});
 }
 return [...grouped.values()].sort((a,b)=>a.category.localeCompare(b.category,'sv')||(a.article??'').localeCompare(b.article??'','sv'));
}
function WorkifyPrint({report,from,to}:{report:ActivityData;from:string;to:string}){
 const [grouping,setGrouping]=useState<PrintGrouping>('all');
 const [selection,setSelection]=useState<'performed'|'invoiced'|'all'>('performed');
 const [detail,setDetail]=useState(false),[other,setOther]=useState(false),[error,setError]=useState('');
 const source=report.workify,complete=source.rows.length===source.count;
 const statusRows=source.rows.filter(r=>selection==='all'||(selection==='performed'?r.performed:r.status?.toLowerCase().trim()==='invoiced'||r.invoiced===true));
 const otherCount=statusRows.filter(r=>printCategory(r)==='Övrigt').length;
 const rows=statusRows.filter(r=>other||printCategory(r)!=='Övrigt');
 const groups=new Map<string,Entry[]>();
 for(const row of rows){
  const key=grouping==='ao'?printAo(row):grouping==='category'?printCategory(row):grouping==='order'?'Workify-order '+(row.reference||'saknas'):'Samtliga artiklar';
  const group=groups.get(key)??[];group.push(row);groups.set(key,group);
 }
 const ordered=[...groups.entries()].sort(([a],[b])=>a.localeCompare(b,'sv',{numeric:true}));
 const amount=(rs:Entry[])=>rs.some(r=>r.amount!=null)?rs.reduce((total,r)=>total+(r.amount??0),0):null;
 const selectionLabel=selection==='performed'?'Utförda och rapporterade':selection==='invoiced'?'Fakturerade enligt Workify':'Alla statusar';
 function print(){
  setError('');
  const reportElement=document.getElementById('workify-print-underlag');
  if(!reportElement||!complete||!rows.length)return;
  const popup=window.open('','_blank','popup,width=1100,height=800');
  if(!popup){setError('Utskriftsfönstret blockerades. Tillåt popup-fönster och försök igen.');return;}
  const doc=popup.document;doc.title='Workify-underlag – '+report.number;doc.documentElement.lang='sv';
  const style=doc.createElement('style');style.textContent='@page{size:A4 landscape;margin:12mm}body{font:12px Arial,sans-serif;color:#111;background:#fff;margin:18px}h2{font-size:20px;margin:0 0 6px}h3{font-size:15px;margin-top:18px;break-after:avoid}p{margin:5px 0}table{width:100%;border-collapse:collapse;margin:8px 0 14px}th,td{text-align:left;padding:5px;border-bottom:1px solid #ccc;vertical-align:top}th{background:#eee}th:last-child,td:last-child{text-align:right}small{display:block;color:#444}thead{display:table-header-group}tr{break-inside:avoid}button{padding:9px 16px;cursor:pointer;margin-bottom:12px}@media print{body{margin:0}button{display:none}}';
  doc.head.appendChild(style);
  const button=doc.createElement('button');button.textContent='Skriv ut / Spara PDF';button.onclick=()=>popup.print();doc.body.appendChild(button);
  doc.body.appendChild(doc.importNode(reportElement,true));
  popup.focus();popup.requestAnimationFrame(()=>popup.print());
 }
 return <section className={'panel '+styles.noPrint} aria-labelledby="workify-print-heading">
  <div className={styles.header}><div><h2 id="workify-print-heading">Workify – utskriftsunderlag</h2><p>Material, transporter och tipp för valt projekt och datumintervall.</p></div>
   <button type="button" className="primary" onClick={print} disabled={!complete||!rows.length}><Printer size={16}/>Skriv ut Workify-underlag / PDF</button></div>
  <div className={styles.filter}>
   <label>Uppställning<select value={grouping} onChange={e=>setGrouping(e.target.value as PrintGrouping)}>{Object.entries(printGroupings).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   <label>Orderstatus<select value={selection} onChange={e=>setSelection(e.target.value as typeof selection)}><option value="performed">Utförda och rapporterade</option><option value="invoiced">Fakturerade enligt Workify</option><option value="all">Alla statusar</option></select></label>
   <label className={styles.check}><input type="checkbox" checked={detail} onChange={e=>setDetail(e.target.checked)}/>Visa orderrader</label>
   {otherCount>0&&<label className={styles.check}><input type="checkbox" checked={other} onChange={e=>setOther(e.target.checked)}/>Övriga artiklar ({otherCount})</label>}
  </div>
  {!complete&&<p role="alert">Utskrift spärrad: endast {fmt(source.rows.length)} av {fmt(source.count)} Workify-rader har hämtats. Begränsa datumintervallet för komplett underlag.</p>}
  {error&&<p role="alert">{error}</p>}
  <details><summary>Förhandsgranskning · {fmt(rows.length)} rader · {fmt(amount(rows))} kr</summary>
   <div id="workify-print-underlag">
    <h2>Workify-underlag – {report.number} · {report.name}</h2>
    <p>{report.customer||''} {report.address||''}</p><p>Period: {from||'Alla datum'} – {to||'Senaste underlag'} · {selectionLabel}</p>
    <p>{fmt(rows.length)} rader · Källbelopp: {fmt(amount(rows))} kr</p>
    <p>{quantityText(printSummary(rows))}</p>
    <p className={styles.note}>Workify-källbelopp, ej avstämt mot bokförda internöverföringar. {rows.some(r=>r.verified===false)?'Underlaget innehåller ej verifierade importversioner.':''}</p>
    {!rows.length&&<p>Inga Workify-rader för urvalet.</p>}
    {ordered.map(([label,group])=><div key={label}>
     <h3>{label} · {fmt(amount(group))} kr</h3>
     <div className={styles.scroll}><table className={styles.table}><thead><tr><th>Typ</th><th>Artikel</th><th>Antal</th><th>Enhet</th><th>Belopp (kr)</th></tr></thead><tbody>
      {printSummary(group).map((r,i)=><tr key={i}><td>{r.category}</td><td>{r.article||'Artikel saknas'}<small>{r.code}</small></td><td>{fmt(r.quantity)}</td><td>{r.unit||'—'}</td><td>{fmt(r.amount)}</td></tr>)}
     </tbody></table></div>
     {detail&&<div className={styles.scroll}><table className={styles.table}><thead><tr><th>Datum</th><th>Workify-order / NeXT AO</th><th>Artikel</th><th>Antal</th><th>Status</th><th>Belopp (kr)</th></tr></thead><tbody>
      {group.map((r,i)=><tr key={i}><td>{r.date||'—'}</td><td>{r.reference||'—'}<small>{printAo(r)}</small></td><td>{r.article||'—'}<small>{r.comment}</small></td><td>{fmt(r.quantity)} {r.unit}</td><td>{status(r)}</td><td>{fmt(r.amount)}</td></tr>)}
     </tbody></table></div>}
    </div>)}
   </div>
  </details>
 </section>;
}

export function ActivityReport({report:fullReport,from,to,economy}:{report:ActivityData;from:string;to:string;economy:Promise<ProjectEconomyData>}){
 const [scope,setScope]=useState<ProjectScope>('all');
 const trends=activityTrends(fullReport.weekly_activity??[],scope);
 const areas=blocks.flatMap(block=>{
  const preferredUnit=block.key==='material'||block.key==='waste'?'ton':'tim';
  const rank=(series:ActivityTrendSeries)=>Number(series.unit!==preferredUnit)+Number(block.key==='time'&&series.label!=='NeXT tid')+Number(block.key==='machines'&&series.label!=='NeXT resurser');
  const series=[...(trends.get(block.key)?.values()??[])].sort((a,b)=>rank(a)-rank(b)||a.key.localeCompare(b.key,'sv'));
  return series.length?[{key:block.key,title:block.title,series}]:[];
 });
 const report=filterActivity(fullReport,scope);
 const allSources=sourcesOf(fullReport);
 const scopeCount=(key:ActivityScope|'all')=>allSources.reduce((sum,{source})=>sum+(key==='all'?source.count:source.scope_counts?.[key]??0),0);
 const w=report.workify,n=report.next,t=report.time;
 return <div className={styles.report}>
 <section className="panel"><div className={styles.header}><div><small>{scope==='all'?'Projektrapport':activityScopes[scope]} · {from||'Alla datum'} – {to||'senaste underlag'}</small><h2>{report.number} · {report.name}</h2><p>{[report.customer,report.address,report.manager&&'Projektledare: '+report.manager,report.center&&'KST '+report.center].filter(Boolean).join(' · ')}</p></div><div className={`${styles.links} ${styles.noPrint}`}><button className="secondary" onClick={()=>exportCsv(report,from,to,scope)}><Download size={16}/>Exportera CSV</button><button className="primary" onClick={()=>window.print()}><Printer size={16}/>Skriv ut / PDF</button></div></div>
 </section>
 <WorkifyPrint report={fullReport} from={from} to={to}/>
 <section className={`panel ${styles.noPrint}`} aria-labelledby="activity-scope">
  <h2 id="activity-scope">Grundåtagande och ÄTA</h2>
  <div className={styles.activityScopes} role="group" aria-label="Visa åtagande">
   {(['all','contract','variation','unknown'] as const).map(key=><button type="button" className="secondary"
    key={key} aria-pressed={scope===key} data-scope={key} onClick={()=>setScope(key)}>
    {key==='all'?'Hela projektet':activityScopes[key]} <strong>{fmt(scopeCount(key))}</strong>
   </button>)}
  </div>
  <p className={styles.note}>Antal källrader. NeXT:s numrerade AO visas under Grundåtagande och Ä-nummer under ÄTA. Workify kopplas via en uttrycklig referens till motsvarande AO eller ÄTA i NeXT.</p>
 </section>
 <Suspense fallback={<section className="panel" aria-live="polite"><h2>Projektets ekonomi</h2><p>Hämtar projektutfall…</p></section>}>
  <ProjectEconomy data={economy} scope={scope} label={scope==='all'?'Hela projektet':activityScopes[scope]}/>
 </Suspense>
 {areas.length>0&&<ActivityTrend key={scope} areas={areas}/>}
 <ActivityOverview report={report}/>
 {blocks.map(block=>{
  const groups=sourcesOf(report).map(({name,source})=>({name,source:blockSource(source,name,block.key)})).filter(({source})=>source.summary.length||source.rows.length);
  if(!groups.length&&block.key!=='material'&&block.key!=='time')return null;
  return <section className={`panel ${styles.activityBlock}`} data-block={block.key} key={block.key}>
   <div className={styles.blockHeader}><div><h2>{block.title}</h2><p>{block.description}</p></div>
    {block.key==='time'&&t&&<strong className={styles.blockMetric}>{fmt(t.hours)} tim <small>rapporterad personaltid</small></strong>}
    {block.key==='material'&&<Link className="secondary" prefetch={false} href={`/kpi/transportadministration/grusrapport?projekt=${encodeURIComponent(report.number)}&fran=${encodeURIComponent(from)}&till=${encodeURIComponent(to)}`}>Grusleveranser / vågkvitton</Link>}
   </div>
   {block.key==='time'?<>
    <LaborSummary groups={groups} costs={report.labor_standard_cost?.[scope]??{}}/>
    {groups.filter(({source})=>source.rows.length).map(({name,source})=>
     <Details key={name} source={source} workify={name==='Workify'} showAmount={name!=='NeXT tid'}
      label={name==='NeXT'?'Detaljer från NeXT resurser':`Detaljer från ${name}`}/>)}
   </>:groups.map(({name,source})=><div className={styles.sourceGroup} key={name}>
    <div className={styles.header}><h3>{name==='NeXT tid'?'NeXT · tidrapporter':name==='NeXT'?'NeXT · resursuppföljning':'Workify'}</h3><span className={styles.groupQuantity}>{quantityText(source.summary)}</span></div>
    {name==='Workify'&&source.summary.length===0?<p>Inga utförda eller rapporterade rader i detta block.</p>:source.summary.length>0&&<SummaryTable source={source} showAmount={name!=='NeXT tid'} time={name==='NeXT tid'}/>}
    {!!source.rows.length&&<Details source={source} workify={name==='Workify'} showAmount={name!=='NeXT tid'}/>}
   </div>)}
   {!groups.length&&<p>Inget registrerat underlag i urvalet.</p>}
  </section>;
 })}
 <section className="panel"><h2>Underlag och avgränsningar</h2>
  <p className={styles.note}>Workify: {w.count} rader, {w.performed} utförda/rapporterade. {scope==='all'&&`${w.unverified} rader från äldre eller ännu ej verifierade importversioner.`} Övriga statusar visas i detaljunderlaget.</p>
  <p className={styles.note}>NeXT resurser: {n.snapshot?`${n.snapshot.file_name} (${n.snapshot.period_start||'—'} – ${n.snapshot.period_end||'—'})`:'Inget komplett sparat resursuttag hittades'}. {n.excluded_transfers||0} HY1007-rader undantagna.</p>
  <p className={styles.note}>NeXT tid: {t?.snapshot?`${t.snapshot.file_name} (${t.snapshot.period_start||'—'} – ${t.snapshot.period_end||'—'})`:'Ingen sparad tidrapport hittades'}. Källor visas separat för att undvika dubbelräkning. Filernas omfattning kan vara kortare än projektets livstid.</p>
  {sourcesOf(report).some(({source})=>source.count>source.rows.length)&&<p role="status">Detaljunderlaget och CSV är begränsade till maximalt 5 000 rader per källa. Begränsa perioden för fullständigt raduttag.</p>}
 </section>
 </div>;
}
