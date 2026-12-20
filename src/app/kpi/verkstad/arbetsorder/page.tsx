import Link from 'next/link';
import {Suspense} from 'react';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {reviewAccess,reviewPage} from '@/lib/hub/review-access';
import {workshopDay,workshopMatchLabels,type MatchStatus,type WorkshopMatch} from '@/lib/hub/workshop-order-match';
import {workshopCenter,workshopOrderReport} from '@/lib/hub/workshop-order-report';
import type {ResourceAccess} from '@/lib/kpi/next-resource-source';
import styles from './workshop-orders.module.css';

export const dynamic='force-dynamic';
export const maxDuration=60;
const path='/kpi/verkstad/arbetsorder';
const today=()=>workshopDay(new Date().toISOString())!;
const isDay=(value:unknown):value is string=>typeof value==='string'&&/^20\d\d-\d\d-\d\d$/.test(value)&&
  Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const dateTime=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Stockholm'});
const date=(v:string|null)=>v?dateTime.format(new Date(v)):'–';
const quantity=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:3});
const withUnit=(value:number|null,unit:string)=>value===null?'–':`${quantity.format(value)} ${unit}`.trim();
const rowsPerPage=40;
const statusKeys=Object.keys(workshopMatchLabels) as MatchStatus[];

export default async function WorkshopOrdersPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const access=await reviewAccess();
  if(!access)return <main className="content">Du saknar behörighet att se verkstadens arbetsorder.</main>;
  const q=await searchParams;
  const now=today();
  const defaultFrom=`${Number(now.slice(0,4))-(now.slice(5,7)<'09'?1:0)}-09-01`;
  const from=q.from??defaultFrom,to=q.to??now;
  const selectedCenter=workshopCenter(typeof q.cost_center==='string'?q.cost_center.slice(0,70):'');
  const status=typeof q.match==='string'&&statusKeys.includes(q.match as MatchStatus)?q.match as MatchStatus:'';
  const page=reviewPage(typeof q.page==='string'?q.page:undefined);
  const valid=isDay(from)&&isDay(to)&&from<=to&&Date.parse(to)-Date.parse(from)<=366*86400000;
  const query=valid?new URLSearchParams({from,to}).toString():'';
  return <KpiDetailShell query={query} title="Arbetsorder" breadcrumb="Humla Dashboard / Verkstad" backLink={false}>
    <div className="content">
      <Suspense fallback={<section className="panel" role="status">Hämtar arbetsordrar och NeXT-underlag…</section>}>
        {valid?<OrderReport access={access} from={from} to={to} selectedCenter={selectedCenter} status={status} page={page}/>:
          <section className="panel"><p role="alert">Välj ett giltigt datumintervall på högst ett år.</p><Link href={path}>Återställ perioden</Link></section>}
      </Suspense>
    </div>
  </KpiDetailShell>;
}

