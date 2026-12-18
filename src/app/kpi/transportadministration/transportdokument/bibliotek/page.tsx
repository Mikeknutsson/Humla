import Link from 'next/link';
import {redirect} from 'next/navigation';
import {Archive,Download,FileText,Plus,Search} from 'lucide-react';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {transportDocumentAccess} from '@/lib/hub/transport-document/access';
import {readTransportArchive} from '@/lib/hub/transport-document/archive';
import {archiveSourceLabels,transportArchivePath,validDocumentDate} from '@/lib/hub/transport-document/archive-utils';
import {ImportDocuments} from './import-documents';
import styles from './library.module.css';

export const dynamic='force-dynamic';
const dateLabel=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short',timeStyle:'short'});
const creationPath='/kpi/transportadministration/transportdokument';
export default async function Page({searchParams}:{searchParams:Promise<{q?:string;from?:string;to?:string;page?:string}>}){
 const access=await transportDocumentAccess();
 if(access.status==='signed-out')redirect('/kpi/login');
 const p=await searchParams;
 const search=typeof p.q==='string'?p.q.trim().slice(0,120):'';
 const from=typeof p.from==='string'&&validDocumentDate(p.from)?p.from:'';
 const to=typeof p.to==='string'&&validDocumentDate(p.to)?p.to:'';
 const page=typeof p.page==='string'&&/^\d{1,5}$/.test(p.page)?Number(p.page):0;
 const archive=access.status==='ready'?await readTransportArchive(access,page,search,from,to).catch(()=>null):null;
 const href=(n:number)=>transportArchivePath+'?'+new URLSearchParams({q:search,from,to,page:String(n)}).toString();
 return <KpiDetailShell title="Transportdokument – bibliotek" query="" breadcrumb="Humla / Transportledning / Transportdokument">
  <div className="content">
   {access.status!=='ready'?<section className="panel">Behörighet saknas för transportdokument.</section>:<>
    <section className="panel"><div className={styles.header}><div><h2><Archive size={20}/> Dokumentbibliotek</h2><p>Varje nyskapat transportdokument arkiveras med sitt dokumentnummer och den ursprungliga PDF-filen.</p></div><Link href={creationPath} className="secondary"><Plus size={16}/> Skapa transportdokument</Link></div>
     <form method="get" className={styles.filters} action={transportArchivePath}>
      <label className={styles.search}>Sök dokumentnummer, order, fordon, mottagare eller material<input name="q" maxLength={120} defaultValue={search} placeholder="T.ex. 96B03E1627D7"/></label>
      <label>Från transportdatum<input name="from" type="date" defaultValue={from}/></label>
      <label>Till transportdatum<input name="to" type="date" defaultValue={to}/></label>
      <button><Search size={16}/> Sök</button>{(search||from||to)&&<Link className="secondary" href={transportArchivePath}>Rensa</Link>}
     </form>
     <ImportDocuments/>
    </section>
    <section className="panel"><h2>Arkiverade dokument</h2>
     {!archive?<p role="alert">Dokumentbiblioteket kunde inte hämtas. Försök igen.</p>:<>
      <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Dokumentnummer</th><th>Transportdatum</th><th>Fordon / order</th><th>Lämnare / mottagare</th><th>Material</th><th>Arkiverat</th><th>PDF</th></tr></thead>
      <tbody>{archive.entries.map(row=>{
       const pdf=transportArchivePath+'/'+row.id+'/pdf';
       return <tr key={row.id}><td><strong className={styles.number}>{row.document_number}</strong><small>{archiveSourceLabels[row.source]}</small></td>
        <td>{row.transport_date??'Ej registrerat'}</td><td>{row.registration||'–'}<small>{row.workify_order_number&&'Order '+row.workify_order_number}{row.delivery_number&&' · Inleverans '+row.delivery_number}</small></td>
        <td>{row.consignor||'–'}<small>{row.receiver||'–'}</small><small>{row.destination}</small></td>
        <td><span className={styles.material}>{row.waste_summary||'–'}</span>{row.hazardous===true&&<small className={styles.danger}>Farligt avfall</small>}</td>
        <td>{dateLabel.format(new Date(row.created_at))}</td><td><div className={styles.actions}><a className="secondary" href={pdf} target="_blank" rel="noreferrer"><FileText size={15}/> Öppna</a><a className="secondary" href={pdf+'?download=1'}><Download size={15}/> PDF</a></div></td>
       </tr>;
      })}{archive.entries.length===0&&<tr><td colSpan={7}>{search||from||to?'Inga dokument matchar sökningen.':'Biblioteket är tomt. Nya dokument sparas automatiskt; äldre PDF:er kan importeras ovan.'}</td></tr>}</tbody></table></div>
      <div className={styles.pagination}><span>Sida {page+1} · {archive.entries.length} dokument</span><div className={styles.actions}>{page>0&&<Link className="secondary" href={href(page-1)}>Föregående</Link>}{archive.hasNext&&<Link className="secondary" href={href(page+1)}>Nästa</Link>}</div></div>
     </>}
    </section>
   </>}
  </div>
 </KpiDetailShell>;
}
