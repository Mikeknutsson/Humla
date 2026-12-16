import Link from 'next/link';
import {notFound, redirect} from 'next/navigation';
import {aiContext} from '@/lib/ai/context';
import styles from '@/app/_components/humla-chat.module.css';

export const dynamic = 'force-dynamic';

type Version = {active:boolean; source_date:string; verified_at:string; filename:string; row_count:number; source_row_amount:number|null};
type OrderRow = {active:boolean; file_row:number; filename:string|null; article_date:string; status:string;
  invoiced:string; customer:string; article:string; article_number:string; quantity:string; unit:string;
  rate:string; amount:number|null; vehicle:string; project:string; littra:string; cost_center:string};
type Report = {verified:boolean; versions:Version[]; rows:OrderRow[]; unverified_imported_row_count:number};

const money = (amount: number|null) => amount === null ? 'Saknas' :
  new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK'}).format(amount);

export default async function WorkifySourcePage({params,searchParams}: {
  params:Promise<{order:string}>;
  searchParams:Promise<{page?:string}>;
}) {
  const {order} = await params;
  if (!/^\d{1,20}$/.test(order)) notFound();
  const context = await aiContext();
  if ('error' in context) {
    if (context.status === 401) redirect('/kpi/login');
    return <main>{context.error}</main>;
  }
  const query = await searchParams;
  const page = /^\d{1,3}$/.test(query.page ?? '') ? Math.min(Number(query.page),200) : 0;
  const {data,error} = await context.db.rpc('hub_ai_workify_order',{
    p_tenant:context.tenantId,p_order:order,p_page:page,
  });
  const report = !error && data ? data as Report : null;
  const rowCount = report?.verified ? Math.max(...report.versions.map(v => v.row_count),0) : report?.unverified_imported_row_count ?? 0;
  return <div className="kpi-app"><main className={styles.page}>
    <Link href="/kpi/ai" prefetch={false} className={styles.back}>← Fråga Humla</Link>
    <h1>Workifyorder {order}</h1>
    {!report ? <p role="alert">Orderunderlaget kunde inte läsas.</p> : <>
      {!rowCount && <p>Det finns inga sparade rader för ordern.</p>}
      <p>{report.verified ? 'Verifierade orderversioner i Humla.' : 'Importerade orderrader från Workify. En komplett verifierad orderversion saknas.'}</p>
      {report.versions.map(version => <section key={version.verified_at}>
        <h2>{version.active?'Aktiv version':'Föregående version'} · {version.source_date}</h2>
        <p>{version.filename} · {version.row_count} källrader · {money(version.source_row_amount)}</p>
      </section>)}
      {!!report.rows.length && <div className="table-wrap"><table>
        <thead><tr><th>Version</th><th>Filrad</th><th>Artikeldatum</th><th>Artikel</th><th>Antal</th><th>À-pris</th><th>Radbelopp</th><th>Status</th><th>Projekt/KST</th><th>Fordon</th></tr></thead>
        <tbody>{report.rows.map((row,index) => <tr key={index}>
          <td>{report.verified?(row.active?'Aktiv':'Föregående'):(row.filename??'Import')}</td><td>{row.file_row}</td>
          <td>{row.article_date}</td><td>{row.article_number} {row.article}</td><td>{row.quantity} {row.unit}</td><td>{row.rate}</td>
          <td>{money(row.amount)}</td><td>{row.status} {row.invoiced}</td>
          <td>{row.project} {row.littra} {row.cost_center}</td><td>{row.vehicle}</td>
        </tr>)}</tbody>
      </table></div>}
      <nav aria-label="Sidor med artikelrader">
        {page>0 && <Link href={`?page=${page-1}`}>Föregående sida</Link>}
        {' '}
        {page<200 && rowCount>(page+1)*25 && <Link href={`?page=${page+1}`}>Nästa sida</Link>}
      </nav>
    </>}
  </main></div>;
}
