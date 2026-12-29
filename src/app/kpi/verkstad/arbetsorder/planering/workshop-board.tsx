'use client';
import {useMemo,useState} from 'react';
import {CalendarDays,ChevronDown,CheckCircle2,Search,Wrench} from 'lucide-react';
import {groupWorkshopOrders,matchesWorkshopSearch,workshopLanes,type WorkspaceOrder} from '@/lib/hub/workshop-workspace';
import styles from './workspace.module.css';
const date=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Stockholm'});
const displayDate=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?date.format(new Date(value)):'Ej angivet';

function OrderCard({order}:{order:WorkspaceOrder}){
 return <details className={styles.order}>
  <summary>
   <div className={styles.orderTop}><span>{order.order_number?'AO '+order.order_number:'Arbetsorder'}</span><ChevronDown size={16} aria-hidden="true"/></div>
   <strong className={styles.orderTitle}>{order.title||'Arbete utan titel'}</strong>
   <div className={styles.vehicle}><Wrench size={14} aria-hidden="true"/>{order.vehicle||'Objekt ej angivet'}</div>
   <div className={styles.orderMeta}><CalendarDays size={14} aria-hidden="true"/>{order.completed_at?'Klar '+displayDate(order.completed_at):'Start '+displayDate(order.planned_start)}</div>
   {Boolean(order.linked_fault_count)&&<span className={styles.fault}>{order.linked_fault_count} kopplade felrapporter</span>}
  </summary>
  <div className={styles.detail}>
   <dl><dt>Planerat slut</dt><dd>{displayDate(order.planned_end)}</dd>
    {order.location&&<><dt>Plats</dt><dd>{order.location}</dd></>}
    <dt>Senast uppdaterad i Hub</dt><dd>{displayDate(order.updated_at)}</dd>
   </dl>
   {order.description&&<p>{order.description}</p>}
  </div>
 </details>;
}
export function WorkshopBoard({orders,today}:{orders:WorkspaceOrder[];today:string}){
 const [query,setQuery]=useState('');
 const full=useMemo(()=>groupWorkshopOrders(orders,today),[orders,today]);
 const shown=useMemo(()=>groupWorkshopOrders(orders.filter(o=>matchesWorkshopSearch(o,query)),today),[orders,query,today]);
 const open=workshopLanes.reduce((sum,lane)=>sum+full[lane.id].length,0);
 const lastUpdate=orders.map(o=>o.updated_at).filter((d):d is string=>Boolean(d)).sort().at(-1)??null;
 return <>
  <div className={styles.metrics}>
   <article><span>Öppna arbetsordrar</span><strong>{open}</strong><small>Alla öppna i Hub</small></article>
   <article data-tone="danger"><span>Passerat slutdatum</span><strong>{full.late.length}</strong><small>Behöver följas upp</small></article>
   <article data-tone="blue"><span>Denna vecka</span><strong>{full.week.length}</strong><small>Öppna inom plan</small></article>
   <article data-tone="green"><span>Avslutade</span><strong>{full.done.length}</strong><small>Senaste 30 kalenderdagarna</small></article>
  </div>
  <section className={styles.board} aria-label="Planeringstavla">
   <div className={styles.toolbar}>
    <div><h3>Öppna jobb</h3><p>Planerat datum är inte en bekräftelse på att arbetet har påbörjats.</p></div>
    <label className={styles.search}><Search size={18}/><input aria-label="Sök arbetsordrar" placeholder="Sök fordon, order, arbete…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
   </div>
   <div className={styles.lanes}>
    {workshopLanes.map(lane=><section className={styles.lane} data-lane={lane.id} key={lane.id}>
     <div className={styles.laneHead}><div><h4>{lane.label}</h4><small>{lane.note}</small></div><b aria-label={shown[lane.id].length+' jobb'}>{shown[lane.id].length}</b></div>
     <div className={styles.cards}>{shown[lane.id].length?shown[lane.id].map(order=><OrderCard key={order.id} order={order}/>):<p className={styles.empty}>{query?'Inga träffar':'Inga jobb i gruppen'}</p>}</div>
    </section>)}
   </div>
   <p className={styles.source}>Fordonskontrollens importerade arbetsordrar i Humla Hub · Senaste uppdaterade order i urvalet: {displayDate(lastUpdate)} · Läs- och planeringsöversikt</p>
  </section>
  <details className={styles.closed} open={Boolean(query)||undefined}>
   <summary><CheckCircle2 size={20}/><span>Avslutade jobb · senaste 30 dagarna</span><b>{shown.done.length}</b><ChevronDown size={18}/></summary>
   <div className={styles.closedGrid}>{shown.done.length?shown.done.map(order=><OrderCard key={order.id} order={order}/>):<p className={styles.empty}>Inga avslutade jobb i urvalet.</p>}</div>
  </details>
 </>;
}
