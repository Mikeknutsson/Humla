'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {fiscalMonths,monthLabels,stockholmToday} from '@/lib/kpi/period';
import {managementPeriod,managementPreset,managementRange,type ManagementPeriod} from '@/lib/kpi/management-period';
import {monthlyValue,monthlyChange,monthlyReportMetrics,monthlyComparisonSections,monthlyUnitComparisons,monthlyOverview,monthlySortergardRevenue,monthlyAccountingStatus,monthlyCoverageNote,type MonthlyComparisonRow,type MonthlyTransportReport,type TransportPeriodReport} from '@/lib/kpi/monthly-report';
import styles from './kpi-monthly-report.module.css';
import {KpiManagementCharts} from './kpi-management-charts';
const departments = [
 ['10','Entreprenad'],['20','Sortergården'],['30','Transport'],['40','Verkstad'],
 ['50','Fastigheter'],['60','Skåne'],['90','Övrigt'],
] as const;
const centerName=(code:string)=>departments.find(([id])=>id===code)?.[1]??`KST ${code}`;

const numberFormat=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:1,signDisplay:'exceptZero'});
function periodMetric(period:TransportPeriodReport|undefined,key:string){
 const metric=period?.metrics.find(item=>item.key===key);
 return metric?.status==='missing'?null:metric?.value;
}
function Comparison({current,previous,unit}:{current:number|null|undefined;previous:number|null|undefined;unit:string}) {
 const change=monthlyChange(current,previous,unit);
 return change?<>{change.amount}{change.percent&&<> ({change.percent})</>}</>:'–';
}

const operatingMetrics=[
 {key:'vehicle_utilization',label:'Beläggningsgrad fordon',unit:'%',note:'Rapporterad fordonstid av beräknad kapacitet'},
 {key:'diesel_share',label:'Bränsleandel',unit:'%',note:'Bränslekostnad av intäkter'},
 {key:'cost_per_worked_hour',label:'Fordonskostnad per timme',unit:'kr/h',note:'Fordon med rapporterade timmar'},
 {key:'worked_hours',label:'Arbetad tid',unit:'h',note:'Rapporterad tid i Hubben'},
 {key:'project_hours',label:'Projekttid',unit:'h',note:'Godkänd projekttid från NeXT'},
 {key:'workshop_hours',label:'Verkstadstid',unit:'h',note:'Registrerad verkstadstid i NeXT'},
 {key:'internal_revenue',label:'Intern debitering',unit:'kr',note:'Registrerad intern intäkt'},
 {key:'personnel_cost',label:'Personalkostnad',unit:'kr',note:'Operativ personalkostnad i Humla'},
] as const;

type OperatingKey=typeof operatingMetrics[number]['key'];
const metricPreferenceKey='humla-meeting-metrics-v1';
const departmentMetrics:Record<string,OperatingKey[]>={
 '10':['project_hours','worked_hours','personnel_cost'],
 '20':['worked_hours','diesel_share','internal_revenue'],
 '30':['vehicle_utilization','diesel_share','cost_per_worked_hour'],
 '40':['workshop_hours','worked_hours','internal_revenue'],
 '50':['internal_revenue'],
 '60':['project_hours','worked_hours','personnel_cost'],
 '90':['personnel_cost'],
 '20,30':['vehicle_utilization','diesel_share','cost_per_worked_hour'],
 '20,30,40':['vehicle_utilization','diesel_share','workshop_hours'],
};

function operatingValue(period:TransportPeriodReport|undefined,key:OperatingKey) {
 switch(key) {
  case 'worked_hours': return period?.time?.worked_hours;
  case 'project_hours': return period?.next_time?.project_hours;
  case 'workshop_hours': return period?.next_time?.workshop_hours;
  case 'internal_revenue': return period?.internal_revenue??periodMetric(period,key);
  case 'personnel_cost': return period?.accounting_basis?.personnel_comparison?.calculated_cost;
  default: return periodMetric(period,key);
 }
}

