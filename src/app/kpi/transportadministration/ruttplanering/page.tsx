import {transportWorkspaceAccess} from '@/lib/hub/transport-workspace-access';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {GoogleMapsProvider} from '@/app/_components/google-maps-provider';
import {readGoogleMapsConfig} from '@/lib/hub/google-maps-config';
import {stockholmDate} from '@/lib/hub/material-price-bank';
import {readRoutePlanner} from '@/lib/hub/route-planner-server';
import RoutePlannerWorkspace from './workspace';

export const dynamic='force-dynamic';

export default async function RoutePlanningPage(){
 const db=await createClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id,role')
   .eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
 const permitted=member&&['owner','supervisor','transport_admin'].includes(member.role);
 const today=stockholmDate();
 const [routeData,maps,transportOnly]=permitted?await Promise.all([
   readRoutePlanner(db,member.tenant_id,today),
   readGoogleMapsConfig(db,member.tenant_id),
   transportWorkspaceAccess(db,member.tenant_id),
 ]):[null,null,false];

 return <KpiDetailShell query="" title="Ruttplanerare" breadcrumb="Humla / Transportledning"
   transportAdministration={permitted?'route-planning':false} personal={!permitted||transportOnly}>
   {routeData?<GoogleMapsProvider browserKey={maps?.browserKey??null}>
     <RoutePlannerWorkspace data={routeData} today={today}/>
   </GoogleMapsProvider>:<div className="content"><section className="panel">
     <p>Behörighet saknas för körningsbanken.</p>
   </section></div>}
 </KpiDetailShell>;
}