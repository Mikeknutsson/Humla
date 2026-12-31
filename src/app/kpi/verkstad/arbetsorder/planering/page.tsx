import Link from 'next/link';
import {randomUUID} from 'node:crypto';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {featureVisible} from '@/lib/hub/dashboard-features';
import {localWorkshopDay,type WorkspaceData} from '@/lib/hub/workshop-workspace';
import {getWorkspace} from './actions';
import {OperationalWorkspace} from './workshop-board';
import styles from './workspace.module.css';
export const dynamic='force-dynamic';
export const maxDuration=60;
export default async function WorkshopWorkspace({searchParams}:{searchParams:Promise<{case?:string;saved?:string}>}){
 const [result,params]=await Promise.all([getWorkspace(),searchParams]);
 if(!result.allowed)return <main className="content"><p>Du saknar behörighet till Verkstad & maskin. Be administratören tilldela verkstadens arbetsyta.</p><Link href="/kpi">Tillbaka</Link></main>;
 const visible=result.navigation;
 const links=[
  {name:'NeXT-underlag & arbetsorder',href:'/kpi/verkstad/arbetsorder',show:featureVisible(visible,'workorders')},
  {name:'Verkstadslager',href:'/kpi/verkstad/lager',show:featureVisible(visible,'workshop')},
  {name:'Maskinekonomi',href:'/kpi/maskiner',show:featureVisible(visible,'machines')},
  {name:'Fordon & TCO',href:'/kpi/fordon',show:featureVisible(visible,'fleet')},
  {name:'Fordonsunderlag',href:'/kpi/transportadministration/fordonsunderlag',show:featureVisible(visible,'vehicle_cards')},
  {name:'Verkstadsekonomi',href:'/kpi/verkstad',show:featureVisible(visible,'workshop')},
 ].filter(item=>item.show);
 const data=result.data as WorkspaceData|null;
 return <KpiDetailShell title="Verkstad & maskin" breadcrumb="Humla / Verkstad & maskin" query="" backLink={false}>
  <div className={styles.workspace}>
   {result.error||!data?<section className={styles.message} role="alert">Verkstadsunderlaget gick inte att hämta. <Link href="/kpi/verkstad/arbetsorder/planering">Försök igen →</Link></section>:
    <OperationalWorkspace key={(params.case??'')+':'+(data.cases.find(c=>c.order_id===params.case)?.revision??'')} data={data} today={localWorkshopDay(new Date().toISOString())!} requestId={randomUUID()} initialCase={params.case} saved={params.saved==='1'}/>}
   {links.length>0&&<section><h3 className={styles.sectionTitle}>Anslutna Humla-funktioner</h3><div className={styles.shortcuts}>{links.map(link=><Link key={link.href} prefetch={false} href={link.href} className={styles.shortcut}><strong>{link.name} <span>→</span></strong></Link>)}</div></section>}
  </div>
 </KpiDetailShell>;
}
