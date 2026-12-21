'use client';
import Link from 'next/link';
import {useState} from 'react';

export function WorkifyRetry({batch}:{batch:string}){
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [complete,setComplete]=useState(false);
 const [completedBatch,setCompletedBatch]=useState<string|null>(null);
 async function retry(){
  if(busy||complete)return;
  setMessage('');setBusy(true);
  try{
   const form=new FormData();
   form.set('retryWorkifyBatch',batch);
   const response=await fetch('/api/kpi/import',{method:'POST',body:form});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error??'Importen kunde inte återupptas.');
   setComplete(true);
   if(typeof data.batchId==='string')setCompletedBatch(data.batchId);
   setMessage((data.status==='needs_review'?'Importen är sparad. Vissa rader behöver granskas.':'Importen är sparad.')+
    ' '+Number(data.insertedRows??data.rows??0)+' nya rader. '+(data.reportSyncWarning??''));
  }catch(error){setMessage(error instanceof Error?error.message:'Importen kunde inte återupptas.');}
  finally{setBusy(false);}
 }
 return <div>
  <button className="primary" type="button" disabled={busy||complete} onClick={retry}>{busy?'Läser in originalfilen…':'Återuppta importen'}</button>
  {message&&<p role="status">{message}</p>}
  {completedBatch&&<p><Link href={'/kpi/workify-import?'+new URLSearchParams({batch:completedBatch})}>Granska importen</Link></p>}
 </div>;
}
