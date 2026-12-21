'use client';
import {useState} from 'react';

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

export default function MissingWorkify({data,error}:{data:MissingWorkifyReport|null;error:boolean}){
 const rows=data?.rows??[];
 const months=[...new Set(rows.map(r=>r.transport_day.slice(0,7)))].sort().reverse();
 const [month,setMonth]=useState('');
 const [status,setStatus]=useState<Status>('missing');
 const [page,setPage]=useState(0);
 const period=rows.filter(row=>!month||row.transport_day.startsWith(month));
 const visible=period.filter(row=>row.status===status);
 return <section className="panel" aria-labelledby="missing-workify">
  <h2 id="missing-workify">Workify-körningar som saknas på avräkning</h2>
  {error?<p role="alert">Kontrollen kunde inte hämtas.</p>:!data?.ready?<p>Publicerat Workify-underlag krävs.</p>:<>
   <p>Kontrollen jämför publicerade Workify-rader mot avräkningarna för samma partner. Datumspannet i PDF:erna avgränsar vad som visas som saknat. Beloppet från Workify är en upplysning från ordern.</p>
   <div className="period-form">
    <label>Transportmånad<select value={month} onChange={event=>{setMonth(event.target.value);setPage(0);}}>
     <option value="">Alla månader</option>{months.map(m=><option key={m}>{m}</option>)}
    </select></label>
    <label>Visa<select value={status} onChange={event=>{setStatus(event.target.value as Status);setPage(0);}}>
     {(Object.entries(labels) as [Status,string][]).map(([v,label])=><option key={v} value={v}>{label} ({period.filter(row=>row.status===v).length})</option>)}
    </select></label>
   </div>
   {!visible.length?<p>Inga körningar i det valda urvalet.</p>:<div className="table-wrap">
    <table className="data-table"><thead><tr><th>Transportdatum</th><th>Fordon</th><th>Workify-order</th><th>Referens i Workify</th><th>Workify-belopp</th><th>Avräkningens datumspann</th></tr></thead>
     <tbody>{visible.slice(page*size,(page+1)*size).map(r=><tr key={[r.transport_day,r.registration,r.workify_order,r.reference].join('|')}>
      <td>{r.transport_day}</td><td>{r.registration??'–'}</td><th scope="row">{r.workify_order??'–'}</th><td>{r.reference??'–'}</td>
      <td>{money.format(r.workify_amount)}</td><td>{r.first_day&&r.last_day?r.first_day+' – '+r.last_day:'Underlag saknas'}</td>
     </tr>)}</tbody>
    </table>
   </div>}
   {page>0&&<button type="button" className="secondary" onClick={()=>setPage(page-1)}>Föregående</button>}
   {(page+1)*size<visible.length&&<button type="button" className="secondary" onClick={()=>setPage(page+1)}>Nästa</button>}
  </>}
 </section>;
}
