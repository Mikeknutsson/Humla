'use server';
import {redirect} from 'next/navigation';
import {reviewAccess} from '@/lib/hub/review-access';
import {loadNextResourceFile} from '@/lib/kpi/next-resource-source';
import {readNextArticleFile} from '@/lib/kpi/next-article-file';
import {saveNextResourceRows} from '@/lib/kpi/next-resource-journal';
export async function backfillResourceJournal(form:FormData){
 const id=String(form.get('batch')??'');
 if(!/^[a-f0-9-]{36}$/i.test(id))return;
 const access=await reviewAccess();
 if(!access||!(await access.db.rpc('hub_has_permission',{p_tenant_id:access.tenantId,p_permission:'kpi.manage'})).data)return;
 const {data:batch}=await access.db.from('kpi_import_batches').select('id,file_hash,storage_path,row_count').eq('id',id).eq('tenant_id',access.tenantId).eq('data_kind','next_articles').eq('status','completed').maybeSingle();
 if(!batch?.file_hash)redirect('/kpi/resursuppfoljning/journal?batch='+id+'&failure=1');
 try{
  const parsed=readNextArticleFile(await loadNextResourceFile(access,batch),{includeResources:true});
  if(parsed.resourceRows.length!==batch.row_count)throw Error('Count mismatch');
  await saveNextResourceRows(access.db,access.tenantId,id,batch.file_hash,parsed.resourceRows);
 }catch{redirect('/kpi/resursuppfoljning/journal?batch='+id+'&failure=1');}
 redirect('/kpi/resursuppfoljning/journal?batch='+id);
}
