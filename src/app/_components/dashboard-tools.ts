import {Calculator, ClipboardCheck, Database, FileSpreadsheet, FileText, PackageCheck, Recycle, Route, Scale, Truck} from 'lucide-react';
import type {DashboardAccess} from '@/lib/hub/dashboard-navigation';
import {transportPaths as paths} from '@/lib/kpi/transport-paths';

export function dashboardToolGroups(access: DashboardAccess) {
  return [
    {label:'Transportledning',icon:Truck,links:[
      {href:paths.vehicleCards,label:'Fordonsunderlag',description:'Skapa fordonskort, PDF och Excel med verifierade fordonsuppgifter.',icon:FileText,visible:access.weights},
      {href:paths.weights,label:'Fordonsvikter',description:'Beräkna lastkapacitet för bil och släp på BK1 och BK4.',icon:Scale,visible:access.weights},
      {href:paths.route,label:'Ruttplanerare',description:'Planera körningar och rutter.',icon:Route,visible:access.route},
      {href:paths.tonPrice,label:'Tonpriskalkyl',description:'Räkna fram tonpris för material och transport.',icon:Calculator,visible:access.tonPrice},
      {href:paths.document,label:'Transportdokument',description:'Skapa och skriv ut transportdokument.',icon:FileText,visible:access.documents},
      {href:paths.priceBank,label:'Prisbank',description:'Hantera priser för material och mottagning.',icon:Database,visible:access.transport},
    ]},
    {label:'Transportadmin',icon:ClipboardCheck,links:[
      {href:paths.settlement,label:'Avräkningskontroll',description:'Stäm av körningar mot avräkningar.',icon:ClipboardCheck,visible:access.transport},
      {href:paths.material,label:'Materialkontroll Johanssons',description:'Kontrollera materialleveranser och priser.',icon:PackageCheck,visible:access.transport},
      {href:paths.gravel,label:'Leveransrapport grusmaterial',description:'Sammanställ leveranser av grusmaterial.',icon:FileSpreadsheet,visible:access.waste},
    ]},
    {label:'Återvinning',icon:Recycle,links:[
      {href:'/kpi/sortergarden/mark-bygg',label:'Mark & Bygg',description:'Skapa månadsunderlag för fakturering och Miljöförbundet.',icon:FileSpreadsheet,visible:access.manage},
      {href:paths.waste,label:'Skapa avfallsrapport',description:'Sammanställ projektets avfall och vågkvitton.',icon:FileSpreadsheet,visible:access.waste},
    ]},
  ].map(group=>({...group,links:group.links.filter(tool=>tool.visible)})).filter(group=>group.links.length>0);
}
