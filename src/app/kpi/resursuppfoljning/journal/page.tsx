import Link from 'next/link';
import {reviewAccess} from '@/lib/hub/review-access';
import {nextResourceBatches} from '@/lib/kpi/next-resource-source';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {backfillResourceJournal} from './actions';
export const dynamic='force-dynamic';
const fmt=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2});
const n=(x:number|null)=>x===null?'–':fmt.format(x);
type Group={center:string;cost_center:string;rows:number;revenue:number|null;cost:number|null;hours:number|null;missing_values:number};
type Row={sheet:string;source_row:number;center:string;cost_center:string|null;project:string;work_order:string;code:string;article:string;account:string;unit:string;performed_on:string|null;quantity:number|null;value:number|null;actual_cost:number|null;price:number|null;cost:number|null};
type Report={expected:number;saved:number;filtered:number;summary:Group[];rows:Row[]};
export default async function ResourceJournal({searchParams}:{searchParams:Promise<{batch?:string;center?:string;page?:string;failure?:string}>}){
 const access=await reviewAccess();
 if(!access||!(await access.db.rpc('hub_has_permission',{p_tenant_id:access.tenantId,p_permission:'kpi.manage'})).data)return <main className="content">Åtkomst saknas.</main>;
 const params=await searchParams;
 const {data:batches,error}=await nextResourceBatches(access);
 const batch=batches?.find(b=>b.id===params.batch)??batches?.[0];
 const page=Math.min(1000,Math.max(0,Math.floor(Number(params.page)||0)));
 const center=params.center??'';
 const report=batch?await access.db.rpc('hub_next_resource_read_v1',{p_tenant:access.tenantId,p_batch:batch.id,p_center:center,p_page:page}):null;
 const r=report?.data as Report|null;
 const href=(p:number)=>'/kpi/resursuppfoljning/journal?'+new URLSearchParams({batch:batch?.id??'',center,page:String(p)});
 return <KpiDetailShell title="NeXT-resursjournal" breadcrumb="Humla Dashboard / Resurser" query="">
 <div className="content"><section className="panel"><div className="panel-head"><h2>Resurser per kostnadsställe</h2><Link href="/kpi/next-artiklar">Artikelregister</Link></div>
 <p>En export i taget. Överlappande exporter summeras inte. Beloppen är NeXT:s utförda värden, inte nya bokföringsposter.</p>
 <form method="get" className="actions"><label>Export <select name="batch" defaultValue={batch?.id}>{batches?.map(b=><option key={b.id} value={b.id}>{b.file_name} · {b.period_start} – {b.period_end}</option>)}</select></label><label>Kostnadsställe <select name="center" defaultValue={center}><option value="">Alla</option>{['10','20','30','40','50','60','70','90','Ej mappat'].map(c=><option key={c}>{c}</option>)}</select></label><button>Visa</button></form>
 {error||report?.error?<p role="alert">Resursjournalen kunde inte hämtas.</p>:!r?<p>Ingen tidigare import hittades.</p>:<>
 <p><strong>{fmt.format(r.saved)} / {fmt.format(r.expected)}</strong> rader sparade. {r.saved!==r.expected?'Ofullständig journal – summera inte ännu.':'Komplett resursjournal.'}</p>
 {params.failure&&<p role="alert">Inläsningen avbröts. Försök igen; redan sparade rader behålls.</p>}
 {r.saved!==r.expected&&batch&&<form action={backfillResourceJournal}><input type="hidden" name="batch" value={batch.id}/><button>Läs in originalfilen till resursjournalen</button></form>}
 <div className="table-wrap"><table><thead><tr><th>KST</th><th>Kostnadsställe i NeXT</th><th>Rader</th><th>Timmar</th><th>Utf intäkt (kr)</th><th>Utf kostnad (kr)</th><th>Värden saknas</th></tr></thead><tbody>{r.summary.map(g=><tr key={g.cost_center+'|'+g.center}><td>{g.cost_center}</td><td>{g.center||'Saknas'}</td><td>{n(g.rows)}</td><td>{n(g.hours)}</td><td>{n(g.revenue)}</td><td>{n(g.cost)}</td><td>{g.missing_values}</td></tr>)}</tbody></table></div>
 </>}</section>
 {r&&<section className="panel"><h2>Resursrader ({fmt.format(r.filtered)})</h2><div className="table-wrap"><table><thead><tr>{['Datum','KST','Projekt/AO','Kod','Artikel','Konto','Enhet','Utf mängd','Pris/enh','Kostn/enh','Utf intäkt','Utf kostnad'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{r.rows.map(x=><tr key={x.sheet+'|'+x.source_row}><td>{x.performed_on}</td><td>{x.cost_center??'Ej mappat'}</td><td>{x.project} / {x.work_order}</td><td>{x.code||'–'}</td><td>{x.article}</td><td>{x.account}</td><td>{x.unit}</td><td>{n(x.quantity)}</td><td>{n(x.price)}</td><td>{n(x.cost)}</td><td>{n(x.value)}</td><td>{n(x.actual_cost)}</td></tr>)}</tbody></table></div><div className="actions">{page>0&&<Link href={href(page-1)}>Föregående</Link>}<span>Sida {page+1}</span>{(page+1)*100<r.filtered&&<Link href={href(page+1)}>Nästa</Link>}</div></section>}
 </div></KpiDetailShell>;
}
