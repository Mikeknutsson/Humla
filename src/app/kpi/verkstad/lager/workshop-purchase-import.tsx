'use client';
import {useRef,useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import type {PurchaseRow} from '@/lib/hub/workshop-stock-purchase';

const currency=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:4});
const amount=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:3});

async function requestImport(file:File,document?:{supplier:string;reference:string}){
 const form=new FormData();
 form.set('file',file);
 form.set('mode',document?'post':'preview');
 if(document){
  form.set('supplier',document.supplier);
  form.set('reference',document.reference);
  form.set('received','yes');
 }
 const response=await fetch('/api/kpi/workshop-stock-import',{method:'POST',body:form});
 const data=await response.json();
 if(!response.ok)throw new Error(data.error??'Importen kunde inte genomföras.');
 return data;
}

export function WorkshopPurchaseImport(){
 const router=useRouter();
 const input=useRef<HTMLInputElement>(null);
 const [file,setFile]=useState<File|null>(null);
 const [supplier,setSupplier]=useState('');
 const [reference,setReference]=useState('');
 const [rows,setRows]=useState<PurchaseRow[]|null>(null);
 const [busy,setBusy]=useState(false);
 const [dragging,setDragging]=useState(false);
 const [message,setMessage]=useState<{error:boolean;text:string}|null>(null);

 async function preview(next:File|undefined){
  if(!next||busy)return;
  setMessage(null);
  setRows(null);
  setFile(null);
  setSupplier('');
  setReference('');
  if(!/\.pdf$/i.test(next.name)){
   setMessage({error:true,text:'Släpp en PDF-fil.'});return;
  }
  setBusy(true);
  try{
   const data=await requestImport(next);
   setFile(next);
   setRows(data.rows);
   setSupplier(data.supplier);
   setReference(data.reference);
  }catch(error){setMessage({error:true,text:error instanceof Error?error.message:'PDF:en kunde inte läsas.'});}
  finally{setBusy(false);}
 }

 async function post(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!rows||!file||busy)return;
  setBusy(true);
  setMessage(null);
  try{
   const data=await requestImport(file,{supplier,reference});
   setRows(null);
   setFile(null);
   if(input.current)input.current.value='';
   setMessage({error:false,text:data.rows+' artikelrader registrerades som inlevererade.'});
   router.refresh();
  }catch(error){setMessage({error:true,text:error instanceof Error?error.message:'Importen kunde inte genomföras.'});}
  finally{setBusy(false);}
 }

 return <section className="panel" id="importera-inkop" aria-busy={busy}>
  <h2>Importera inköp till verkstadslagret</h2>
  <div
   onDragOver={event=>{event.preventDefault();if(!busy)setDragging(true);}}
   onDragLeave={()=>setDragging(false)}
   onDrop={event=>{event.preventDefault();setDragging(false);void preview(event.dataTransfer.files[0]);}}
   style={{border:'2px dashed #82948c',borderColor:dragging?'#187151':undefined,borderRadius:8,padding:24,background:dragging?'#e7f2eb':undefined}}
  >
   <input ref={input} type="file" accept=".pdf,application/pdf" hidden disabled={busy} onChange={event=>{
    const next=event.target.files?.[0];
    event.target.value='';
    void preview(next);
   }}/>
   <button className="secondary" type="button" disabled={busy} onClick={()=>input.current?.click()}>Välj PDF</button>
   {' '}eller släpp fakturan eller följesedeln här.
  </div>
  {busy&&<p role="status">{rows?'Registrerar varorna…':'Läser artikelrader från PDF…'}</p>}
  {rows&&<form onSubmit={post}>
   <fieldset disabled={busy}>
    <h3>{file?.name} · {rows.length} artikelrader</h3>
    <div className="period-form">
     <label>Leverantör <input required value={supplier} maxLength={65} onChange={event=>setSupplier(event.target.value)}/></label>
     <label>Följesedels- eller fakturanummer <input required value={reference} maxLength={75} onChange={event=>setReference(event.target.value)}/></label>
    </div>
    {(!supplier||!reference)&&<p>Komplettera de uppgifter som saknas innan du registrerar inleveransen.</p>}
    <div className="table-wrap">
     <table aria-label="Artikelrader från PDF">
      <thead><tr><th>Artikelnummer</th><th>Benämning</th><th>Antal</th><th>Inköpspris per enhet exkl. moms</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.line}><th scope="row">{row.sku}</th><td>{row.label}</td><td>{amount.format(row.quantity)} {row.unit}</td><td>{currency.format(row.unitCost)}</td></tr>)}</tbody>
     </table>
    </div>
    <button className="primary" type="submit">Registrera mottagna varor</button>
   </fieldset>
  </form>}
  {message&&<p role={message.error?'alert':'status'}>{message.text}</p>}
 </section>;
}
