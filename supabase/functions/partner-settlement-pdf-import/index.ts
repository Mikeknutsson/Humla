import {createClient} from 'https://esm.sh/@supabase/supabase-js@2';

const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});

Deno.serve(async request=>{
 const key=request.headers.get('x-humla-worker-key');
 if(request.method!=='POST'||!key)return Response.json({error:'Unauthorized'},{status:401});
 const check=await db.rpc('hub_verify_worker_key',{p_key:key});
 if(check.error||!check.data)return Response.json({error:'Unauthorized'},{status:401});

 const pending=await db.rpc('hub_partner_settlement_pdf_pending_v1');
 if(pending.error)return Response.json({error:'Queue unavailable'},{status:503});
 let stored=0,failed=0;
 for(const item of pending.data??[]){
  try{
   const file=await db.storage.from('hub-documents').download(item.storage_reference);
   if(file.error||!file.data)throw Error('Document unavailable');
   const response=await fetch('https://humla-humla.vercel.app/api/kpi/partner-settlement-pdf-worker',{
    method:'POST',headers:{'Content-Type':'application/pdf','x-humla-worker-key':key,'x-sha256':item.sha256},
    body:file.data,signal:AbortSignal.timeout(22000),
   });
   if(!response.ok)throw Error('Extraction unavailable');
   const result=await response.json();
   if(result.parseError){failed++;await db.rpc('hub_partner_settlement_pdf_failed_v1',{p_attachment:item.id});console.warn('Partner settlement PDF requires review',{id:item.id});continue;}
   const saved=await db.rpc('hub_partner_settlement_pdf_store_v1',{p_attachment:item.id,p_result:result});
   if(saved.error)throw Error(saved.error.code);
   stored+=Number(saved.data)>0?1:0;
  }catch{failed++;}
 }
 const queue=await db.rpc('hub_partner_settlement_queue_kpi_v1');
 return Response.json({stored,failed,queued:queue.data??0});
});
