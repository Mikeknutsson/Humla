import Link from 'next/link';
import {dashboardNavigation} from '@/lib/hub/dashboard-navigation';
import {KpiCompanyReport} from '@/app/_components/kpi-company-report';
import {KpiMonthlyReport} from '@/app/_components/kpi-monthly-report';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {reviewAccess} from '@/lib/hub/review-access';
export const dynamic='force-dynamic';
export default async function MonthlyMeetingReport({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 if(!await reviewAccess())return <main>Åtkomst saknas.</main>;
 const params=await searchParams,query=new URLSearchParams(Object.entries(params).filter((entry):entry is[string,string]=>typeof entry[1]==='string'));
 query.set('view','monthly');
 const navigation=await dashboardNavigation();
 const canViewCompany=navigation?.access.owner===true;
 const company=canViewCompany&&query.get('vd')==='1';
 const toggle=new URLSearchParams(query);
 if(company)toggle.delete('vd');else toggle.set('vd','1');
 return <KpiDetailShell query={query.toString()}title="Månadsrapport till ledningsgruppen"breadcrumb="Humla Dashboard / Månadsrapport"><div className="content">{canViewCompany&&<p><Link className="secondary" prefetch={false} href={"/kpi/manadsrapport?"+toggle}>{company?"Till avdelningsrapporten":"Öppna VD-översikt"}</Link></p>}{company?<KpiCompanyReport key={query.toString()} query={query.toString()}/>:<KpiMonthlyReport key={query.toString()} query={query.toString()}/>}</div></KpiDetailShell>;
}
