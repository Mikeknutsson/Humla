import 'server-only';
import type {ResourceRow} from './next-article-file';
import type {createClient} from '@/lib/supabase/server';
export async function saveNextResourceRows(db:Awaited<ReturnType<typeof createClient>>,tenant:string,batch:string,hash:string,rows:ResourceRow[]){
 let count=0;
 for(let start=0;start<rows.length;start+=500){
  const {data,error}=await db.rpc('hub_next_resource_save_v1',{p_tenant:tenant,p_batch:batch,p_hash:hash,p_rows:rows.slice(start,start+500)});
  if(error)throw Error(error.code??'Resource save failed');
  count=Number(data);
 }
 if(count!==rows.length)throw Error('Resource row count mismatch');
 return count;
}
