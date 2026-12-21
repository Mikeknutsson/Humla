import Link from 'next/link';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {reviewAccess,reviewPage} from '@/lib/hub/review-access';

const labels={
 differences:'Avvikande radvärden',
 order_review:'Order utan tidigare verifierad version',
 same_values:'Samma ekonomiska radvärden',
 exact:'Exakt matchning mot tidigare rad',
} as const;
type Group=keyof typeof labels;
type Row={category:Group;row_number:number;order_no:string|null;amount:number|null;verified_date:string|null;previous_amounts:number[];source_date:string|null;article:string|null;source_status:string|null;registration:string|null;project:string|null;quantity:string|null};
type Report={file_name:string;imported_at:string;verified_export:string|null;received:number|null;inserted:number|null;ignored:number|null;duplicates:number|null;selected_rows:number;totals:{category:Group;rows:number;earlier_invalid:number}[];rows:Row[]};
const count=new Intl.NumberFormat('sv-SE');
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK'});
const date=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Stockholm'});
export const dynamic='force-dynamic';

export default async function WorkifyImportReview({searchParams}:{searchParams:Promise<{batch?:string;group?:string;page?:string}>}){
 const access=await reviewAccess();
 if(!access)return <main className="content"><p>KPI-läsbehörighet krävs.</p></main>;
 const {batch,group,page:pageValue}=await searchParams;
 const validBatch=typeof batch==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(batch);
 const selected=group==='all'||(typeof group==='string'&&Object.hasOwn(labels,group))?group:'differences';
 const page=Math.min(reviewPage(pageValue),1000);
 const {data,error}=validBatch?await access.db.rpc('hub_workify_import_review_v1',{p_tenant:access.tenantId,p_batch:batch,p_group:selected,p_page:page}):{data:null,error:null};
 const report=data as Report|null;
 const href=(group:string,page=0)=>'/kpi/workify-import?'+new URLSearchParams({batch:batch??'',group,page:String(page)});
 return <KpiDetailShell title="Granska Workify-import" breadcrumb="Humla Dashboard / Importhistorik" query="">
  <div className="content">
   <p><Link href="/kpi?view=importhistorik" prefetch={false}>Till importhistoriken</Link></p>
   {error?<section className="panel" role="alert">Importavstämningen kunde inte hämtas. <Link href={href(selected,page)} prefetch={false}>Försök igen</Link></section>:!report?
    <section className="panel">Det finns inget Workify-underlag för den valda importen.</section>:<>
    <section className="panel">
     <h2>{report.file_name}</h2>
     <p>Importerad {date.format(new Date(report.imported_at))}. {report.verified_export?`Verifierat exportdatum ${report.verified_export}.`:'Exporten har inget verifierat källdatum i Humla.'}</p>
     <dl>{([['Mottagna filrader',report.received],['Nya sparade rader',report.inserted],['Dubbletter enligt importen',report.duplicates],['Nollrader',report.ignored]] as const).map(([label,value])=>
      <div key={label}><dt>{label}</dt><dd>{value===null?'–':count.format(value)}</dd></div>)}</dl>
    </section>
    <section className="panel">
     <h2>Rader som hölls tillbaka</h2>
     <p>Jämförelsen visar tidigare sparade Workify-rader. Ett matchande belopp kan ha ett annat fakturanummer eller annan orderstatus och innebär ingen ny bokföring.</p>
     <nav aria-label="Urval bland rader som hölls tillbaka">
      {Object.entries(labels).map(([key,label])=><p key={key}><Link href={href(key)} prefetch={false} aria-current={selected===key?'page':undefined}>{label} · {count.format(report.totals.find(t=>t.category===key)?.rows??0)}</Link></p>)}
      <p><Link href={href('all')} prefetch={false} aria-current={selected==='all'?'page':undefined}>Alla som hölls tillbaka</Link></p>
     </nav>
     {report.totals.some(t=>t.earlier_invalid>0)&&<p>{count.format(report.totals.reduce((sum,t)=>sum+t.earlier_invalid,0))} exakta matchningar har en tidigare valideringsanmärkning.</p>}
    </section>
    <section className="panel">
     <h2>{selected==='all'?'Alla som hölls tillbaka':labels[selected as Group]}</h2>
     {!report.rows.length?<p>Inga rader på den här sidan.</p>:<div className="table-wrap"><table className="data-table">
      <thead><tr><th>Order / filrad</th><th>Datum / artikel</th><th>Fordon / projekt</th><th>Status i export</th><th>Tidigare sparade artikelbelopp</th><th>Belopp i filen</th></tr></thead>
      <tbody>{report.rows.map(r=><tr key={r.row_number}>
       <th scope="row">{r.order_no??'Order saknas'} / {r.row_number}{selected==='all'&&<small style={{display:'block'}}>{labels[r.category]}</small>}</th>
       <td>{r.source_date??'–'} / {r.article??'–'}{r.quantity&&<small style={{display:'block'}}>Antal {r.quantity}</small>}</td>
       <td>{r.registration??'–'} / {r.project??'–'}</td>
       <td>{r.source_status??'–'}</td>
       <td>{r.category==='exact'&&r.amount!==null?money.format(r.amount):r.previous_amounts.map(v=>money.format(v)).join(', ')||'–'}</td>
       <td>{r.amount===null?'–':money.format(r.amount)}</td>
      </tr>)}</tbody>
     </table></div>}
     <nav aria-label="Sidor med Workify-rader">
      {page>0&&<Link href={href(selected,page-1)} prefetch={false}>Föregående</Link>}{' '}
      {(page+1)*50<report.selected_rows&&page<1000&&<Link href={href(selected,page+1)} prefetch={false}>Nästa</Link>}
     </nav>
    </section>
   </>}
  </div>
 </KpiDetailShell>;
}
