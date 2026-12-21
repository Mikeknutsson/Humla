import Link from 'next/link';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {projectNumberPattern} from '@/lib/hub/waste-report/lookup';
import {validGravelDate} from '@/lib/hub/gravel-report/report';
import {ActivityReport, type ActivityData} from './activity-report';
import styles from './report.module.css';

export const dynamic='force-dynamic';
export const maxDuration=60;
export default async function Page({searchParams}:{searchParams:Promise<{projekt?:string;fran?:string;till?:string}>}){
 const db=await createClient(),{data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
 const {data:allowed}=member?await db.rpc('hub_has_permission',{p_tenant_id:member.tenant_id,p_permission:'kpi.manage'}):{data:false};
 const query=await searchParams;
 const number=typeof query.projekt==='string'?query.projekt.trim():'',from=typeof query.fran==='string'?query.fran:'',to=typeof query.till==='string'?query.till:'';
 let report:ActivityData|null=null,error='';
 if(allowed&&member&&number){
  if(!projectNumberPattern.test(number)||(from&&!validGravelDate(from))||(to&&!validGravelDate(to))||(from&&to&&from>to))error='Ange ett giltigt projektnummer och datumintervall.';
  else{
   const result=await db.rpc('hub_project_activity_report_v1',{p_tenant:member.tenant_id,p_number:number,p_from:from||null,p_to:to||null}).abortSignal(AbortSignal.timeout(25000));
   if(result.error)error='Projektunderlaget kunde inte hämtas. Försök igen.';
   else if(!result.data)error='Projektnumret saknar verifierad projektidentitet i Humla.';
   else report=result.data as ActivityData;
  }
 }
 return <KpiDetailShell title="Projektrapport" query="" breadcrumb="Humla / Verktyg / Projektrapport">
 <div className={`content ${styles.content}`}>
 {!allowed?<section className="panel">Behörighet för KPI-administration krävs.</section>:<>
 <section className={`panel ${styles.noPrint}`}><h2>Hämta utfört arbete</h2>
 <form className={styles.form}><label>Projektnummer<input name="projekt" required maxLength={35} defaultValue={number} placeholder="T.ex. 12664"/></label>
 <label>Från (valfritt)<input type="date" name="fran" defaultValue={from}/></label>
 <label>Till (valfritt)<input type="date" name="till" defaultValue={to}/></label>
 <button className="primary">Hämta projektrapport</button></form>
 {error&&<p role="alert">{error}</p>}
 {!number&&<p>Utan datumbegränsning visas allt tillgängligt underlag för projektet.</p>}</section>
 {report&&<><ActivityReport report={report} from={from} to={to}/>
 <section className={`panel ${styles.noPrint}`}><h2>Fördjupning</h2><div className={styles.links}>
 <Link className="secondary" href={`/kpi/projekt?project=${encodeURIComponent(report.id)}${from&&to?'&from='+from+'&to='+to:''}`}>Projektets ekonomi</Link>
 <Link className="secondary" href="/kpi/transportadministration/avfallsrapport">Avfallsrapport och kvitton</Link>
 <Link className="secondary" href="/kpi/transportadministration/grusrapport">Grusleveranser och vågkvitton</Link></div></section></>}
 </>}
 </div></KpiDetailShell>;
}
