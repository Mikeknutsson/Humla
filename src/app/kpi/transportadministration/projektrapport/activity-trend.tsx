'use client';

import {useState} from 'react';
import styles from './report.module.css';

export type ActivityTrendSeries={
 key:string;
 unit:string;
 label:string;
 weeks:Map<string,number>;
};

const calendar=new Intl.DateTimeFormat('sv-SE',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const quantity=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2});
const date=(week:string)=>calendar.format(new Date(week+'T00:00:00Z'));

export function ActivityTrend({series,title}:{series:ActivityTrendSeries[];title:string}) {
 const [selected,setSelected]=useState(series[0].key);
 const current=series.find(item=>item.key===selected)??series[0];
 return <div className={styles.activityTrend}>
  <div className={styles.blockHeader}>
   <div><h3>Utveckling per vecka</h3><p>{current.label} · {current.unit}</p></div>
   {series.length>1&&<label>Visa <select value={current.key} onChange={event=>setSelected(event.target.value)} aria-label={'Välj mått för '+title}>
    {series.map(item=><option key={item.key} value={item.key}>{item.label} · {item.unit}</option>)}
   </select></label>}
  </div>
  <WeeklyCurve key={current.key} series={current} title={title}/>
 </div>;
}

function WeeklyCurve({series,title}:{series:ActivityTrendSeries;title:string}) {
 const points=[...series.weeks].sort(([a],[b])=>a.localeCompare(b));
 const [selected,setSelected]=useState(points.length-1);
 const [week,amount]=points[selected];
 const values=points.map(([,value])=>value);
 const low=Math.min(0,...values),high=Math.max(0,...values);
 const start=Date.parse(points[0][0]),end=Date.parse(points[points.length-1][0]);
 const x=(value:string)=>44+(Date.parse(value)-start)/Math.max(end-start,1)*704;
 const y=(value:number)=>85-(value-low)/Math.max(high-low,1)*69;
 const curve=points.map(([value,total])=>x(value)+','+y(total)).join(' ');
 return <>
  <svg className={styles.activityCurve} viewBox="0 0 760 104" role="img" aria-label={title+' per vecka, '+series.unit}
   onPointerMove={event=>{
    const bounds=event.currentTarget.getBoundingClientRect();
    const position=(event.clientX-bounds.left)/bounds.width*760;
    const nearest=points.reduce((best,[value],index)=>Math.abs(x(value)-position)<Math.abs(x(points[best][0])-position)?index:best,0);
    setSelected(nearest);
   }}>
   <line x1="44" x2="748" y1={y(0)} y2={y(0)} stroke="#9aa9b8" strokeDasharray="3 4"/>
   <text x="38" y={y(0)+4} textAnchor="end">0</text>
   {high>0&&<text x="38" y={y(high)+4} textAnchor="end">{new Intl.NumberFormat('sv-SE',{notation:'compact'}).format(high)}</text>}
   <polyline points={curve} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>
   <circle cx={x(week)} cy={y(amount)} r="5" fill="currentColor" stroke="white" strokeWidth="2"/>
   <text x="44" y="101">{date(points[0][0])}</text>
   {points.length>1&&<text x="748" y="101" textAnchor="end">{date(points[points.length-1][0])}</text>}
  </svg>
  <div className={styles.activityReadout}>Veckan från {date(week)} <strong>{quantity.format(amount)} {series.unit}</strong></div>
  {points.length>1&&<input type="range" min="0" max={points.length-1} value={selected}
   onChange={event=>setSelected(Number(event.target.value))}
   aria-label={'Följ '+title.toLocaleLowerCase('sv-SE')+' vecka för vecka'}
   aria-valuetext={date(week)+' · '+quantity.format(amount)+' '+series.unit}/>}
 </>;
}
