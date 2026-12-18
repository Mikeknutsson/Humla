'use client';
import {useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {Upload} from 'lucide-react';
import {transportArchivePath} from '@/lib/hub/transport-document/archive-utils';
import styles from './library.module.css';

type Result={file:string;text:string;error?:boolean};
const optionalFields=[['number','Dokumentnummer (om det inte kan läsas)'],['date','Transportdatum'],['registration','Registreringsnummer'],['order','Workify-order'],['receiver','Mottagare'],['consignor','Lämnare'],['origin','Hämtplats'],['destination','Mottagningsplats'],['delivery','Inleveransnummer'],['material','Material / avfall']];
const labels:Record<string,number>={number:12,registration:24,order:50,receiver:110,consignor:110,origin:240,destination:240,delivery:50,material:2000,date:10};
export function ImportDocuments(){
 const router=useRouter();
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[results,setResults]=useState<Result[]>([]);
 async function upload(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;
  const form=e.currentTarget,fd=new FormData(form),files=fd.getAll('files').filter((x):x is File=>x instanceof File&&x.size>0);
  if(!files.length){setResults([{file:'',text:'Välj minst en PDF.',error:true}]);return;}
  if(files.length>1&&optionalFields.some(([key])=>String(fd.get(key)??'').trim())){
   setResults([{file:'',text:'När flera PDF:er importeras samtidigt måste manuella fält lämnas tomma. Importera dokumentet separat om komplettering behövs.',error:true}]);return;
  }
  setBusy(true);setResults([]);
  const completed:Result[]=[];
  for(const file of files){
   try{
    if(file.size>3*1024*1024)throw new Error('PDF-filen får vara högst 3 MB.');
    const body=new FormData();body.set('file',file);
    if(files.length===1){
     for(const [key] of optionalFields)body.set(key,String(fd.get(key)??''));
     if(fd.has('manual_verified'))body.set('manual_verified','true');
    }
    const response=await fetch(transportArchivePath+'/import',{method:'POST',body});
    const result=await response.json().catch(()=>({error:'Importen kunde inte slutföras.'})) as {error?:string;number?:string;duplicate?:boolean};
    if(!response.ok||!result.number)throw new Error(result.error??'Importen kunde inte slutföras.');
    completed.push({file:file.name,text:result.duplicate?'Redan sparad: '+result.number:'Sparad: '+result.number});
   }catch(error){completed.push({file:file.name,text:error instanceof Error?error.message:'Importen kunde inte slutföras.',error:true});}
   setResults([...completed]);
  }
  if(completed.every(r=>!r.error))form.reset();
  setBusy(false);router.refresh();
 }
 return <div className={styles.import}>
  <button type="button" className="secondary" onClick={()=>setOpen(!open)} aria-expanded={open}><Upload size={16}/> Importera tidigare PDF</button>
  {open&&<form onSubmit={upload} className={styles.importForm}>
   <label>Transportdokument (PDF, max 3 MB per fil)<input type="file" name="files" accept=".pdf,application/pdf" multiple required disabled={busy}/></label>
   <p>Dokumentnumret läses ur PDF:en. Exakta dubbletter ignoreras; en annan PDF med samma nummer sparas som en separat kopia.</p>
   <details><summary>Komplettera uppgifter för en enskild PDF</summary>
    <div className={styles.fields}>{optionalFields.map(([key,label])=><label key={key}>{label}<input type={key==='date'?'date':'text'} name={key} maxLength={labels[key]} disabled={busy}/></label>)}</div>
    <label className={styles.check}><input name="manual_verified" type="checkbox" disabled={busy}/> Jag har kontrollerat dokumentnumret på PDF:n om det inte kan läsas automatiskt.</label>
   </details>
   <button type="submit" disabled={busy}>{busy?'Importerar…':'Spara PDF i biblioteket'}</button>
   {results.length>0&&<ul className={styles.results} aria-live="polite">{results.map((r,i)=><li className={r.error?styles.error:styles.success} key={i}>{r.file&&r.file+' – '}{r.text}</li>)}</ul>}
  </form>}
 </div>;
}
