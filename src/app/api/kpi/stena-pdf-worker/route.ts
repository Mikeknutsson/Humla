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
  await import('pdf-parse');
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task=getDocument({data:bytes,isEvalSupported:false,useSystemFonts:true});
  try {
   const doc=await task.promise;
   if(doc.numPages>100)throw Error('Självfakturan har för många sidor.');
   const rows:string[]=[];
   for(let p=1;p<=doc.numPages;p++){
    const page=await doc.getPage(p),text=await page.getTextContent();
    const items=text.items.flatMap(i=>'str' in i&&i.str.trim()?[{s:i.str.trim(),x:i.transform[4],y:i.transform[5],width:i.width}]:[]).sort((a,b)=>b.y-a.y||a.x-b.x);
    const lines:typeof items[]=[];
    for(const item of items){const last=lines.at(-1);if(last&&Math.abs(last[0].y-item.y)<=2)last.push(item);else lines.push([item]);}
    for(const line of lines){
     const cells:typeof items=[];
     for(const i of line.sort((a,b)=>a.x-b.x)){const last=cells.at(-1);if(last&&i.x-last.x-last.width<=3){last.s+=' '+i.s;last.width=Math.max(last.width,i.x+i.width-last.x);}else cells.push({...i});}
     rows.push(cells.map(i=>i.s).join('  '));
    }
    page.cleanup();
   }
   return Response.json(parseStenaSelfInvoice(rows.join('\n'),invoice));
  }catch(e){return Response.json({parseError:e instanceof Error?e.message:'PDF kunde inte tolkas'});}
  finally{await task.destroy();}
 }catch{return Response.json({error:'PDF extraction temporary error'},{status:503});}
}
