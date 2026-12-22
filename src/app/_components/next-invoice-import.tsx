'use client';

import Link from 'next/link';
import {useState} from 'react';
import {requestImport} from '@/lib/kpi/import-request';
import type {previewNextInvoiceFile} from '@/lib/kpi/next-invoice-file';

type InvoicePreview=ReturnType<typeof previewNextInvoiceFile>;
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:2});
const statuses={draft:'Underlag',invoiced:'Fakturerat',cancelled:'Makulerat'} as const;

export function NextInvoiceImport({initial,onBusyChange}:{
 initial:{file:File;preview:InvoicePreview};
 onBusyChange?:(busy:boolean)=>void;
}) {
 const [preview,setPreview]=useState<InvoicePreview|null>(initial.preview);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 async function save() {
  if(!preview||busy)return;
  setBusy(true);onBusyChange?.(true);setError('');setNotice('');
  const form=new FormData();
  form.set('file',initial.file);form.set('mode','import');
  try{
   const result=await requestImport('/api/kpi/next-invoices',form);
   setPreview(null);
   setNotice(result.duplicate?'Originalfilen finns redan i importhistoriken.':`Sparade ${result.rows} rader. Projektens faktureringsbalans är uppdaterad.`);
  }catch(failure){
   setError(failure instanceof Error?failure.message:'Filen kunde inte läsas.');
  }finally{
   setBusy(false);onBusyChange?.(false);
  }
 }
 return <section className="panel">
  <h2>Fakturaunderlag från NeXT</h2>
  <p>{initial.file.name} · Belopp exklusive moms</p>
  <fieldset disabled={busy} style={{border:0,padding:0,minWidth:0}}>
   {preview&&<>
    <p>{preview.rows} rader på {preview.projectCount} projekt. <strong>{money.format(preview.invoiced)} fakturerat</strong> och {money.format(preview.draft)} i utkast.</p>
    <div className="table-wrap"><table className="data-table">
     <thead><tr><th>Projekt</th><th>NeXT-nr</th><th>Externt nr</th><th>Fakturadatum</th><th>Status</th><th>Nettobelopp</th></tr></thead>
     <tbody>{preview.sample.map(row=><tr key={row.row_number}><td>{row.project_number}</td><td>{row.state==='draft'?'FU ':''}{row.reference}</td><td>{row.external_number??'—'}</td><td>{row.invoice_date??'—'}</td><td>{statuses[row.state]}</td><td>{money.format(row.amount)}</td></tr>)}</tbody>
    </table></div>
    <button className="primary" type="button" onClick={()=>void save()}>Importera {preview.rows} rader</button>
   </>}
  </fieldset>
  {busy&&<p role="status">Sparar fakturaunderlaget…</p>}
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice} <Link prefetch={false} href="/kpi?view=importhistorik&history_kind=next_invoices">Importhistorik</Link></p>}
 </section>;
}
