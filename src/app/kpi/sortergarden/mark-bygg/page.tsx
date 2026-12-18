import Link from 'next/link';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {currentMonth,markByggReport,originLabel,validMonth} from '@/lib/hub/mark-bygg';
export const dynamic='force-dynamic';
const fmt=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:3});
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK'});
export default async function Page({searchParams}:{searchParams:Promise<{month?:string}>}) {
  const params=await searchParams;
  const month=params.month??currentMonth();
  const result=await markByggReport(month);
  const r=result.report;
  return <KpiDetailShell title="Mark & Bygg" breadcrumb="Humla / Verktyg / Återvinning" query="">
    <div className="content">
      <section className="panel">
        <form method="get">
          <label htmlFor="month">Månad</label>{' '}
          <input type="month" id="month" name="month" required min="2025-01" max={currentMonth()} defaultValue={validMonth(month)?month:currentMonth()}/>{' '}
          <button type="submit">Hämta underlag</button>
        </form>
      </section>
      {!r ? <section className="panel">{result.status===403?'Behörighet saknas.':result.status===400?'Ogiltig månad.':'Underlaget kunde inte hämtas.'}</section> : <>
        <section className="panel">
          <h2>Fakturaunderlag</h2>
          <div className="metrics-grid">
            <div className="metric-card"><span>Levererad mängd</span><strong>{fmt.format(r.tonnes)} ton</strong></div>
            <div className="metric-card"><span>Pris per ton</span><strong>{money.format(r.rate)}</strong></div>
            <div className="metric-card"><span>Belopp exkl. moms</span><strong>{money.format(r.amount)}</strong></div>
          </div>
          {r.reviewCount>0&&<p>{r.reviewCount} ordergrupper har mängdavvikelser och ingår inte i fakturabeloppet.</p>}
          <Link href={`/kpi/sortergarden/mark-bygg/export?month=${month}&type=invoice`} prefetch={false}>Ladda ner fakturaunderlag (Excel)</Link>
        </section>
        <section className="panel">
          <h2>Miljöförbundet</h2>
          <p>{r.originReviewCount} ordergrupper saknar verifierat ursprung. Kontrollera adresser innan underlaget skickas.</p>
          <Link href={`/kpi/sortergarden/mark-bygg/export?month=${month}&type=environment`} prefetch={false}>Ladda ner miljöunderlag (Excel)</Link>
          <div style={{overflowX:'auto'}}>
            <table><thead><tr>{['Datum','Order','Källa','Projekt','Ursprungs-/projektadress','Mängd (ton)','Status'].map(x=><th key={x}>{x}</th>)}</tr></thead>
              <tbody>{r.rows.map(row=><tr key={row.id}><td>{row.first_day}{row.last_day!==row.first_day?' – '+row.last_day:''}</td><td>{row.order_no??'–'}</td><td>{row.source}</td><td>{row.project??'–'}</td><td>{row.origin??row.address_candidate??'Saknas'}</td><td>{row.payable_tonnes===null?'–':fmt.format(row.payable_tonnes)}</td><td>{row.quantity_issue??originLabel(row)}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      </>}
    </div>
  </KpiDetailShell>;
}
