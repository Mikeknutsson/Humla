import {createClient} from '@supabase/supabase-js';
import {parseStenaSelfInvoice} from '@/lib/hub/stena-self-invoice';
import {createHash} from 'node:crypto';
export const runtime='nodejs';
export const maxDuration=30;
export async function POST(req:Request){
 const key=req.headers.get('x-humla-worker-key');
 if(!key||key.length<32)return Response.json({error:'Unauthorized'},{status:401});
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,{auth:{persistSession:false}});
 const {data:allowed}=await db.rpc('hub_stena_verify_pdf_worker',{p_key:key});
 if(!allowed)return Response.json({error:'Unauthorized'},{status:401});
 const invoice=req.headers.get('x-invoice')??'',hash=req.headers.get('x-sha256')??'';
 if(!/^\d{5,16}$/.test(invoice)||!/^[a-f0-9]{64}$/.test(hash))return Response.json({error:'Invalid evidence'},{status:400});
 try{
  const bytes=new Uint8Array(await req.arrayBuffer());
  if(bytes.length>4*1024*1024||createHash('sha256').update(bytes).digest('hex')!==hash)return Response.json({error:'Invalid document hash or size'},{status:400});
  await import('pdf-parse/worker');
  const {PDFParse}=await import('pdf-parse');
  const pdf=new PDFParse({data:bytes});
  try {const result=await pdf.getText();return Response.json(parseStenaSelfInvoice(result.text,invoice));}
  catch(e){return Response.json({parseError:e instanceof Error?e.message:'PDF kunde inte tolkas'});}
  finally{await pdf.destroy();}
 }catch{return Response.json({error:'PDF extraction temporary error'},{status:503});}
}
