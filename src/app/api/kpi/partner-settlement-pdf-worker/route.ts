import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {readPartnerSettlementPdf} from '@/lib/kpi/partner-settlement-pdf';

export const runtime='nodejs';
export const maxDuration=30;

export async function POST(request:Request){
 const key=request.headers.get('x-humla-worker-key');
 const sha=request.headers.get('x-sha256');
 if(!key||key.length<32)return Response.json({error:'Unauthorized'},{status:401});
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,{auth:{persistSession:false}});
 const {data:allowed}=await db.rpc('hub_stena_verify_pdf_worker',{p_key:key});
 if(!allowed)return Response.json({error:'Unauthorized'},{status:401});
 if(!sha||! /^[a-f0-9]{64}$/.test(sha))return Response.json({error:'Invalid evidence'},{status:400});
 const bytes=new Uint8Array(await request.arrayBuffer());
 if(!bytes.length||bytes.length>4*1024*1024||createHash('sha256').update(bytes).digest('hex')!==sha){
  return Response.json({error:'Invalid document hash or size'},{status:400});
 }
 try{return Response.json(await readPartnerSettlementPdf(bytes));}
 catch(error){return Response.json({parseError:error instanceof Error?error.message:'Originalfilen kunde inte tolkas.'});}
}
