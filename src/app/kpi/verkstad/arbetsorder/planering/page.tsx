import Link from 'next/link';
import {Suspense} from 'react';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {reviewAccess} from '@/lib/hub/review-access';
import {dashboardNavigation} from '@/lib/hub/dashboard-navigation';
import {featureVisible} from '@/lib/hub/dashboard-features';
import {localWorkshopDay,shiftDay,type WorkspaceOrder} from '@/lib/hub/workshop-workspace';
import {WorkshopBoard} from './workshop-board';
import styles from './workspace.module.css';

export const dynamic='force-dynamic';
export const maxDuration=60;
const route='/kpi/verkstad/arbetsorder/planering';

export default async function WorkshopWorkspace(){
 const [access,navigation]=await Promise.all([reviewAccess(),dashboardNavigation()]);
 if(!access||!navigation||!featureVisible(navigation.access,'workorders'))return <main className="content"><p>Du saknar behörighet till verkstadens arbetsyta.</p></main>;
 const visible=navigation.access;
 const links=[
  {name:'Arbetsorder',desc:'Tid, artiklar och NeXT-underlag',href:'/kpi/verkstad/arbetsorder',show:true},
  {name:'Verkstadslager',desc:'Artiklar, saldo och uttag',href:'/kpi/verkstad/lager',show:featureVisible(visible,'workshop')},
  {name:'Maskiner',desc:'Maskinutfall och nyttjande',href:'/kpi/maskiner',show:featureVisible(visible,'machines')},
  {name:'Fordon & TCO',desc:'Fordonskostnader och uppföljning',href:'/kpi/fordon',show:featureVisible(visible,'fleet')},
  {name:'Fordonsunderlag',desc:'Tekniska fordonsuppgifter',href:'/kpi/transportadministration/fordonsunderlag',show:featureVisible(visible,'vehicle_cards')},
  {name:'Verkstadsekonomi',desc:'Resultat och kostnader · KST 40',href:'/kpi/verkstad',show:featureVisible(visible,'workshop')},
 ].filter(item=>item.show);
 return <KpiDetailShell title="Verkstad & maskin" breadcrumb="Humla / Verkstad & maskin" query="" backLink={false}>
  <div className={styles.workspace}>
   <header className={styles.header}>
    <div><p className={styles.eyebrow}>OPERATIV ARBETSYTA</p><h2>Planeringstavla</h2><p>Alla öppna arbetsordrar, planering och senaste avslutade jobb.</p></div>
    <Link prefetch={false} href="/kpi/verkstad/arbetsorder" className={styles.primary}>Arbetsorder & underlag →</Link>
   </header>
   <Suspense fallback={<div className={styles.message} role="status">Hämtar verkstadsplaneringen från Humla Hub…</div>}>
    <BoardData access={access}/>
   </Suspense>
   <section aria-label="Övriga verkstadsfunktioner">
    <h3 className={styles.sectionTitle}>Gå direkt till</h3>
    <div className={styles.shortcuts}>{links.map(link=><Link key={link.href} prefetch={false} href={link.href} className={styles.shortcut}>
     <strong>{link.name} <span aria-hidden="true">→</span></strong><small>{link.desc}</small>
    </Link>)}</div>
   </section>
  </div>
 </KpiDetailShell>;
}

async function BoardData({access}:{access:NonNullable<Awaited<ReturnType<typeof reviewAccess>>>}){
 const today=localWorkshopDay(new Date().toISOString())!;
 // Read all open orders irrespective of the selected KPI period, and all recent closures.
 // Query a UTC margin then apply the exact Swedish calendar in the group helper.
 const cutoff=shiftDay(today,-30)+'T00:00:00Z';
 const rows:WorkspaceOrder[]=[];
 try{
  for(let offset=0;;offset+=500){
   const {data,error}=await access.db.from('hub_workshop_workorders')
    .select('id,order_number,title,description,vehicle,planned_start,planned_end,completed_at,linked_fault_count,location,updated_at')
    .eq('tenant_id',access.tenantId)
    .or('completed_at.is.null,completed_at.gte.'+cutoff)
    .order('id').range(offset,offset+499)
    .abortSignal(AbortSignal.timeout(10000))
    .overrideTypes<WorkspaceOrder[],{merge:false}>();
   if(error)throw new Error(error.message);
   rows.push(...(data??[]));
   if(!data||data.length<500)break;
  }
 }catch(error){
  console.error('[workshop-workspace]',error instanceof Error?error.message:'Unknown error');
  return <section className={styles.message} role="alert"><strong>Arbetsordrarna kunde inte hämtas.</strong> Inga antal visas vid läsfel. <Link prefetch={false} href={route}>Försök igen →</Link></section>;
 }
 return <WorkshopBoard orders={rows} today={today}/>;
}
