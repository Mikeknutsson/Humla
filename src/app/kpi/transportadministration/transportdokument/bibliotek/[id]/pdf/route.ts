import {transportDocumentAccess} from '@/lib/hub/transport-document/access';
import {readTransportArchivePdf} from '@/lib/hub/transport-document/archive';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 const access=await transportDocumentAccess();
 if(access.status!=='ready')return new Response('Behörighet saknas.',{status:access.status==='signed-out'?401:403});
 const {id}=await params;
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))return new Response('Dokumentet finns inte.',{status:404});
 try {
  const saved=await readTransportArchivePdf(access,id);
  if(!saved)return new Response('Dokumentet finns inte.',{status:404});
  const download=new URL(request.url).searchParams.get('download')==='1';
  return new Response(Uint8Array.from(saved.bytes),{headers:{
   'Content-Type':'application/pdf','Content-Disposition':(download?'attachment':'inline')+'; filename="Transportdokument-'+saved.number+'.pdf"',
   'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  }});
 }catch{return new Response('Dokumentet kunde inte hämtas.',{status:500});}
}
