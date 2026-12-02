import {Calculator, Route, Scale} from 'lucide-react';
import type {DashboardAccess} from '@/lib/hub/dashboard-navigation';
import {transportPaths as paths} from '@/lib/kpi/transport-paths';

export function dashboardTools(access: DashboardAccess) {
  return [
    {href:paths.weights,label:'Fordonsvikter',description:'Beräkna lastkapacitet för bil och släp på BK1 och BK4.',icon:Scale,visible:access.weights},
    {href:paths.route,label:'Ruttplanerare',description:'Planera körningar och rutter.',icon:Route,visible:access.route},
    {href:paths.tonPrice,label:'Tonpriskalkyl',description:'Räkna fram tonpris för material och transport.',icon:Calculator,visible:access.tonPrice},
  ].filter(tool=>tool.visible);
}
