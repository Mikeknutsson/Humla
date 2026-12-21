import {redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {stockholmDate} from '@/lib/hub/material-price-bank';
import {transportDocumentAccess} from '@/lib/hub/transport-document/access';
import {transportWorkspaceAccess} from '@/lib/hub/transport-workspace-access';
import {GravelReportForm} from './report-form';

export const dynamic = 'force-dynamic';

export default async function Page({searchParams}:{searchParams:Promise<{projekt?:string;fran?:string;till?:string}>}) {
  const query=await searchParams;
  const access = await transportDocumentAccess();
  if (access.status === 'signed-out') redirect('/kpi/login');
  const canUse = access.status === 'ready' &&
    (access.canManage || await transportWorkspaceAccess(access.db,access.tenantId));

  return <KpiDetailShell title="Leveransrapport grusmaterial" query="" breadcrumb="Humla / Transportledning">
    {canUse && access.status === 'ready'
      ? <GravelReportForm today={stockholmDate()} profileName={access.profileName} initialNumber={typeof query.projekt==='string'?query.projekt.slice(0,35):''} initialFrom={typeof query.fran==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(query.fran)?query.fran:''} initialTo={typeof query.till==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(query.till)?query.till:''}/>
      : <div className="content"><section className="panel"><p>Behörighet för Transportledning krävs.</p></section></div>}
  </KpiDetailShell>;
}
