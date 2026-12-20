import Link from 'next/link';
import {reviewPage,type reviewAccess} from '@/lib/hub/review-access';
import {stockholmToday} from '@/lib/kpi/period';
import {validTransportDate} from '@/lib/kpi/transport-leader';

const path='/kpi/verkstad/lager';
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:2});
const amount=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:3});
type Article={code:string|null;article:string|null;unit:string|null;quantity:number|null;value:number|null};
type Line=Article&{project:string|null;work_order:string|null;center:string|null;performed_on:string;billable:boolean|null;file_name:string;sheet:string;source_row:number};
type Report={totals:{rows:number;missing_value:number;value:number|null};articles:Article[];lines:Line[]};
type Access=NonNullable<Awaited<ReturnType<typeof reviewAccess>>>;

function articleName(row:Article){
 return [row.code,row.article].filter(Boolean).join(' · ')||'Artikeluppgift saknas';
}
function quantity(row:Article){
 return row.quantity==null?'–':[amount.format(row.quantity),row.unit].filter(Boolean).join(' ');
}
const kronor=(value:number|null)=>value==null?'–':money.format(value);

export async function WorkshopNextSales({access,query}:{access:Access;query:{sales_from?:string;sales_to?:string;sales_page?:string}}){
 const today=stockholmToday();
 const current=[today.year,String(today.month).padStart(2,'0'),String(today.day).padStart(2,'0')].join('-');
 const from=query.sales_from??(today.year-(today.month<9?1:0))+'-09-01';
 const to=query.sales_to??current;
 const page=reviewPage(query.sales_page);
 const valid=validTransportDate(from)&&validTransportDate(to)&&from<=to&&Date.parse(to)-Date.parse(from)<=366*86400000;
 const response=valid?await access.db.rpc('hub_workshop_stock_sales_v1',{
  p_tenant_id:access.tenantId,p_from:from,p_to:to,p_page:page,
 }).abortSignal(AbortSignal.timeout(8000)):null;
 const data=response&&!response.error?response.data as Report|null:null;
 const last=Math.max(0,Math.ceil((data?.totals.rows??0)/40)-1);
 const currentPage=Math.min(page,last);
 const pageHref=(index:number)=>path+'?'+new URLSearchParams({sales_from:from,sales_to:to,sales_page:String(index)})+'#lagerforsaljning';

 return <section className="panel" id="lagerforsaljning">
  <h2>Intern försäljning från verkstadslagret</h2>
  <p>NeXT:s materialartiklar på mekanikernas arbetsordrar. Beloppen är utförd intäkt i NeXT. Fysiskt saldo följs upp i lagerhändelserna.</p>
  <form className="period-form" method="get" action={path+'#lagerforsaljning'}>
   <label>Från <input type="date" name="sales_from" required defaultValue={from}/></label>
   <label>Till <input type="date" name="sales_to" required defaultValue={to}/></label>
   <button className="primary" type="submit">Visa period</button>
  </form>
  {!valid?<p role="alert">Välj ett giltigt datumintervall på högst ett år.</p>:
   !data?<p role="alert">Lagerförsäljningen från NeXT kunde inte hämtas.</p>:data.totals.rows===0?<p>Inga materialrader i vald period.</p>:<>
    <div className="mini-kpi-grid">
     <div><span>Utförd intern lagerförsäljning</span><strong>{kronor(data.totals.value)}</strong></div>
     <div><span>Materialrader</span><strong>{amount.format(data.totals.rows)}</strong></div>
    </div>
    {data.totals.missing_value>0&&<p role="status">{data.totals.missing_value} rader saknar belopp i NeXT.</p>}
    <details open>
     <summary>Försäljning per artikel</summary>
     <div className="table-wrap"><table aria-label="Intern försäljning per artikel">
      <thead><tr><th>Artikel</th><th>Mängd</th><th>Utförd intäkt</th></tr></thead>
      <tbody>{data.articles.map(row=><tr key={JSON.stringify([row.code,row.article,row.unit])}>
       <th scope="row">{articleName(row)}</th><td>{quantity(row)}</td><td>{kronor(row.value)}</td>
      </tr>)}</tbody>
     </table></div>
    </details>
    <h3>Arbetsorderrader från NeXT</h3>
    <div className="table-wrap"><table aria-label="Arbetsorderrader från NeXT">
     <thead><tr><th>Datum</th><th>Artikel</th><th>Projekt och arbetsorder</th><th>Kostnadsställe</th><th>Mängd</th><th>Utförd intäkt</th><th>Källa</th></tr></thead>
     <tbody>{data.lines.map(row=><tr key={JSON.stringify([row.file_name,row.sheet,row.source_row,row.project,row.performed_on])}>
      <td>{row.performed_on}</td><th scope="row">{articleName(row)}</th>
      <td>{[row.project,row.work_order&&'AO '+row.work_order].filter(Boolean).join(' · ')||'–'}</td>
      <td>{row.center||'–'}</td><td>{quantity(row)}</td><td>{kronor(row.value)}</td>
      <td><small>{row.file_name} · {row.sheet} · rad {row.source_row}</small></td>
     </tr>)}</tbody>
    </table></div>
    {last>0&&<nav aria-label="Sidor med lagerförsäljning">
     {currentPage>0&&<Link prefetch={false} href={pageHref(currentPage-1)}>Föregående</Link>}{' '}
     <span>Sida {currentPage+1} av {last+1}</span>{' '}
     {currentPage<last&&<Link prefetch={false} href={pageHref(currentPage+1)}>Nästa</Link>}
    </nav>}
   </>}
 </section>;
}
