'use client';

import Link from 'next/link';
import {useState} from 'react';
import {requestImport} from '@/lib/kpi/import-request';
import type {previewNextInvoiceProjects} from '@/lib/kpi/next-invoice-projects';

type InvoicePreview=Awaited<ReturnType<typeof previewNextInvoiceProjects>>;
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:2});
const statuses={draft:'Underlag',invoiced:'Fakturerat',cancelled:'Makulerat'} as const;

export function NextInvoiceImport({initial,onBusyChange}:{
 initial:{file:File;preview:InvoicePreview};
 onBusyChange?:(busy:boolean)=>void;
}) {
 const [preview,setPreview]=useState<InvoicePreview|null>(initial.preview);
 const [busy,setBusy]=useState(false);
 const [names,setNames]=useState<Record<string,string>>({});
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const hasBlocker=preview?.projects.some(project=>project.status==='missing'||project.status==='review');
 async function run(mode:'import'|'preview'|'add_project',project?:string) {
  if(!preview||busy)return;
  setBusy(true);onBusyChange?.(true);setError('');setNotice('');
  const form=new FormData();
  form.set('file',initial.file);form.set('mode',mode);
  if(project){form.set('project',project);form.set('project_name',names[project]??'');}
  try{
   const result=await requestImport('/api/kpi/next-invoices',form,{readOnly:mode==='preview'});
   if(mode==='import'){
    setPreview(null);
    setNotice(result.duplicate?'Originalfilen finns redan i importhistoriken.':`Sparade ${result.rows} rader. Projektens faktureringsbalans är uppdaterad.`);
   }else{
    setPreview(result);
    if(project)setNotice(`Projekt ${project} är klart för import.`);
   }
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
    {preview.projects.length>0&&<section aria-label="Projektkopplingar">
     <h3>Projektkopplingar</h3>
     <div className="table-wrap"><table className="data-table">
      <thead><tr><th>Projekt</th><th>Rader i filen</th><th>Åtgärd</th></tr></thead>
      <tbody>{preview.projects.map(project=><tr key={project.project_number}>
       <th scope="row">{project.project_number}{project.project_name&&<small>{project.project_name}</small>}</th>
       <td>{project.rows.join(', ')}{project.rowCount>project.rows.length?` … (${project.rowCount} rader)`:''}</td>
       <td>{project.status==='register'?'Kopplas automatiskt vid import':project.status==='review'?<>
        Kopplingen behöver granskas. <Link prefetch={false} href="/kpi/kontrollpanel" target="_blank" rel="noopener noreferrer">Öppna Kontrollpanelen</Link>
       </>:<>
        <label>Projektnamn i NeXT <input maxLength={200} aria-label={`Projektnamn för ${project.project_number}`} value={names[project.project_number]??''}
         onChange={event=>setNames(previous=>({...previous,[project.project_number]:event.target.value}))}/></label>
        {' '}<button className="secondary" type="button" disabled={!names[project.project_number]?.trim()}
         onClick={()=>void run('add_project',project.project_number)}>Lägg till projekt {project.project_number}</button>
       </>}</td>
      </tr>)}</tbody>
     </table></div>
     {hasBlocker&&<p>Lägg till saknade projekt eller rätta kopplingarna före import. <button className="secondary" type="button" onClick={()=>void run('preview')}>Kontrollera kopplingarna igen</button></p>}
    </section>}
    <button className="primary" type="button" disabled={hasBlocker} onClick={()=>void run('import')}>Importera {preview.rows} rader</button>
   </>}
  </fieldset>
  {busy&&<p role="status">Sparar fakturaunderlaget…</p>}
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice} {!preview&&<Link prefetch={false} href="/kpi?view=importhistorik&history_kind=next_invoices">Importhistorik</Link>}</p>}
 </section>;
}
