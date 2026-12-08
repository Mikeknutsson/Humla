import {redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {vehicleWeightAccess} from '@/lib/hub/vehicle-weights/data';
import {readCatalog,stockholmDay,uuid} from '@/lib/hub/vehicle-cards/data';
import {VehicleCards} from './workspace';

export const dynamic='force-dynamic';

export default async function Page({searchParams}:{searchParams:Promise<{asset?:string}>}) {
  const access=await vehicleWeightAccess();
  if(access.status==='signed-out')redirect('/kpi/login');
  const query=await searchParams;
  const catalog=access.status==='ready'?await readCatalog(access,stockholmDay()).catch(()=>null):null;
  return <KpiDetailShell title="Fordonsunderlag" query="" breadcrumb="Humla / Verktyg">
    <div className="content">
      {catalog&&access.status==='ready'?
        <VehicleCards assets={catalog.assets} areas={catalog.areas} carriers={catalog.carriers} canManage={access.canManage} initialAsset={uuid(query.asset)?query.asset:undefined}/>:
        <section className="panel"><p role="alert">{access.status==='ready'?'Fordonsregistret är tillfälligt otillgängligt.':'Behörighet för Fordonsvikter krävs.'}</p></section>}
    </div>
  </KpiDetailShell>;
}
