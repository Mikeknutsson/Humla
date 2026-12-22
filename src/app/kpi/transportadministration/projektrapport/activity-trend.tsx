'use client';

import {useState} from 'react';
import styles from './report.module.css';

export type ActivityTrendSeries={
 key:string;
 unit:string;
 label:string;
 weeks:Map<string,number>;
};
export type ActivityTrendArea={
 key:string;
 title:string;
 series:ActivityTrendSeries[];
};

const colors:Record<string,string>={
 time:'#1d64b5',machines:'#7241b9',transport:'#097782',material:'#985800',waste:'#247543',other:'#9d3e64',
};
const dateFormat=new Intl.DateTimeFormat('sv-SE',{day:'numeric',month:'short',timeZone:'UTC'});
const fullDate=new Intl.DateTimeFormat('sv-SE',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const quantity=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2});
const axis=new Intl.NumberFormat('sv-SE',{notation:'compact',maximumFractionDigits:1});
const weekMs=7*86_400_000;
const date=(week:string)=>new Date(week+'T00:00:00Z');

export function ActivityTrend({areas}:{areas:ActivityTrendArea[]}) {
 const [unit,setUnit]=useState('');
 const units=[...new Set(areas.flatMap(area=>area.series.map(series=>series.unit)))];
 const selectedUnit=units.includes(unit)?unit:'';
 const series=areas.flatMap(area=>{
  const selected=selectedUnit?area.series.find(item=>item.unit===selectedUnit):area.series[0];
  return selected?[{...selected,area:area.title,color:colors[area.key]??colors.other}]:[];
 });
 const relative=!selectedUnit&&new Set(series.map(line=>line.unit)).size>1;
 return <section className="panel" aria-labelledby="project-activity-trend">
  <div className={styles.blockHeader}>
   <div><h2 id="project-activity-trend">Projektets aktivitet över tid</h2>
    <p>{relative?'100 % motsvarar områdets största veckovärde i absoluta tal.':'Registrerad mängd per vecka.'}</p>
   </div>
   {units.length>1&&<label className={styles.trendUnit}>Mått <select value={selectedUnit} onChange={event=>setUnit(event.target.value)} aria-label="Välj mått för projektets aktivitetskurvor">
    <option value="">Alla områden</option>
    {units.map(unit=><option key={unit} value={unit}>{unit}</option>)}
   </select></label>}
  </div>
  <WeeklyCurves key={selectedUnit} series={series} relative={relative}/>
 </section>;
}

type Series=ActivityTrendSeries&{area:string;color:string};

function WeeklyCurves({series,relative}:{series:Series[];relative:boolean}) {
 const weeks=[...new Set(series.flatMap(line=>[...line.weeks.keys()]))].sort();
 const [chosenWeek,setChosenWeek]=useState(weeks.at(-1)!);
 const activeIndex=Math.max(0,weeks.includes(chosenWeek)?weeks.indexOf(chosenWeek):weeks.length-1);
 const week=weeks[activeIndex];
 const lines=series.map(series=>{
  const entries=[...series.weeks].sort(([first],[second])=>first.localeCompare(second));
  const max=Math.max(0,...entries.map(([,value])=>Math.abs(value)))||1;
  const scale=(value:number)=>relative?100*value/max:value;
  return {...series,scale,points:entries.map(([week,value])=>({week,value:scale(value)}))};
 });
 const plotted=lines.flatMap(line=>line.points.map(point=>point.value));
 const low=Math.min(0,...plotted),high=Math.max(0,...plotted);
 const start=date(weeks[0]).getTime(),end=date(weeks.at(-1)!).getTime();
 const x=(value:string)=>start===end?400:58+(date(value).getTime()-start)/(end-start)*716;
 const y=(value:number)=>172-(value-low)/Math.max(high-low,Number.EPSILON)*148;
 const marks=[...new Set([high,0,low])];
 const suffix=relative?' %':series[0].unit?' '+series[0].unit:'';
 return <>
  <svg className={styles.activityCurve} viewBox="0 0 800 198" role="img"
   aria-label={`Veckokurvor för ${lines.map(line=>line.area).join(', ')}`}
   onPointerMove={event=>{
    const bounds=event.currentTarget.getBoundingClientRect();
    const position=(event.clientX-bounds.left)/bounds.width*800;
    const nearest=weeks.reduce((best,value)=>Math.abs(x(value)-position)<Math.abs(x(best)-position)?value:best,weeks[0]);
    setChosenWeek(nearest);
   }}>
   {marks.map(mark=><g key={mark}>
    <line x1="58" x2="774" y1={y(mark)} y2={y(mark)} stroke={mark===0?'#9aa9b8':'#e2e8f0'} strokeDasharray={mark===0?'4 4':undefined}/>
    <text x="50" y={y(mark)+4} textAnchor="end">{axis.format(mark)}{suffix}</text>
   </g>)}
   <line x1={x(week)} x2={x(week)} y1="24" y2="172" stroke="#64748b" strokeDasharray="3 4"/>
   {lines.map(line=>{
    const path=line.points.map((point,index)=>{
     const previous=line.points[index-1];
     const continuous=previous&&date(point.week).getTime()-date(previous.week).getTime()===weekMs;
     return (continuous?'L':'M')+x(point.week)+','+y(point.value);
    }).join(' ');
    const amount=line.weeks.get(week);
    return <g key={line.area} stroke={line.color}>
     <path d={path} fill="none" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round"/>
     {line.points.map(point=><circle key={point.week} cx={x(point.week)} cy={y(point.value)} r="2" fill={line.color} stroke="none"/>)}
     {amount!==undefined&&<circle cx={x(week)} cy={y(line.scale(amount))} r="5" fill={line.color} stroke="white" strokeWidth="2"/>}
    </g>;
   })}
   <text x={x(weeks[0])} y="192" textAnchor={weeks.length===1?'middle':'start'}>{dateFormat.format(date(weeks[0]))}</text>
   {weeks.length>1&&<text x="774" y="192" textAnchor="end">{dateFormat.format(date(weeks.at(-1)!))}</text>}
  </svg>
  <div className={styles.activityReadout}>Veckan från <strong>{fullDate.format(date(week))}</strong></div>
  {weeks.length>1&&<input className={styles.activitySlider} type="range" min="0" max={weeks.length-1} value={activeIndex}
   onChange={event=>setChosenWeek(weeks[Number(event.target.value)])}
   aria-label="Välj vecka för projektets aktivitetskurvor" aria-valuetext={fullDate.format(date(week))}/>}
  <dl className={styles.activityLegend}>{lines.map(line=>{
   const value=line.weeks.get(week);
   return <div key={line.area} style={{borderColor:line.color}}>
    <dt>{line.area}<small>{line.label}</small></dt>
    <dd>{value===undefined?'—':quantity.format(value)+' '+line.unit}</dd>
   </div>;
  })}</dl>
 </>;
}