export function KpiMonthlyReport({query}:{query:string}){
 const initial=new URLSearchParams(query),today=stockholmToday(),currentYear=today.month>=9?today.year:today.year-1;
 const dialog = useRef<HTMLDialogElement>(null);
 const [presenting,setPresenting] = useState(false);
 const [showDetails,setShowDetails] = useState(false);
 const [period,setPeriod]=useState<ManagementPeriod>(()=>{try{return managementPeriod(initial);}catch{return managementPreset('month',currentYear,today.month);}});
 const [center,setCenter]=useState(initial.get('cost_center')||'20,30'),[preset,setPreset]=useState(initial.has('report_from')?'custom':'month'),[selectedYear,setSelectedYear]=useState(period.fiscalYear),[selectedMonth,setSelectedMonth]=useState(period.month),[exporting,setExporting]=useState(false);
 const [metricChoices,setMetricChoices]=useState<Record<string,readonly OperatingKey[]>>({});
 const activeOperating=metricChoices[center]??departmentMetrics[center]??[];
 useEffect(()=>{
  let active=true;
  queueMicrotask(()=>{
   if(!active)return;
   try{
    const saved:unknown=JSON.parse(window.localStorage.getItem(metricPreferenceKey)??'{}');
    if(saved&&typeof saved==='object'&&!Array.isArray(saved)){
     const known=new Set<string>(operatingMetrics.map(metric=>metric.key));
     const valid=Object.entries(saved).flatMap(([code,keys])=>Array.isArray(keys)&&keys.every(key=>typeof key==='string'&&known.has(key))?[[code,[...new Set(keys as OperatingKey[])]] as const]:[]);
     setMetricChoices(Object.fromEntries(valid));
    }
   }catch{/* Defaults are available when local preferences cannot be read. */}
  });
  return()=>{active=false;};
 },[]);
 function changeOperating(key:OperatingKey,checked:boolean){
  const next={...metricChoices,[center]:checked?[...activeOperating,key]:activeOperating.filter(value=>value!==key)};
  setMetricChoices(next);
  try{window.localStorage.setItem(metricPreferenceKey,JSON.stringify(next));}catch{/* The current session keeps the selection. */}
 }
 const year=period.fiscalYear,month=period.month;
 const [detailFilters,setDetailFilters]=useState<Record<string,string>>(()=>Object.fromEntries(['group','unit','vehicle','project'].filter(k=>initial.get(k)).map(k=>[k,initial.get(k)!])));
 const [loaded,setLoaded]=useState<{query:string;data:MonthlyTransportReport;comparing?:boolean}|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0);
 const cache=useRef(new Map<string,MonthlyTransportReport>());
 const scope=new URLSearchParams({report_from:period.from,report_to:period.to,cost_center:center});
 for(const [key,value] of Object.entries(detailFilters))scope.set(key,value);
 const reportQuery=scope.toString();
 const report=loaded?.query===reportQuery?loaded.data:null;
 const overview=report?monthlyOverview(report):[];
 const sortergardRevenue=report?monthlySortergardRevenue(report):[];
 const headlineRows=overview.flatMap((row,index)=>{
  const label=['Intäkter',null,'Kostnader','Operativt resultat'][index];
  return label?[{...row,label,note:''}]:[];
 });
 const operatingRows=report?operatingMetrics.filter(metric=>activeOperating.includes(metric.key)).map(metric=>({
  ...metric,
  values:[operatingValue(report.month,metric.key),operatingValue(report.ytd,metric.key),operatingValue(report.previous?.month,metric.key),operatingValue(report.previous?.ytd,metric.key)],
 })):[];
 const accountingBasis=report?.month.accounting_basis;
 const accountingDeviations=[
  {label:'Intäkter mot bokföringen',value:accountingBasis?.revenue_difference,base:accountingBasis?.fortnox_revenue},
  {label:'Kostnader mot bokföringen',value:accountingBasis?.cost_difference,base:accountingBasis?.fortnox_cost},
  {label:'Resultat mot bokföringen',value:accountingBasis?.difference,base:accountingBasis?.fortnox_result},
 ].filter(item=>item.value!=null&&Math.abs(item.value)>0.5);
 const accounting=report?monthlyAccountingStatus(report.month):null;
 const yearAccounting=report?monthlyAccountingStatus(report.ytd):null;
 useEffect(()=>{
  const controller=new AbortController();
  const fetchPart=async(part:'current'|'previous')=>{
   const response=await fetch('/api/kpi/monthly-report?'+reportQuery+'&part='+part,{
    signal:AbortSignal.any([controller.signal,AbortSignal.timeout(75000)]),cache:'no-store',
   });
   const data=await response.json();
   if(!response.ok)throw Error(data.error);
   return data;
  };
  async function load(){
   await Promise.resolve();
   if(controller.signal.aborted)return;
   setError('');
   const cached=cache.current.get(reportQuery);
   if(cached){setLoaded({query:reportQuery,data:cached});setBusy(false);return;}
   setLoaded(null);setBusy(true);
   let current:MonthlyTransportReport;
   try{
    current=await fetchPart('current');
   }catch(error){
    if(!controller.signal.aborted){setError(error instanceof Error?error.message:'Rapporten kunde inte hämtas.');setBusy(false);}
    return;
   }
   if(controller.signal.aborted)return;
   setLoaded({query:reportQuery,data:current,comparing:true});
   setBusy(false);
   let data=current;
   try{
    const comparison=await fetchPart('previous');
    if(controller.signal.aborted)return;
    if(comparison.generation===current.generation&&comparison.correction_revision===current.correction_revision){
     data={...current,previous:comparison.previous,previous_available:true};
     if(cache.current.size>=24)cache.current.delete(cache.current.keys().next().value!);
     cache.current.set(reportQuery,data);
    }
   }catch{
    // Keep the verified current period visible when the previous period fails.
   }
   if(!controller.signal.aborted)setLoaded({query:reportQuery,data});
  }
  void load();return()=>controller.abort();
 },[reportQuery,retry]);
 function selectPeriod(form:FormData){try{const next=preset==='custom'?managementRange(String(form.get('from')),String(form.get('to'))):managementPreset(preset,selectedYear,selectedMonth);const code=String(form.get('center'));setPeriod(next);setCenter(code);setError('');const p=new URLSearchParams(window.location.search);for(const key of ['report_month','period_mode','as_of'])p.delete(key);p.set('report_from',next.from);p.set('report_to',next.to);p.set('fiscal_year',String(next.fiscalYear));p.set('months',next.months.join(','));p.set('from',next.from);p.set('to',next.to);p.set('cost_center',code);window.history.replaceState(null,'','/kpi/manadsrapport?'+p);}catch(e){setError(e instanceof Error?e.message:'Ogiltig period.');}}
 async function download(format:'pdf'|'xlsx'){setExporting(true);try{const response=await fetch('/api/kpi/monthly-report?'+reportQuery+'&format='+format+'&variant=ledning');if(!response.ok)throw Error((await response.json()).error);const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=url;a.download=`humla-ledningsrapport-${period.from}-${period.to}.${format}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(e instanceof Error?e.message:'Exporten misslyckades.');}finally{setExporting(false);}}
 async function uploadReference(form:FormData){setExporting(true);setError('');try{const response=await fetch('/api/kpi/monthly-report/reference',{method:'POST',body:form});const data=await response.json();if(!response.ok)throw Error(data.error);const next=managementRange(data.from,data.to);setPeriod(next);setSelectedYear(next.fiscalYear);setSelectedMonth(next.month);setCenter(data.cost_center);setPreset('custom');setDetailFilters({});cache.current.clear();setRetry(v=>v+1);const p=new URLSearchParams({report_from:next.from,report_to:next.to,cost_center:data.cost_center});window.history.replaceState(null,'','/kpi/manadsrapport?'+p);}catch(e){setError(e instanceof Error?e.message:'Bokföringsunderlaget kunde inte sparas.');}finally{setExporting(false);}}
 function table(title:string,rows:MonthlyComparisonRow[]){return <div className={styles.table}><table aria-label={title}><thead><tr><th>Nyckeltal</th><th>Vald period</th><th>Hittills i år</th><th>Samma period i fjol</th><th>Hittills i fjol</th><th>Förändring period</th><th>Förändring hittills i år</th></tr></thead><tbody>{rows.map(row=><tr key={row.label}><th scope="row">{row.label}</th>{row.values.map((v,i)=><td key={i}>{monthlyValue(v,row.unit)}{row.shares?.[i]!=null&&<small> · {monthlyValue(row.shares[i],'%')}</small>}</td>)}<td><Comparison current={row.values[0]} previous={row.values[2]} unit={row.unit}/></td><td><Comparison current={row.values[1]} previous={row.values[3]} unit={row.unit}/></td></tr>)}</tbody></table></div>;}
 const periodForm=<form className={styles.toolbar} onSubmit={e=>{e.preventDefault();selectPeriod(new FormData(e.currentTarget));}}>
 <label>Verksamhetsår<select value={selectedYear} onChange={e=>setSelectedYear(Number(e.target.value))}>{[...new Set([selectedYear,...Array.from({length:7},(_,i)=>currentYear-i)])].sort((a,b)=>b-a).map(y=><option key={y} value={y}>{y}/{y+1}</option>)}</select></label>
 <label>Period<select value={preset} onChange={e=>setPreset(e.target.value)}>{[['month','Månad'],['q1','Kvartal 1 · sep–nov'],['q2','Kvartal 2 · dec–feb'],['q3','Kvartal 3 · mar–maj'],['q4','Kvartal 4 · jun–aug'],['ytd','Hittills i år'],['year','Hela verksamhetsåret'],['custom','Eget datumintervall']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
 {preset==='month'&&<label>Månad<select value={selectedMonth} onChange={e=>setSelectedMonth(Number(e.target.value))}>{fiscalMonths.map((m,i)=><option key={m} value={m}>{monthLabels[i]}</option>)}</select></label>}
 {preset==='custom'&&<><label>Från<input type="date" name="from" defaultValue={period.from} required/></label><label>Till<input type="date" name="to" defaultValue={period.to} required/></label></>}
 <label>Avdelning<select name="center" key={center} defaultValue={center}><option value="20,30">Transport + Sortergården</option><option value="20,30,40">Transport + Sortergården + Verkstad</option>{departments.map(([code,name])=><option key={code} value={code}>{code} – {name}</option>)}</select></label><button className="primary" type="submit">Visa rapport</button>
 </form>;
 const coverage=report?monthlyCoverageNote(report.month):null;
 const qualityLabels:Record<string,string>={revenue:'intäkter',result:'resultat',diesel_share:'bränsleandel'};
 const partialMetrics=report?.month.metrics.filter(metric=>metric.status==='partial'&&Object.hasOwn(qualityLabels,metric.key))??[];
 const utilization=activeOperating.includes('vehicle_utilization')?periodMetric(report?.month,'vehicle_utilization'):null;
 const comparing=loaded?.query===reportQuery&&loaded.comparing;
 const comparisonMissing=report&&!report.previous_available&&!comparing;
 const status=error?<p role="alert">{error} <button type="button" className="secondary" onClick={()=>{cache.current.delete(reportQuery);setRetry(v=>v+1);}}>Försök igen</button></p>
  :!report?<p role="status">Hämtar rapport från Hubben…</p>:null;
 const brief=report&&<section className={styles.brief} aria-label="Utfall för ledningsgruppen">
  <header className={styles.briefHeader}>
   <div><h2>{center.split(',').map(centerName).join(' + ')}</h2><p>{report.period.from} – {report.period.to}</p></div>
   <span>Operativ uppföljning</span>
  </header>
  <div className={styles.headlines}>
   {[...headlineRows,...operatingRows].map(row=>{
    return <article key={row.label} className={styles.headline}>
     <h3>{row.label}</h3>
     <strong>{row.values[0]==null?'–':monthlyValue(row.values[0],row.unit)}</strong>
     {row.values[0]!=null&&row.values[2]!=null&&<span><Comparison current={row.values[0]} previous={row.values[2]} unit={row.unit}/> mot samma period i fjol</span>}
     {row.note&&<small>{row.note}</small>}
    </article>;
   })}
  </div>
  {sortergardRevenue.length>0&&<section aria-label="Sortergårdens intäkter">
   <h3>Sortergårdens intäkter</h3>
   <p>Externa uppdrag omfattar extern krossning samt lastning och lossning med hjullastare åt externa kunder. Andelen avser Sortergårdens intäkter i urvalet.</p>
   {table('Sortergårdens intäkter',sortergardRevenue)}
  </section>}
  <KpiManagementCharts query={reportQuery} report={report} comparison={headlineRows} allowUtilization={activeOperating.includes('vehicle_utilization')}/>
  <div className={styles.meetingDetails}>
   <section aria-label="Utveckling hittills i år"><h3>Utveckling hittills i år</h3>
    <dl>{headlineRows.filter(row=>row.label!=='Kostnader').map(row=>{
     return <div key={row.label}><dt>{row.label}</dt><dd>{row.values[1]==null?'–':monthlyValue(row.values[1],row.unit)}
      {row.values[1]!=null&&row.values[3]!=null&&<small><Comparison current={row.values[1]} previous={row.values[3]} unit={row.unit}/> mot föregående år</small>}</dd></div>;
    })}</dl>
   </section>
   <section aria-label="Avvikelser i vald period"><h3>Avvikelser</h3>
    {accountingDeviations.length>0?<dl>{accountingDeviations.map(({label,value,base})=><div key={label}><dt>{label}</dt><dd>{base!=null?<Comparison current={base+value!} previous={base} unit="kr"/>:numberFormat.format(value!)+' kr'}</dd></div>)}</dl>:<p>{accounting?.label}</p>}
   </section>
  </div>
  {(coverage||comparing||comparisonMissing||partialMetrics.length>0||(utilization!=null&&utilization>100)||report.reconciliation?.status==='needs_review'||Object.keys(detailFilters).length>0)&&<ul className={styles.briefNotes}>
   {coverage&&<li>{coverage}</li>}
   {partialMetrics.length>0&&<li>Ofullständigt underlag för {partialMetrics.map(metric=>qualityLabels[metric.key]).join(', ')}.</li>}
   {utilization!=null&&utilization>100&&<li>Rapporterad fordonstid överstiger beräknad vardagskapacitet. Kontrollera kapacitetsunderlaget.</li>}
   {comparing&&<li role="status">Hämtar jämförelse med föregående år…</li>}
   {comparisonMissing&&<li>Jämförelseunderlag för föregående år saknas.</li>}
   {report.reconciliation?.status==='needs_review'&&<li>Intäkter och resultat är preliminära medan Workify stäms av.</li>}
   {Object.keys(detailFilters).length>0&&<li>Visar ett filtrerat urval inom avdelningen.</li>}
  </ul>}
 </section>;
 return <section aria-busy={busy}>
 {!presenting&&<>{periodForm}<details className={styles.metricSettings}><summary>Välj driftmått för {center.split(',').map(centerName).join(' + ')}</summary><div>{operatingMetrics.map(metric=><label key={metric.key}><input type="checkbox" checked={activeOperating.includes(metric.key)} onChange={event=>changeOperating(metric.key,event.currentTarget.checked)}/>{metric.label}</label>)}</div></details>{status}{brief}</>}
 <div className={styles.actions}>
  <button type="button" className="primary" onClick={()=>{dialog.current?.showModal();setPresenting(true);}}>Presentera</button>
  <button type="button" className="secondary" aria-expanded={showDetails} onClick={()=>setShowDetails(value=>!value)}>{showDetails?'Dölj detaljrapport':'Visa detaljrapport'}</button>
 </div>
 <dialog ref={dialog} className={styles.presentation} aria-labelledby="management-presentation" onClose={()=>setPresenting(false)}>
  <div className={styles.presentationHeader}><h2 id="management-presentation">Ledningsrapport</h2><button type="button" className="secondary" onClick={()=>dialog.current?.close()}>Avsluta presentation</button></div>
  {presenting&&<>{periodForm}{status}{brief}</>}
 </dialog>
 {showDetails&&<>
 <div className={styles.actions}><button className="secondary" disabled={!report||busy||exporting} onClick={()=>download('pdf')}>Hämta lednings-PDF</button><button className="secondary" disabled={!report||busy||exporting} onClick={()=>download('xlsx')}>Hämta Excel med underlag</button><button className="secondary" onClick={()=>{cache.current.delete(reportQuery);setRetry(v=>v+1);}}>Hämta underlag igen</button></div>
 {!!Object.keys(detailFilters).length&&<p role="status">Rapporten begränsas av tidigare val: {Object.keys(detailFilters).map(k=>({group:'verksamhetsgrupp',unit:'enhet',vehicle:'fordon',project:'projekt'}[k])).join(', ')}. <button className="secondary" onClick={()=>{setDetailFilters({});const p=new URLSearchParams(window.location.search);for(const k of ['group','unit','vehicle','project'])p.delete(k);window.history.replaceState(null,'','/kpi/manadsrapport?'+p);}}>Visa hela avdelningen</button></p>}

 {report&&<>
 <section className={styles.overview} aria-labelledby="monthly-overview">
  <header className={styles.overviewHeader}>
   <div><h2 id="monthly-overview">Operativt utfall</h2><p>{report.period.from} – {report.period.to}</p></div>
   {report.synced_at&&<small>KPI-underlag {new Date(report.synced_at).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short',timeStyle:'short'})}</small>}
  </header>
  {table('Operativt utfall',overview)}
  <p className={styles.context}>Hittills i år gäller {report.period.ytd_from} – {report.period.to}. Intern debitering ingår i registrerade intäkter.</p>
 </section>
 <section className={styles.review} aria-labelledby="monthly-review">
  <h2 id="monthly-review">Avstämning och datatäckning</h2>
  <div className={styles.reviewGrid}>
   <div><strong>Vald period</strong><span data-tone={accounting?.tone}>{accounting?.label}</span>
    {monthlyCoverageNote(report.month)&&<p>{monthlyCoverageNote(report.month)}</p>}</div>
   <div><strong>Hittills i år</strong><span data-tone={yearAccounting?.tone}>{yearAccounting?.label}</span>
    {monthlyCoverageNote(report.ytd)&&<p>{monthlyCoverageNote(report.ytd)}</p>}</div>
  </div>
  {report.month.accounting_basis?.reference_file&&<p>Jämförelsefil för vald period: {report.month.accounting_basis.reference_file}.</p>}
  {report.reconciliation?.status==='needs_review'&&<p><strong>Workify behöver granskas.</strong> Intäkt och resultat är preliminära. {center.split(',').map(code=>
   <Link key={code} prefetch={false} href={'/kpi/workify-avstamning?'+new URLSearchParams({from:report.period.from,to:report.period.to,cost_center:code})}>Visa KST {code} </Link>
  )}</p>}
  {comparing?<p role="status">Hämtar jämförelse med föregående år…</p>:comparisonMissing&&<p>Underlag för föregående år kunde inte hämtas.</p>}
 </section>
 <details className="panel"><summary>Detaljer och källunderlag</summary>
 <details className="panel"><summary>Källor bakom intäkter och kostnader – vald period</summary><div className={styles.table}><table><thead><tr><th>Källa</th><th>Typ</th><th>Rader</th><th>Belopp</th></tr></thead><tbody>{report.month.accounting_basis?.sources.map(s=><tr key={s.source+':'+s.kind}><td>{s.source}</td><td>{s.kind==='revenue'?'Intäkt':'Kostnad'}</td><td>{s.rows}</td><td>{monthlyValue(s.amount,'kr')}</td></tr>)}</tbody></table></div><p>Rapportjustering efter grundunderlaget: {monthlyValue(report.month.accounting_basis?.report_cost_adjustment,'kr')}. Den omfattar bland annat rapportens bränslemodell.</p></details>
 {!!report.month.accounting_basis?.stena_timing?.length&&<section className="panel"><h2>Stena – körd intäkt och betalningsantagande</h2><p>{report.month.accounting_basis.stena_rule}</p><div className={styles.table}><table><thead><tr><th>Körmånad</th><th>Registrerad intäkt</th><th>Antaget fakturadatum</th><th>Antagen betalningsdag</th><th>Faktiska fakturadatum</th></tr></thead><tbody>{report.month.accounting_basis.stena_timing.map(s=><tr key={s.delivery_month}><td>{s.delivery_month.slice(0,7)}</td><td>{monthlyValue(s.amount,'kr')}</td><td>{s.invoice_date_assumed}</td><td>{s.payment_date_assumed}</td><td>{s.actual_invoice_date_rows} av {s.rows} rader</td></tr>)}</tbody></table></div><details className="kpi-help"><summary>Om Stenas betalningsantaganden</summary><p>Betalningsdatumet är ett antagande och visar inte att pengarna har kommit in. Körmånad och bokföringsmånad jämförs separat; Stena-intäkterna flyttas inte automatiskt en månad.</p></details></section>}
 {!!report.month.next_time?.workshop_hours_without_cost_reference&&<p role="status">{monthlyValue(report.month.next_time.workshop_hours_without_cost_reference,'h')} verkstadstid saknar kopplad NEXT-verkstadsdebitering i vald månad. {report.month.next_time.workshop_estimated_repair_cost?<>Preliminär reparationskostnad: {monthlyValue(report.month.next_time.workshop_estimated_repair_cost,'kr')}. Schablonen ersätts när verklig debitering finns.</>:'Kostnaden inväntar debiteringsunderlag.'}</p>}
 {monthlyComparisonSections(report).map(section=><section className="panel" key={section.key}><h2>{section.title}</h2>{table(section.title,section.rows)}{section.note&&<p>{section.note}</p>}</section>)}
 <details className="panel"><summary>Definitioner och källunderlag</summary><p>Varje kolumn använder samma kostnadsställe och övriga filter. Vald period följer datumen ovan. YTD börjar den 1 september och slutar på periodens sista datum. Föregående år jämför samma datum, med justering för skottår.</p><p>Arbetad tid samlar TransPA och godkänd NEXT-projekttid efter överlappskontroll på person och dag. Fordonsbeläggning och aggregerade fordonsbelopp per timme omfattar bara fordon med positiva timmar i respektive period. Projekttid utan fordonskoppling ingår i arbetad tid, men inte i fordonsbeläggning. Verkstadstid redovisas separat som Rep.</p>{monthlyReportMetrics(report).map(m=><p key={m.key}><strong>{m.label}:</strong> {m.basis}</p>)}<p>{report.month.next_time?.basis}</p><p>{report.month.fuel_sources?.basis}</p><p>{report.indicators.definition}</p></details>
 <details className="panel"><summary>NEXT-verkstadstid och reparationskostnad – vald månad</summary><p>Debiteringen nedan ingår redan i Service &amp; reparation. Befintlig NEXT-debitering räknas en gång. Godkänd preliminär löneschablon visas separat för tid som saknar debitering och ersätts när verkligt underlag finns.</p><div className={styles.table}><table><thead><tr><th>Projekt</th><th>Verkstadstid</th><th>Befintlig reparationsdebitering</th><th>Preliminär Rep-schablon</th></tr></thead><tbody>{report.month.next_time?.workshop_cost_references.map(r=><tr key={r.month_start+':'+r.project}><td>{r.project_id?<Link prefetch={false} href={'/kpi/projekt?'+new URLSearchParams({from:report.period.from,to:report.period.to,project:r.project_id})}>{r.project}</Link>:r.project}</td><td>{monthlyValue(r.hours,'h')}</td><td>{monthlyValue(r.posted_repair_debit,'kr')}</td><td>{monthlyValue(r.estimated_repair_cost,'kr')}</td></tr>)}</tbody></table></div></details>
 <details className="panel"><summary>Bränsleunderlag – vald månad</summary><div className={styles.table}><table><thead><tr><th>Datum</th><th>Källa</th><th>Fordon</th><th>Produkt / konto</th><th>Liter</th><th>Kostnad</th></tr></thead><tbody>{report.month.fuel_sources?.transactions.map(t=><tr key={t.source+':'+t.id}><td>{t.dt}</td><td>{t.source}</td><td>{t.vehicle??'Ej kopplat'}</td><td>{t.product}</td><td>{monthlyValue(t.liters,'l')}</td><td>{monthlyValue(t.amount,'kr')}</td></tr>)}</tbody></table></div></details>
 <section className="panel"><h2>Ekonomiska enheter</h2><p>Samma enheter och urval som i Enhetsuppföljningen. Öppna en enhet för jämförelsen.</p>{monthlyUnitComparisons(report).map(u=><details key={u.key}><summary>{u.label}</summary>{table(u.label,u.rows)}<Link prefetch={false} href={'/kpi/analys?'+new URLSearchParams({from:report.period.from,to:report.period.to,fiscal_year:String(year),months:String(month),cost_center:center,unit:u.key,level:'transaction'})}>Visa underlag för vald månad →</Link></details>)}</section>
 </details>
 </>}
 <details className="panel"><summary>Läs in bokföringsrapport för avstämning</summary><details className="kpi-help"><summary>Om Excel-avstämningen</summary><p>Ladda upp Excel-exporten med Kontorubrik, Kontogrupp och Innev års utfall TD. Exportens sparade filter bestämmer period och avdelningar. Ackumulerat utfall jämförs från verksamhetsårets början. Kontrolltalen ändrar inte Humlas transaktioner.</p></details><form onSubmit={e=>{e.preventDefault();void uploadReference(new FormData(e.currentTarget));}}><label>Bokföringsexport (.xlsx, högst 3 MB)<input name="file" type="file" accept=".xlsx" required/></label><button className="secondary" type="submit" disabled={exporting}>{exporting?'Arbetar…':'Spara och jämför'}</button></form></details>
 </>}
 </section>;
}
