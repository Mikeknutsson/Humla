import Link from 'next/link';
import {WorkshopIssueForm,type IssueItem} from './workshop-issue-form';
import {workshopIssueAccess} from '@/lib/hub/workshop-issue-access';

export const dynamic='force-dynamic';

export default async function WorkshopIssuePage(){
 const access=await workshopIssueAccess();
 if(!access)return <main className="content"><h1>Lageruttag</h1><p>Be lageransvarig om åtkomst till verkstadslagret.</p></main>;
 const {data,error}=await access.db.rpc('hub_workshop_stock_issue_items_v1',{t:access.tenantId});
 return <main className="content" style={{maxWidth:650,margin:'0 auto'}}>
  <section className="panel">
   <h1>Plocka från verkstadslagret</h1>
   {error?.code==='42501'?<p>Be lageransvarig aktivera lageruttag för ditt konto.</p>:
    error?<p role="alert">Lagret kunde inte hämtas. Ladda om sidan.</p>:
    <WorkshopIssueForm items={(data??[]) as IssueItem[]}/>}
   <p><Link href="/kpi/verkstad/lager" prefetch={false}>Verkstadens lageröversikt</Link></p>
  </section>
 </main>;
}
