import {redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {stockholmDate} from '@/lib/hub/material-price-bank';
import {readVehicleWeights,vehicleWeightAccess} from '@/lib/hub/vehicle-weights/data';
import {VehicleWeights} from './workspace';

export const dynamic='force-dynamic';

export default async function Page() {
  const access=await vehicleWeightAccess();
  if (access.status==='signed-out') redirect('/kpi/login');
  const workspace=access.status==='ready' ? await readVehicleWeights(access).catch(()=>null) : null;
  return <KpiDetailShell title="Fordonsvikter" query="" breadcrumb="Humla / Transportledning"
    transportAdministration={access.status==='ready' ? 'vehicle-weights' : false} personal={access.status!=='ready'||!access.canManage}>
    {workspace && access.status==='ready' ? <VehicleWeights workspace={workspace} canManage={access.canManage} today={stockholmDate()}/> :
      <div className="content"><section className="panel"><p role="alert">{access.status==='ready' ?
        'Fordonsunderlaget är tillfälligt otillgängligt.' : 'Behörighet för Transportledning krävs.'}</p></section></div>}
  </KpiDetailShell>;
}