async function OrderReport({access,from,to,selectedCenter,status,page}:{
  access:ResourceAccess;from:string;to:string;selectedCenter:string;status:MatchStatus|'';page:number;
}) {
  const result=await workshopOrderReport(access,from,to).catch((error:unknown)=>{
    console.error('[workshop-orders]',error instanceof Error?error.message:'Unknown error');
    return null;
  });
  const matches=result?.matches??[];
  const centerOf=(row:WorkshopMatch)=>row.evidence.find(e=>e.assigned&&e.kind==='article'&&e.project.center)?.project.center||
    row.project?.center||'Okänt kostnadsställe';
  const centers=[...new Set([...matches.map(centerOf),...(selectedCenter?[selectedCenter]:[])])].sort((a,b)=>a.localeCompare(b,'sv'));
  const scoped=matches.filter(row=>!selectedCenter||centerOf(row)===selectedCenter);
  const completed=scoped.filter(row=>row.order.completed_at!==null);
  const completedWithDeadline=completed.filter(row=>row.order.planned_end!==null);
  const completedOnTime=completedWithDeadline.filter(row=>
    Date.parse(row.order.completed_at!)<=Date.parse(row.order.planned_end!)).length;
  const openOverdue=scoped.filter(({order})=>!order.completed_at&&order.planned_end&&workshopDay(order.planned_end)!<today()).length;
  const completedWithRegisteredTime=completed.filter(row=>row.hours!==null&&row.approval==='approved').length;
  const filtered=scoped.filter(row=>!status||status===row.status).sort((a,b)=>
    (b.order.completed_at??b.order.planned_start??'').localeCompare(a.order.completed_at??a.order.planned_start??'')||
    (a.order.order_number??'').localeCompare(b.order.order_number??''));
  const lastPage=Math.max(0,Math.ceil(filtered.length/rowsPerPage)-1);
  const current=Math.min(page,lastPage);
  const shown=filtered.slice(current*rowsPerPage,(current+1)*rowsPerPage);
  const filters=new URLSearchParams({from,to});
  if(selectedCenter)filters.set('cost_center',selectedCenter);
  if(status)filters.set('match',status);
  const pageHref=(p:number)=>`${path}?${new URLSearchParams({...Object.fromEntries(filters),page:String(p)})}`;
  return <section className="panel">
    <div className="panel-head"><div><h2>Arbetsordrar med NeXT-underlag</h2><p>Registrerad tid hämtas från NeXT. Planeringsfönstret är kalendertid från Fordonskontrollen.</p></div>
      <Link href={`/kpi/verkstad?from=${from}&to=${to}`}>Verkstadsekonomi</Link></div>
    <form className="period-form" action={path} method="get">
      <label>Från <input type="date" name="from" defaultValue={from} required/></label>
      <label>Till <input type="date" name="to" defaultValue={to} required/></label>
      <label>Kostnadsställe <select name="cost_center" defaultValue={selectedCenter}>
        <option value="">Alla kostnadsställen</option>
        {centers.map(center=><option key={center}>{center}</option>)}
      </select></label>
      <label>Matchning <select name="match" defaultValue={status}>
        <option value="">Alla bedömningar</option>
        {statusKeys.map(key=><option key={key} value={key}>{workshopMatchLabels[key]}</option>)}
      </select></label>
      <button className="primary">Visa</button>
    </form>
    {!result?<p role="alert">Arbetsordrarna kunde inte läsas för perioden. Försök igen.</p>:<>
      {result.warnings.map(warning=><p role="status" key={warning}>{warning}</p>)}
      <div className="mini-kpi-grid">
        <div><span>Avslutade i vald period</span><strong>{completed.length}</strong></div>
        <div><span>Klart inom planerat slutfönster</span><strong>{completedWithDeadline.length?completedOnTime+' av '+completedWithDeadline.length:'–'}</strong></div>
        <div><span>Öppna med passerat planerat slutdatum</span><strong>{openOverdue}</strong></div>
        <div><span>Avslutade med godkänd matchad tid</span><strong>{completed.length?completedWithRegisteredTime+' av '+completed.length:'–'}</strong></div>
      </div>
      <p>Öppna jobb bedöms mot dagens datum inom det valda urvalet. Planerat slutfönster är en indikator på planhållning och säger inget om faktisk stilleståndstid.</p>
      <div className={styles.summary}>
        <span><strong>{scoped.length}</strong> arbetsordrar</span>
        <span><strong>{scoped.filter(row=>row.status==='strong').length}</strong> starka träffar</span>
        <span><strong>{scoped.filter(row=>row.status==='likely').length}</strong> troliga träffar</span>
        <span><strong>{scoped.filter(row=>row.status==='review').length}</strong> att granska</span>
      </div>
      {result.coverage.length>0&&<details className={styles.coverage}><summary>Senaste artikelrad för matchade NeXT-projekt</summary>
        <ul>{result.coverage.map(([center,day])=><li key={center}>{center} · {day}</li>)}</ul>
      </details>}
      {shown.length===0?<p>Inga arbetsordrar i valt urval.</p>:<>
        <div className="table-wrap">
          <table className={styles.orders}>
            <thead><tr>{['Arbetsorder','Maskin eller fordon','Kostnadsställe','Planerat','Avslutad','Registrerad tid','NeXT-underlag'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{shown.map(row=><OrderRow key={row.order.id} row={row} center={centerOf(row)}/>)}</tbody>
          </table>
        </div>
        <nav className={styles.pages} aria-label="Sidor med arbetsordrar">
          {current>0&&<Link prefetch={false} href={pageHref(current-1)}>← Föregående</Link>}
          <span>{current*rowsPerPage+1}–{current*rowsPerPage+shown.length} av {filtered.length}</span>
          {current<lastPage&&<Link prefetch={false} href={pageHref(current+1)}>Nästa →</Link>}
        </nav>
      </>}
      <p className={styles.note}>Träffarna bygger på projekt, datum och arbetsbeskrivning. En artikel och en tidrapport kan styrka samma arbete. Osäkra timmar visas i underlaget.</p>
    </>}
  </section>;
}

function OrderRow({row,center}:{row:WorkshopMatch;center:string}) {
  const {order,project}=row;
  return <tr>
    <th scope="row"><strong>{order.order_number||'–'}</strong><small>{order.title}</small></th>
    <td>{order.vehicle||'–'}{project&&<small>NeXT {project.number}</small>}</td>
    <td>{center}</td>
    <td>{date(order.planned_start)}{order.planned_end&&<small>Till {date(order.planned_end)}</small>}
      {order.planned_window_hours!==null&&<small>{withUnit(order.planned_window_hours,'tim')} planerat</small>}</td>
    <td>{date(order.completed_at)}{order.linked_fault_count>0&&<small>{order.linked_fault_count} felrapporter</small>}</td>
    <td><strong>{withUnit(row.hours,'tim')}</strong>
      {row.approval==='pending'&&<small>Ej godkänd tid finns</small>}
      {row.approval==='approved'&&<small>Godkänd i NeXT</small>}</td>
    <td className={styles.evidenceCell}>
      {row.evidence.length>0?<details>
        <summary><span className={styles.badge} data-status={row.status}>{workshopMatchLabels[row.status]}</span> <small>{row.evidence.length} rader</small></summary>
        <ul className={styles.evidence}>{row.evidence.map(item=><li key={item.id}>
          <div><strong>{item.text}</strong> · {withUnit(item.quantity,item.unit)}</div>
          <div>{item.day} · NeXT {item.project.number}, AO {item.nextOrder||'–'} · {item.kind==='time'?'Tidrapport':'Artikel'}</div>
          <div>{item.source}, {item.reference}</div>
          <div>{item.reason}{item.approved===false?' · Ej godkänd':''}</div>
        </li>)}</ul>
      </details>:<span className={styles.badge} data-status={row.status}>{workshopMatchLabels[row.status]}</span>}
    </td>
  </tr>;
}
