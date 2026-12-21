'use client';
import {useState} from 'react';
import {createClient} from '@/lib/supabase/client';

export type MailSettlement={id:string;filename:string;received_at:string;period:string|null};
const date=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Stockholm'});

export default function MailSettlements({files,error}:{files:MailSettlement[];error:boolean}){
 const [period,setPeriod]=useState('');
 const [busy,setBusy]=useState('');
 const [message,setMessage]=useState('');
 const periods=[...new Set(files.flatMap(file=>file.period?[file.period]:[]))].sort().reverse();
 const rows=period?files.filter(file=>file.period===period):files;
 async function open(id:string){
  setBusy(id);setMessage('');
  try{
   const {data:{session}}=await createClient().auth.getSession();
   if(!session)throw Error('Logga in igen.');
   const response=await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL+'/functions/v1/gmail-document-import',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token,apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!},
    body:JSON.stringify({action:'download',id}),
   });
   const result=await response.json();
   if(!response.ok||!result.url)throw Error(result.error??'Bilagan kunde inte hämtas.');
   window.location.assign(result.url);
  }catch(e){setMessage(e instanceof Error?e.message:'Bilagan kunde inte hämtas.');}
  finally{setBusy('');}
 }
 return <section className="panel" aria-labelledby="partner-settlement-mail">
  <h2 id="partner-settlement-mail">Avräkningar från Gmail</h2>
  {error?<p role="alert">Gmail-underlaget kunde inte hämtas.</p>:!files.length?<p>Inga avräkningsbilagor från Gmail för den här partnern ännu.</p>:<>
   <label>Avräkningsperiod<select value={period} onChange={e=>setPeriod(e.target.value)}>
    <option value="">Alla perioder</option>{periods.map(month=><option key={month}>{month}</option>)}
   </select></label>
   <div className="table-wrap"><table className="data-table">
    <thead><tr><th>Avräkning</th><th>Period</th><th>Mottagen</th><th></th></tr></thead>
    <tbody>{rows.map(file=><tr key={file.id}>
     <th scope="row">{file.filename}</th><td>{file.period??'–'}</td>
     <td><time dateTime={file.received_at}>{date.format(new Date(file.received_at))}</time></td>
     <td><button className="secondary" type="button" disabled={Boolean(busy)} onClick={()=>void open(file.id)}>{busy===file.id?'Hämtar…':'Hämta bilaga'}</button></td>
    </tr>)}</tbody>
   </table></div>
  </>}
  {message&&<p role="alert">{message}</p>}
 </section>;
}
