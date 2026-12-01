import {redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {stockholmDate} from '@/lib/hub/material-price-bank';
import {transportDocumentAccess} from '@/lib/hub/transport-document/access';
import {transportWorkspaceAccess} from '@/lib/hub/transport-workspace-access';
import {WasteReportForm} from './report-form';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const access = await transportDocumentAccess();
  if (access.status === 'signed-out') redirect('/kpi/login');

  const canManage = access.status === 'ready' && access.canManage;
  const canUse = access.status === 'ready' &&
    (canManage || await transportWorkspaceAccess(access.db,access.tenantId));

  return <KpiDetailShell title="Skapa Avfallsrapport" query="" breadcrumb="Humla / Transportledning"
    transportAdministration={canUse ? 'waste-report' : false} personal={!canManage}>
    {canUse && access.status === 'ready'
      ? <WasteReportForm today={stockholmDate()} profileName={access.profileName}/>
      : <div className="content"><section className="panel"><p>Behörighet för Transportledning krävs för att skapa avfallsrapporter.</p></section></div>}
  </KpiDetailShell>;
}
