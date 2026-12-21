import {createClient} from "https://esm.sh/@supabase/supabase-js@2";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
Deno.serve(async req=>{
 const key=req.headers.get("x-humla-worker-key");
 if(req.method!=="POST"||!key)return Response.json({error:"Unauthorized"},{status:401});
 const check=await db.rpc("hub_verify_worker_key",{p_key:key});
 if(check.error||!check.data)return Response.json({error:"Unauthorized"},{status:401});
 const pending=await db.rpc("hub_stena_pdf_pending");
 if(pending.error)return Response.json({error:"Queue unavailable"},{status:503});
 let stored=0,failed=0;
 for(const item of pending.data??[]){
  try{
   const file=await db.storage.from("hub-documents").download(item.storage_reference);
   if(file.error||!file.data)throw Error("Download failed");
   const result=await fetch("https://humla-humla.vercel.app/api/kpi/stena-pdf-worker",{method:"POST",headers:{"x-humla-worker-key":key,"x-invoice":item.filename.split(".")[0],"x-sha256":item.sha256,"Content-Type":"application/pdf"},body:file.data,signal:AbortSignal.timeout(20000)});
   if(!result.ok)throw Error("Extraction unavailable");
   const parsed=await result.json();
   const save=await db.rpc("hub_stena_pdf_store",{p_id:item.id,p_date:parsed.paymentDate??null,p_net:parsed.netAmount??null,p_lines:parsed.lines??[],p_error:parsed.parseError??null});
   if(save.error)throw Error("Store failed");stored++;
  }catch{failed++;}
 }
 return Response.json({stored,failed});
});
