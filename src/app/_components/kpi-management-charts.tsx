'use client';
import {useEffect,useState} from 'react';
import {monthlyValue,type MonthlyComparisonRow,type MonthlyTransportReport} from '@/lib/kpi/monthly-report';
import styles from './kpi-monthly-report.module.css';

type TrendKey='result'|'revenue'|'cost'|'utilization';
type TrendPoint=Record<TrendKey,number|null>&{from:string;to:string;resultPartial:boolean;unavailable:boolean};
const trendLabels:Record<TrendKey,string>={result:'Resultat',revenue:'Intäkter',cost:'Kostnader',utilization:'Beläggning'};
const selectedColor='#19735c';
const priorColor='#8495a7';
const compact=new Intl.NumberFormat('sv-SE',{notation:'compact',maximumFractionDigits:1});
const monthLabel=new Intl.DateTimeFormat('sv-SE',{month:'short',year:'2-digit',timeZone:'UTC'});
const shortMonth=(value:string)=>monthLabel.format(new Date(value+'T00:00:00Z'));

function scale(values:(number|null|undefined)[],top:number,bottom:number){
 const finite=values.filter((value):value is number=>typeof value==='number'&&Number.isFinite(value));
 const min=Math.min(0,...finite);
 const max=Math.max(0,...finite);
 const extent=max-min||1;
 return (value:number)=>bottom-(value-min)/extent*(bottom-top);
}

function PeriodBars({rows}:{rows:MonthlyComparisonRow[]}){
 const y=scale(rows.flatMap(row=>[row.values[0],row.values[2]]),16,112);
 return <figure className={styles.managementChart}>
  <h3>Ekonomi i vald period</h3>
  <div className={styles.chartLegend}>
   <span><i style={{background:selectedColor}}/>Vald period</span>
   <span><i style={{background:priorColor}}/>Samma period i fjol</span>
  </div>
  <svg className={styles.chartSvg} viewBox="0 0 360 142" role="img" aria-label="Stapeldiagram över intäkter, kostnader och resultat i vald period och samma period föregående år">
   <line x1="12" x2="348" y1={y(0)} y2={y(0)} stroke="#b1c0c6"/>
   {rows.map((row,index)=>{
    const x=65+index*115;
    return <g key={row.label}>
     {[row.values[0],row.values[2]].map((value,year)=>{
      const left=x-30+35*year;
      return value==null?<text key={year} x={left+13} y={y(0)-5} fontSize="11" textAnchor="middle" fill="#465968">–</text>:
       <g key={year}>
        <rect x={left} y={Math.min(y(value),y(0))} width="25" height={Math.max(1,Math.abs(y(value)-y(0)))} rx="2" fill={year===0?selectedColor:priorColor}>
         <title>{row.label} · {year===0?'vald period':'i fjol'} · {monthlyValue(value,'kr')}</title>
        </rect>
        <text x={left+12.5} y={value<0?Math.min(126,y(value)+10):Math.min(y(value),y(0))-4} fontSize="9" textAnchor="middle" fill="#263e4d">{compact.format(value)}</text>
       </g>;
     })}
     <text x={x} y="138" fontSize="11" textAnchor="middle" fill="#263e4d">{row.label==='Operativt resultat'?'Resultat':row.label}</text>
    </g>;
   })}
  </svg>
 </figure>;
}

