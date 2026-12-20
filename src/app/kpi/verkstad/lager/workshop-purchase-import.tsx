'use client';
import {useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import type {PurchaseRow} from '@/lib/hub/workshop-stock-purchase';

const currency=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:4});
const amount=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:3});

export function WorkshopPurchaseImport(){
 const router=useRouter();
 const [file,setFile]=useState<File|null>(null);
 const [supplier,setSupplier]=useState('');
 const [reference,setReference]=useState('');
 const [rows,setRows]=useState<PurchaseRow[]|null>(null);
 const [received,setReceived]=useState(false);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState<{error:boolean;text:string}|null>(null);

 function resetPreview(){
  setRows(null);
  setReceived(false);
  setMessage(null);
 }

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!file||busy)return;
  const post=rows!==null;
  if(post&&!received)return;
  const form=new FormData();
  form.set('file',file);
  form.set('supplier',supplier);
  form.set('reference',reference);
  form.set('mode',post?'post':'preview');
  if(received)form.set('received','yes');
  setBusy(true);
  setMessage(null);
  try{
   const response=await fetch('/api/kpi/workshop-stock-import',{method:'POST',body:form});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error??'Importen kunde inte genomföras.');
   if(post){
    setRows(null);
    setReceived(false);
    setMessage({error:false,text:data.rows+' artikelrader registrerades som inlevererade.'});
    router.refresh();
   }else setRows(data.rows);
  }catch(error){setMessage({error:true,text:error instanceof Error?error.message:'Importen kunde inte genomföras.'});}
  finally{setBusy(false);}
 }

 return <section className="panel" id="importera-inkop">
  <h2>Importera inköp till verkstadslagret</h2>
  <p>Excel eller CSV. Använd kolumnerna Artikelnummer, Benämning, Antal, Enhet och Inköpspris exkl. moms. Artikelnumret ska matcha er lagerartikel vid påfyllning.</p>
  <form onSubmit={submit}>
   <fieldset disabled={busy}>
    <div className="period-form">
     <label>Leverantör <input required value={supplier} maxLength={65} onChange={event=>{setSupplier(event.target.value);resetPreview();}}/></label>
     <label>Följesedels- eller fakturanummer <input required value={reference} maxLength={75} onChange={event=>{setReference(event.target.value);resetPreview();}}/></label>
     <label>Inköpsfil <input type="file" accept=".xlsx,.csv" required onChange={event=>{setFile(event.target.files?.[0]??null);resetPreview();}}/></label>
    </div>
    {rows&&<>
     <h3>Granska {rows.length} artikelrader</h3>
     <div className="table-wrap">
      <table aria-label="Artikelrader att importera">
       <thead><tr><th>Rad</th><th>Artikelnummer</th><th>Benämning</th><th>Antal</th><th>Inköpspris per enhet exkl. moms</th></tr></thead>
       <tbody>{rows.map(row=><tr key={row.line}><td>{row.line}</td><th scope="row">{row.sku}</th><td>{row.label}</td><td>{amount.format(row.quantity)} {row.unit}</td><td>{currency.format(row.unitCost)}</td></tr>)}</tbody>
      </table>
     </div>
     <p><label><input type="checkbox" checked={received} onChange={event=>setReceived(event.target.checked)}/> Jag har kontrollerat att de här antalen har levererats.</label></p>
    </>}
    <button className="primary" type="submit" disabled={!file||!!rows&&!received}>{busy?'Bearbetar…':rows?'Registrera inleverans':'Förhandsgranska fil'}</button>
   </fieldset>
  </form>
  {message&&<p role={message.error?'alert':'status'}>{message.text}</p>}
 </section>;
}
