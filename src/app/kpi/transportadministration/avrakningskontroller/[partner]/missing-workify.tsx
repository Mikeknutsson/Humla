'use client';
import {useState} from 'react';
import {CalendarRange,CircleAlert,Link2Off} from 'lucide-react';
import styles from '../settlement-workspace.module.css';

const labels={
 missing:'Saknas i avräkning',
 review:'Koppling behöver kontrolleras',
 outside:'Utanför avräkningarnas datum',
} as const;
type Status=keyof typeof labels;
type Row={transport_day:string;registration:string|null;workify_order:string|null;reference:string|null;line_count:number;workify_amount:number;first_day:string|null;last_day:string|null;status:Status};
export type MissingWorkifyReport={ready:boolean;rows:Row[]};
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK'});
const size=50;
const icons={missing:CircleAlert,review:Link2Off,outside:CalendarRange};

export default function MissingWorkify({data,error}:{data:MissingWorkifyReport|null;error:boolean}){
 const rows=data?.rows??[];
 const months=[...new Set(rows.map(r=>r.transport_day.slice(0,7)))].sort().reverse();
 const [month,setMonth]=useState('');
 const [status,setStatus]=useState<Status>('missing');
 const [page,setPage]=useState(0);
 const period=rows.filter(row=>!month||row.transport_day.startsWith(month));
 const visible=period.filter(row=>row.status===status);
 const total=visible.reduce((sum,row)=>sum+row.workify_amount,0);
 return <section className={`panel ${styles.panel}`} aria-labelledby="missing-workify">
  <header className={styles.heading}>
   <div><h2 id="missing-workify">Workify-körningar som saknas på avräkning</h2>
   <p>Kontrollen jämför publicerade Workify-rader med avräkningarnas datumspann. Workify-beloppet kommer från ordern.</p></div>
   {data?.ready&&!error&&<label>Transportmånad<select value={month} onChange={event=>{setMonth(event.target.value);setPage(0);}}>
    <option value="">Alla månader</option>{months.map(m=><option key={m}>{m}</option>)}
   </select></label>}
  </header>
  {error?<p role="alert">Kontrollen kunde inte hämtas.</p>:!data?.ready?<p>Publicerat Workify-underlag krävs.</p>:<>
   <div className={styles.statusGrid} role="group" aria-label="Kontrollstatus">
    {(Object.entries(labels) as [Status,string][]).map(([v,label])=>{
     const Icon=icons[v];
     return <button key={v} type="button" className={styles.statusCard} data-tone={v} aria-pressed={status===v} onClick={()=>{setStatus(v);setPage(0);}}>
      <Icon aria-hidden="true" size={17}/><span>{label}</span><strong>{period.filter(row=>row.status===v).length}</strong>
     </button>;
    })}
   </div>
   {!visible.length?<p className={styles.empty}>Inga körningar i det valda urvalet.</p>:<>
    <p className={styles.summary}><strong>{visible.length} {visible.length===1?'körning':'körningar'}</strong><span>·</span><strong>{money.format(total)}</strong><span>enligt Workify</span></p>
    <div className={`table-wrap ${styles.table}`}>
     <table className="data-table"><thead><tr><th>Transportdatum</th><th>Fordon</th><th>Workify-order</th><th>Referens i Workify</th><th className={styles.money}>Workify-belopp</th><th>Avräkningens datumspann</th></tr></thead>
      <tbody>{visible.slice(page*size,(page+1)*size).map(r=><tr key={[r.transport_day,r.registration,r.workify_order,r.reference].join('|')}>
       <td>{r.transport_day}</td><td><strong>{r.registration??'–'}</strong></td><th scope="row">{r.workify_order??'–'}</th><td>{r.reference??'–'}</td>
       <td className={`${styles.money} ${status==='missing'?styles.amountMissing:''}`}>{money.format(r.workify_amount)}</td>
       <td className={styles.muted}>{r.first_day&&r.last_day?r.first_day+' – '+r.last_day:'Underlag saknas'}</td>
      </tr>)}</tbody>
     </table>
    </div>
   </>}
   {visible.length>size&&<nav className={styles.pagination} aria-label="Kontrollrader">
    {page>0&&<button type="button" className="secondary" onClick={()=>setPage(page-1)}>Föregående</button>}
    <span>{page*size+1}–{Math.min((page+1)*size,visible.length)} av {visible.length}</span>
    {(page+1)*size<visible.length&&<button type="button" className="secondary" onClick={()=>setPage(page+1)}>Nästa</button>}
   </nav>}
  </>}
 </section>;
}