function MonthTrend({points,metric}:{points:TrendPoint[];metric:TrendKey}){
 const unit=metric==='utilization'?'%':'kr';
 const positions=points.map((point,index)=>({point,x:53+index*67}));
 const y=scale(points.map(point=>point[metric]),13,104);
 return <>
  <svg className={styles.chartSvg} viewBox="0 0 418 132" role="img" aria-label={trendLabels[metric]+' per månad'}>
   <line x1="20" x2="406" y1={y(0)} y2={y(0)} stroke="#b1c0c6"/>
   <text x="17" y={y(0)+3} fontSize="9" textAnchor="end" fill="#465968">0</text>
   {positions.map(({point,x},index)=>{
    const previous=positions[index-1],value=point[metric],prior=previous?.point[metric];
    return <g key={point.from}>
     {value!=null&&prior!=null&&<line x1={previous.x} y1={y(prior)} x2={x} y2={y(value)} stroke={selectedColor} strokeWidth="2.5"/>}
     {value!=null&&<>
      <circle cx={x} cy={y(value)} r="4" fill={selectedColor}><title>{point.from} – {point.to} · {monthlyValue(value,unit)}</title></circle>
      <text x={x} y={Math.min(y(value)-7,112)} fontSize="9" textAnchor="middle" fill="#263e4d">{compact.format(value)}{unit==='%'?' %':''}</text>
     </>}
     <text x={x} y="126" fontSize="9" textAnchor="middle" fill="#263e4d">{shortMonth(point.from)}</text>
    </g>;
   })}
  </svg>
  <details><summary>Visa månadsvärden</summary><table><thead><tr><th>Period</th><th>{trendLabels[metric]}</th></tr></thead><tbody>
   {points.map(point=><tr key={point.from}><td>{point.from} – {point.to}</td><td>{monthlyValue(point[metric],unit)}</td></tr>)}
  </tbody></table></details>
 </>;
}

export function KpiManagementCharts({query,report,comparison,allowUtilization=true}:{query:string;report:MonthlyTransportReport;comparison:MonthlyComparisonRow[];allowUtilization?:boolean}){
 const [selectedMetric,setMetric]=useState<TrendKey>('result');
 const metric=!allowUtilization&&selectedMetric==='utilization'?'result':selectedMetric;
 const trendMetrics:TrendKey[]=allowUtilization?['result','revenue','cost','utilization']:['result','revenue','cost'];
 const [trend,setTrend]=useState<{key:string;points?:TrendPoint[];error?:string}|null>(null);
 const [retry,setRetry]=useState(0);
 const params=new URLSearchParams(query);
 params.set('trend','1');
 params.set('generation',report.generation);
 params.set('revision',String(report.correction_revision??''));
 const trendQuery=params.toString();
 const data=trend?.key===trendQuery?trend:null;
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/kpi/monthly-report?'+trendQuery,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(115000)]),cache:'no-store'})
   .then(async response=>{
    const payload=await response.json();
    if(!response.ok)throw Error(payload.error??'Trendunderlaget kunde inte hämtas.');
    if(!controller.signal.aborted)setTrend({key:trendQuery,points:payload.points});
   })
   .catch(error=>{
    if(!controller.signal.aborted)setTrend({key:trendQuery,error:error instanceof Error?error.message:'Trendunderlaget kunde inte hämtas.'});
   });
  return()=>controller.abort();
 },[trendQuery,retry]);

 const points=data?.points??[];
 return <div className={styles.managementCharts}>
  <PeriodBars rows={comparison}/>
  <figure className={styles.managementChart}>
   <div className={styles.chartHeading}><h3>Trend per månad</h3>
    <div className={styles.chartSwitch} aria-label="Trendmått">
     {trendMetrics.map(key=><button key={key} type="button" aria-pressed={metric===key} onClick={()=>setMetric(key)}>{trendLabels[key]}</button>)}
    </div>
   </div>
   <p>Sex månader till valt slutdatum.</p>
   {!data?<p className={styles.chartStatus} role="status">Hämtar trend från Hubben…</p>:
    data.error?<p role="alert">{data.error} <button type="button" className="secondary" onClick={()=>{setTrend(null);setRetry(value=>value+1);}}>Försök igen</button></p>:
    points.some(point=>point[metric]!=null)?<MonthTrend points={points} metric={metric}/>:<p>Underlag saknas för det här måttet.</p>}
   {metric==='result'&&points.some(point=>point.resultPartial)&&<p>Vissa månadsresultat har ofullständigt underlag.</p>}
   {points.some(point=>point.unavailable)&&<p>Vissa månadsrapporter gick inte att hämta.</p>}
  </figure>
 </div>;
}
