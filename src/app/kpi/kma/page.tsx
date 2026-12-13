import {redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {createClient} from '@/lib/supabase/server';
import {KmaWorkspace,type KmaReport} from './workspace';

export const dynamic='force-dynamic';

export default async function KmaPage() {
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) redirect('/kpi/login');
  const {data:member}=await db.from('hub_tenant_members').select('tenant_id,role')
    .eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
  if(!member) return <KpiDetailShell title="KMA" breadcrumb="Humla / Kvalitet, miljö och arbetsmiljö" query="">
    <div className="content"><section className="panel"><h2>Åtkomst saknas</h2><p>Du saknar en aktiv Humla-arbetsyta.</p></section></div>
  </KpiDetailShell>;

  const {data:reports,error}=await db.from('kma_reports')
    .select('id,kind,title,description,occurred_on,project_ref,site,vehicle_ref,severity,status,checklist,action_plan,responsible,due_on,created_at,updated_at,reported_by,closed_at')
    .eq('tenant_id',member.tenant_id).order('created_at',{ascending:false}).limit(300);
  const canManage=['owner','supervisor','admin'].includes(member.role);
  return <KpiDetailShell title="KMA" breadcrumb="Humla / Kvalitet · Miljö · Arbetsmiljö" query="" backLink={false}>
    <KmaWorkspace initialReports={(reports??[]) as KmaReport[]} canManage={canManage} userId={user.id}
      loadError={error?'KMA-registreringar kunde inte hämtas. Kontrollera databasanslutningen.':null}/>
  </KpiDetailShell>;
}
