'use client';
import {useState} from 'react';
import PdfRowButton from '../../_settlement/pdf-row-button';
import styles from '../settlement-workspace.module.css';

export type WorkifySettlement={invoice:string;order_number:string;transport_day:string;registration:string|null;net_ore:number;gross_ore:number;status:'matched'|'missing'|'ambiguous';workify_orders:string[]|null;published_amount:number|null};
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK'});
const titles={matched:'Finns i Workify',missing:'Workify-koppling saknas',ambiguous:'Behöver granskas'};
const size=50;

export default function WorkifyComparison({data,error,partner}:{data:WorkifySettlement[];error:boolean;partner:'bjorklunds-grus'|'flexilast'}){
 const showCommission=partner==='bjorklunds-grus';
 const months=[...new Set(data.map(row=>row.transport_day.slice(0,7)))].sort().reverse();
 const [month,setMonth]=useState(months[0]??'');
 const [status,setStatus]=useState('');
 const [page,setPage]=useState(0);
 const period=data.filter(row=>!month||row.transport_day.startsWith(month));
 const rows=period.filter(row=>!status||row.status===status);
 const matched=period.filter(row=>row.status==='matched');
 const grossOre=period.reduce((sum,row)=>sum+row.gross_ore,0);
 const netOre=period.reduce((sum,row)=>sum+row.net_ore,0);
 const total=(lines:WorkifySettlement[])=>money.format(lines.reduce((sum,row)=>sum+row.net_ore,0)/100);
 return <section className={`panel ${styles.panel}`} aria-labelledby="partner-workify">
  <header className={styles.heading}><h2 id="partner-workify">Avräkning mot Workify</h2></header>
  {error?<p role="alert">Workify-jämförelsen kunde inte hämtas.</p>:!data.length?<p>Inga kontrollerade avräkningsrader ännu.</p>:<>
   <p>Workify används för att verifiera uppdrag, transportdatum och fordon. Avräkningsbelopp visas exklusive moms och efter eventuell provision.</p>
   <div className="period-form">
    <label>Transportmånad<select value={month} onChange={e=>{setMonth(e.target.value);setPage(0);}}>
     <option value="">Alla månader</option>{months.map(m=><option key={m}>{m}</option>)}
    </select></label>
    <label>Kontrollstatus<select value={status} onChange={e=>{setStatus(e.target.value);setPage(0);}}>
     <option value="">Alla</option>{Object.entries(titles).map(([v,label])=><option key={v} value={v}>{label}</option>)}
    </select></label>
   </div>
   <p className={styles.summary}>{showCommission
    ? <>{money.format(grossOre/100)} brutto · {money.format((netOre-grossOre)/100)} i provision · <strong>{money.format(netOre/100)} netto</strong>.</>
    : <><strong>{total(period)}</strong> enligt avräkning.</>} Av detta har <strong>{matched.length} rader på {total(matched)}</strong> en verifierad Workify-koppling. {period.length-matched.length} rader väntar på kontroll.</p>
   <div className={`table-wrap ${styles.table}`}><table className="data-table">
    <thead><tr><th>Datum / fordon</th><th>Självfaktura</th><th>Partnerns order</th><th>Workify-order</th>{showCommission&&<><th className={styles.money}>Brutto</th><th className={styles.money}>Provision</th></>}
     <th className={styles.money}>{showCommission?'Netto efter provision':'Avräkning netto'}</th><th className={styles.money}>Publicerat i KPI</th><th>Kontroll</th></tr></thead>
    <tbody>{rows.slice(page*size,(page+1)*size).map(r=><tr key={[r.invoice,r.order_number,r.transport_day,r.registration].join(':')}>
     <td>{r.transport_day} · {r.registration??'–'}</td><td>{r.invoice}</td><th scope="row"><PdfRowButton label={r.order_number} partner={partner} reference={r.order_number}
      day={r.transport_day} registration={r.registration} invoice={r.invoice}/></th>
     <td>{r.workify_orders?.join(', ')||'–'}</td>
     {showCommission&&<>
      <td className={`${styles.money} ${styles.amountDetail}`}>{money.format(r.gross_ore/100)}</td>
      <td className={`${styles.money} ${styles.amountDetail}`}>{money.format((r.net_ore-r.gross_ore)/100)}</td>
     </>}
     <td className={styles.money}>{money.format(r.net_ore/100)}</td><td className={styles.money}>{r.status!=='matched'||r.published_amount===null?'–':money.format(r.published_amount)}</td><td><span className={styles.badge} data-tone={r.status==='ambiguous'?'review':r.status}>{titles[r.status]}</span></td>
    </tr>)}</tbody>
   </table></div>
   {!rows.length&&<p>Inga rader i det valda urvalet.</p>}
   {page>0&&<button type="button" className="secondary" onClick={()=>setPage(page-1)}>Föregående</button>}
   {(page+1)*size<rows.length&&<button type="button" className="secondary" onClick={()=>setPage(page+1)}>Nästa</button>}
  </>}
 </section>;
}
