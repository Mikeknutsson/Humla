'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {managementPeriod,managementPreset,managementRange,type ManagementPeriod} from '@/lib/kpi/management-period';
import {fiscalMonths,monthLabels,stockholmToday} from '@/lib/kpi/period';
import {monthlyChange,monthlyValue} from '@/lib/kpi/monthly-report';
import styles from './kpi-monthly-report.module.css';

type CompanyRow={period:'current'|'previous';code:string;rows:number;revenue:number;cost:number;result:number;margin:number|null};
type CompanyReport={from:string;to:string;syncedAt:string;rows:CompanyRow[]};
const centers:Record<string,string>={
 '10':'Entreprenad','20':'Sortergården','30':'Transport','40':'Verkstad','50':'Fastigheter',
 '60':'Skåne','70':'Maskin','90':'Övrigt',unclassified:'Ej klassificerat',
};
const yearPresets=[['month','Månad'],['q1','Kvartal 1 · sep–nov'],['q2','Kvartal 2 · dec–feb'],
 ['q3','Kvartal 3 · mar–maj'],['q4','Kvartal 4 · jun–aug'],['ytd','Hittills i år'],
 ['year','Hela verksamhetsåret'],['custom','Eget datumintervall']];
const amount=(value:number|null|undefined,unit='kr')=>value==null?'–':monthlyValue(value,unit);

