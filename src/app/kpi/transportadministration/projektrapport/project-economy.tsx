'use client';

import {use} from 'react';
import {ForemanResultTrend} from '@/app/_components/foreman-result-trend';
import {KpiMarginGauge} from '@/app/_components/kpi-margin-gauge';
import type {ForemanTrendPoint} from '@/lib/kpi/foreman-trend';
import styles from './report.module.css';

export type ProjectScope='all'|'contract'|'variation'|'unknown';
type Billing={
 invoiced:number|null;balance:number|null;draft:number|null;
 invoice_rows:number;booked_rows:number;draft_rows:number;
};
export type ProjectEconomyData={
 from:string;
 to:string;
 trends:Partial<Record<ProjectScope,ForemanTrendPoint[]>>;
 billing?:Partial<Record<ProjectScope,Billing>>;
 error?:string;
};

const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:0});
const percent=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:1});

export function ProjectEconomy({data,scope,label}:{
 data:Promise<ProjectEconomyData>;scope:ProjectScope;label:string;
}) {
 const {from,to,trends,billing,error}=use(data);
 const invoices=billing?.[scope];
 const points=trends[scope]??[];
 const latest=points.at(-1);
 return <>
  <section className="panel" aria-labelledby="project-economy-title">
   <div className={styles.blockHeader}>
    <div><h2 id="project-economy-title">Projektets ekonomi</h2><p>{label} · {from} – {to} · exkl. moms</p></div>
   </div>
   {error?<p role="status">{error}</p>:latest?<div className={styles.economyBalance} data-negative={latest.result<0}>
    <div className={styles.economyMetrics}>
     {[
      {label:'Intäkter',value:money.format(latest.revenue),tone:'revenue'},
      {label:'Kostnader',value:money.format(latest.cost),tone:'cost'},
      {label:'Resultat',value:money.format(latest.result),tone:'result'},
      {label:'Marginal',value:latest.margin_percent===null?'—':percent.format(latest.margin_percent)+' %',tone:'margin'},
     ].map(metric=><div key={metric.tone} data-tone={metric.tone}><small>{metric.label}</small><strong>{metric.value}</strong></div>)}
    </div>
    <div className={styles.economyGauge}><KpiMarginGauge label={'Balans · '+label} margin={latest.margin_percent} target={null} balance/></div>
   </div>:<p>Inga ekonomiposter finns för {label.toLocaleLowerCase('sv-SE')} i perioden.</p>}
   {!error&&<div className={styles.billingMetrics}>
    <div><small>Fakturerat</small><strong>{invoices?.invoiced==null?'—':money.format(invoices.invoiced)}</strong>
     {invoices?.invoiced==null?<p>Fakturaunderlag saknas i perioden.</p>:<p>{invoices.invoice_rows>0?'Fakturaexport från NeXT':''}{invoices.invoice_rows>0&&invoices.booked_rows>0?' och ':''}{invoices.booked_rows>0?'Bokförda NeXT-fakturor':''}</p>}
    </div>
    <div data-billing={invoices?.balance==null?'unknown':invoices.balance<0?'negative':invoices.balance>0?'positive':'even'}>
     <small>Faktureringsbalans</small><strong>{invoices?.balance==null?'—':(invoices.balance>0?'+':'')+money.format(invoices.balance)}</strong>
     <p>{invoices?.balance==null?'Visas när fakturering och kostnader finns i urvalet.':invoices.balance>0?'Faktureringen ligger före kostnaderna':invoices.balance<0?'Kostnaderna ligger före faktureringen':'I balans mot kostnaderna'}</p>
    </div>
    {invoices?.draft!=null&&<div><small>Importerade fakturautkast</small><strong>{money.format(invoices.draft)}</strong><p>{invoices.draft_rows} underlag · senast importerad status, alla datum</p></div>}
   </div>}
   {latest&&<p className={styles.note}>
    {scope==='all'?'Samma ekonomiska underlag som i projektuppföljningen.':'Uppdelningen följer AO/ÄTA i NeXT:s bokföring.'}
    {' '}Poster utan koppling ingår i hela projektets ekonomi.
    {latest.margin_percent===null&&' Marginal visas när urvalet har positiv intäkt.'}
    {' '}Faktureringsbalansen jämför fakturerat med kostnader i samma period.
   </p>}
  </section>
  {latest&&<ForemanResultTrend key={scope+from+to} projectScope={label}
   trend={{from,to,points,latest,generation:'',area_target_margin_percent:null}}/>}
 </>;
}
