import {Calculator, ClipboardCheck, Clock3, Database, FileSpreadsheet, FileText, PackageCheck, Recycle, Route, Scale, Truck} from 'lucide-react';
import type {DashboardAccess} from '@/lib/hub/dashboard-navigation';
import {featureForRequest,featureVisible} from '@/lib/hub/dashboard-features';
import {settlementsPath} from '@/lib/kpi/settlement-partners';
import {transportPaths as paths} from '@/lib/kpi/transport-paths';

export function dashboardToolGroups(access: DashboardAccess) {
  return [
    {label:'Transportledning',icon:Truck,links:[
      {href:paths.overtime,label:'Övertid',description:'Följ chaufförernas registrerade övertid mot avtalsgränserna.',icon:Clock3,visible:access.transport},
      {href:paths.vehicleCards,label:'Fordonsunderlag',description:'Skapa fordonskort, PDF och Excel med verifierade fordonsuppgifter.',icon:FileText,visible:access.weights},
      {href:paths.weights,label:'Fordonsvikter',description:'Beräkna lastkapacitet för bil och släp på BK1 och BK4.',icon:Scale,visible:access.weights},
      {href:paths.route,label:'Ruttplanerare',description:'Planera körningar och rutter.',icon:Route,visible:access.route},
      {href:paths.tonPrice,label:'Tonpriskalkyl',description:'Räkna fram tonpris för material och transport.',icon:Calculator,visible:access.tonPrice},
      {href:paths.document,label:'Transportdokument',description:'Skapa och skriv ut transportdokument.',icon:FileText,visible:access.documents},
      {href:paths.priceBank,label:'Prisbank',description:'Hantera priser för material och mottagning.',icon:Database,visible:access.transport},
    ]},
    {label:'Transportadministration',icon:ClipboardCheck,links:[
      {href:settlementsPath,label:'Avräkningskontroller',description:'Stena, Björklunds grus och Flexilast.',icon:ClipboardCheck,visible:access.transport},
      {href:paths.material,label:'Materialkontroll Johanssons',description:'Kontrollera materialleveranser och priser.',icon:PackageCheck,visible:access.transport},
      {href:paths.projectActivity,label:'Projektrapport',description:'Sammanställ utförda transporter, material och NeXT-resurser per projektnummer.',icon:FileSpreadsheet,visible:access.manage&&access.read},
    ]},
    {label:'Återvinning',icon:Recycle,links:[
      {href:'/kpi/verktyg/analystolkare',label:'Analystolkare',description:'Tolka laboratorierapporter, jämför halter och spara analyser.',icon:FileText,visible:access.manage},
      {href:paths.waste,label:'Skapa avfallsrapport',description:'Sammanställ projektets avfall och vågkvitton.',icon:FileSpreadsheet,visible:access.waste},
    ]},
  ].map(group=>({...group,links:group.links.filter(tool=>{const feature=featureForRequest(tool.href,new URLSearchParams());return tool.visible&&(!feature||featureVisible(access,feature));})})).filter(group=>group.links.length>0);
}
