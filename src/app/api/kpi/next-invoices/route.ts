import {createHash,randomUUID} from 'node:crypto';
import {createClient} from '@/lib/supabase/server';
import {readNextInvoiceFile} from '@/lib/kpi/next-invoice-file';
import {previewNextInvoiceProjects} from '@/lib/kpi/next-invoice-projects';
import {mimeForFile} from '@/lib/kpi/parser';

export const runtime='nodejs';

export async function POST(request:Request) {
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'Ogiltigt ursprung.'},{status:403});
 const db=await createClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)return Response.json({error:'Logga in först.'},{status:401});
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
 if(!member)return Response.json({error:'Aktiv arbetsyta saknas.'},{status:403});
 const {data:allowed}=await db.rpc('hub_has_permission',{p_tenant_id:member.tenant_id,p_permission:'kpi.manage'});
 if(!allowed)return Response.json({error:'Importbehörighet saknas.'},{status:403});
 try {
  const form=await request.formData();
  const file=form.get('file'),mode=form.get('mode');
  if(!(file instanceof File)||!/\.(xlsx?|csv|pdf)$/i.test(file.name)||file.size>4_000_000||file.name.length>200)
   return Response.json({error:'Välj Excel, CSV eller en PDF på högst 4 MB.'},{status:400});
  if(mode!=='preview'&&mode!=='import'&&mode!=='add_project')return Response.json({error:'Ogiltig importåtgärd.'},{status:400});
  const rows=await readNextInvoiceFile(file);
  if(mode==='add_project'){
   const project=form.get('project'),name=form.get('project_name');
   if(typeof project!=='string'||typeof name!=='string'||!rows.some(row=>row.project_number===project))
    return Response.json({error:'Välj projektnumret från fakturafilen och skriv projektnamnet.'},{status:422});
   const {error}=await db.rpc('hub_next_invoice_add_project_v1',{t:member.tenant_id,p_number:project,p_name:name});
   if(error)return Response.json({error:error.code==='22023'?error.message:'Projektet kunde inte läggas till.'},{status:422});
  }
  if(mode!=='import')return Response.json(await previewNextInvoiceProjects(db,member.tenant_id,rows));
  const bytes=new Uint8Array(await file.arrayBuffer());
  const id=randomUUID(),hash=createHash('sha256').update(bytes).digest('hex');
  const path=`${member.tenant_id}/${id}/${file.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-120)}`;
  const bucket=db.storage.from('kpi-imports');
  const stored=await bucket.upload(path,bytes,{contentType:mimeForFile(file),upsert:false});
  if(stored.error)return Response.json({error:'Originalfilen kunde inte sparas.'},{status:500});
  const {data,error}=await db.rpc('hub_next_invoice_upload',{t:member.tenant_id,p_id:id,p_file:file.name,p_hash:hash,p_path:path,p_rows:rows});
  if(error){
   if(['22023','23505','23514','42501'].includes(error.code))await bucket.remove([path]);
   return Response.json({error:error.code==='22023'?error.message:'Importen kunde inte bekräftas. Kontrollera importhistoriken.'},{status:422});
  }
  if(data?.duplicate)await bucket.remove([path]);
  return Response.json(data);
 } catch(error) {
  return Response.json({error:error instanceof Error?error.message:'NeXT-filen kunde inte läsas.'},{status:422});
 }
}