export function KpiCompanyReport({query}:{query:string}){
 const today=stockholmToday(),thisYear=today.year-(today.month<9?1:0);
 const [period,setPeriod]=useState<ManagementPeriod>(()=>{
  try{return managementPeriod(new URLSearchParams(query));}
  catch{return managementPreset('month',thisYear,today.month);}
 });
 const [year,setYear]=useState(period.fiscalYear);
 const [month,setMonth]=useState(period.month);
 const [preset,setPreset]=useState(new URLSearchParams(query).has('report_from')?'custom':'month');
 const [inputError,setInputError]=useState('');
 const [loaded,setLoaded]=useState<{key:string;report?:CompanyReport;error?:string}|null>(null);
 const [retry,setRetry]=useState(0);
 const key=new URLSearchParams({company:'1',report_from:period.from,report_to:period.to}).toString();
 const response=loaded?.key===key?loaded:null;
 const report=response?.report;
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/kpi/monthly-report?'+key,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])})
   .then(async response=>{
    const data=await response.json();
    if(!response.ok)throw Error(data.error??'Bolagsunderlaget kunde inte hämtas.');
    if(!controller.signal.aborted)setLoaded({key,report:data});
   }).catch((error:unknown)=>{
    if(!controller.signal.aborted)setLoaded({key,error:error instanceof Error?error.message:'Bolagsunderlaget kunde inte hämtas.'});
   });
  return()=>controller.abort();
 },[key,retry]);

 const total=report?.rows.find(row=>row.code==='total'&&row.period==='current');
 const previous=new Map(report?.rows.filter(row=>row.period==='previous').map(row=>[row.code,row]));
 const current=new Map(report?.rows.filter(row=>row.period==='current'&&row.code!=='total').map(row=>[row.code,row]));
 const codes=[...new Set([...current.keys(),...previous.keys()].filter(code=>code!=='total'))].sort();
 function selectPeriod(form:FormData){
  try{
   const next=preset==='custom'?managementRange(String(form.get('from')),String(form.get('to'))):managementPreset(preset,year,month);
   setPeriod(next);setInputError('');
   window.history.replaceState(null,'','/kpi/manadsrapport?'+new URLSearchParams({vd:'1',report_from:next.from,report_to:next.to}));
  }catch(error){setInputError(error instanceof Error?error.message:'Ogiltig period.');}
 }
 function row(code:string,values:CompanyRow|undefined,label:string){
  const before=previous.get(code);
  const revenueShare=values&&total&&total.revenue>0?values.revenue/total.revenue*100:null;
  const costShare=values&&values.revenue>0?values.cost/values.revenue*100:null;
  const delta=monthlyChange(values?.result,before?.result,'kr');
  const departmentQuery=new URLSearchParams({cost_center:code,report_from:period.from,report_to:period.to});
  const hasDepartmentReport=/^(10|20|30|40|50|60|90)$/.test(code);
  return <tr key={code} data-unclassified={code==='unclassified'}>
   <th scope="row">{hasDepartmentReport?<Link prefetch={false} href={'/kpi/manadsrapport?'+departmentQuery}>{label}</Link>:label}</th>
   <td>{amount(values?.revenue)}{revenueShare!=null&&<small>{amount(revenueShare,'%')} av rapporterade intäkter</small>}</td>
   <td>{amount(values?.cost)}{costShare!=null&&<small>{amount(costShare,'%')} av avdelningens intäkt</small>}</td>
   <td>{amount(values?.result)}{values?.margin!=null&&<small>{amount(values.margin,'%')} marginal</small>}</td>
   <td>{delta?delta.amount:'–'}{delta?.percent&&<small>{delta.percent}</small>}</td>
  </tr>;
 }

 return <section className={styles.brief} aria-label="VD-översikt" aria-busy={!response}>
  <header className={styles.briefHeader}><div><h2>VD-översikt</h2><p>{period.from} – {period.to}</p></div></header>
  <form className={styles.toolbar} onSubmit={event=>{event.preventDefault();selectPeriod(new FormData(event.currentTarget));}}>
   <label>Verksamhetsår<select value={year} onChange={event=>setYear(Number(event.target.value))}>
    {[...new Set([year,...Array.from({length:7},(_,i)=>thisYear-i)])].sort((a,b)=>b-a).map(value=><option key={value} value={value}>{value}/{value+1}</option>)}
   </select></label>
   <label>Period<select value={preset} onChange={event=>setPreset(event.target.value)}>{yearPresets.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   {preset==='month'&&<label>Månad<select value={month} onChange={event=>setMonth(Number(event.target.value))}>{fiscalMonths.map((value,i)=><option key={value} value={value}>{monthLabels[i]}</option>)}</select></label>}
   {preset==='custom'&&<><label>Från<input type="date" name="from" defaultValue={period.from} required/></label><label>Till<input type="date" name="to" defaultValue={period.to} required/></label></>}
   <button type="submit" className="primary">Visa period</button>
  </form>
  {inputError&&<p role="alert">{inputError}</p>}
  {response?.error&&<p role="alert">{response.error} <button type="button" className="secondary" onClick={()=>{setLoaded(null);setRetry(value=>value+1);}}>Försök igen</button></p>}
  {!response&&<p role="status">Hämtar bolagets underlag…</p>}
  {report&&<>
   <p className={styles.notice}>Operativt underlag från Humla före eliminering av interna affärer. Ej klassificerade belopp ingår. Bokförd bolagstotal kräver en avstämd resultatrapport.</p>
   <div className={styles.headlines}>
    {[['Intäkter','revenue'],['Kostnader','cost'],['Operativt resultat','result']].map(([label,field])=>{
     const metric=field as 'revenue'|'cost'|'result';
     const delta=monthlyChange(total?.[metric],previous.get('total')?.[metric],'kr');
     return <article className={styles.headline} key={field}><h3>{label}</h3><strong>{amount(total?.[metric])}</strong>
      {delta&&<span>{delta.amount}{delta.percent&&' ('+delta.percent+')'} mot samma period i fjol</span>}
     </article>;
    })}
   </div>
   {codes.length>0&&<div className={styles.table+' '+styles.companyTable}><table aria-label="Utfall per kostnadsställe">
    <thead><tr><th>Avdelning</th><th>Intäkter och andel</th><th>Kostnader och andel</th><th>Resultat och marginal</th><th>Resultat mot i fjol</th></tr></thead>
    <tbody>{codes.map(code=>row(code,current.get(code),centers[code]??'KST '+code))}</tbody>
    <tfoot>{row('total',total,'Hela rapportunderlaget')}</tfoot>
   </table></div>}
   {report.syncedAt&&<p className={styles.companyFooter}>Underlaget publicerades {new Date(report.syncedAt).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short',timeStyle:'short'})}.</p>}
  </>}
 </section>;
}
