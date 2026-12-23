import {yardAccess} from '@/lib/hub/sortergard-server';
export const dynamic='force-dynamic';
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
 const access=await yardAccess();
 if(!access)return new Response('Behörighet saknas.',{status:403});
 const {id}=await params;
 if(!/^[a-f0-9-]{36}$/i.test(id))return new Response('Ogiltigt dokument.',{status:400});
 const {data:analysis,error}=await access.db.from('hub_fill_analyses').select('filename,storage_path').not('site_id','is',null).eq('id',id).eq('tenant_id',access.tenantId).maybeSingle();
 if(error||!analysis)return new Response('Analysrapporten saknas.',{status:404});
 const {data,error:downloadError}=await access.db.storage.from('fill-analyses').download(analysis.storage_path);
 if(downloadError||!data)return new Response('PDF-filen kunde inte hämtas.',{status:404});
 return new Response(data,{headers:{'Content-Type':'application/pdf','Content-Disposition':"inline; filename*=UTF-8''"+encodeURIComponent(analysis.filename),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
