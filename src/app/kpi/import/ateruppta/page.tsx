import Link from 'next/link';
import {reviewAccess} from '@/lib/hub/review-access';
import {WorkifyRetry} from './workify-retry';

export const dynamic='force-dynamic';
export default async function RetryWorkifyPage({searchParams}:{searchParams:Promise<{batch?:string}>}){
 const access=await reviewAccess();
 if(!access)return <main className="content"><p>Åtkomst saknas.</p></main>;
 const {data:allowed}=await access.db.rpc('hub_has_permission',{p_tenant_id:access.tenantId,p_permission:'kpi.manage'});
 const {batch}=await searchParams;
 if(!allowed||typeof batch!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(batch))return <main className="content"><p>Ingen tillgänglig import vald.</p></main>;
 const {data:row}=await access.db.from('kpi_import_batches').select('file_name')
  .eq('id',batch).eq('tenant_id',access.tenantId).eq('status','failed').eq('data_kind','revenue').maybeSingle();
 return <main className="content">
  <section className="panel">
   <h1>Återuppta Workify-import</h1>
   {row?.file_name.toLowerCase().startsWith('workify')?<><p>{row.file_name}</p><WorkifyRetry batch={batch}/></>:
    <p>Hittade ingen avbruten Workify-import.</p>}
   <p><Link href="/kpi?view=importhistorik" prefetch={false}>Visa importhistoriken</Link></p>
  </section>
 </main>;
}
