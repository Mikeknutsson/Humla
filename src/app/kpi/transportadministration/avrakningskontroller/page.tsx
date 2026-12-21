import Link from 'next/link';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {dashboardNavigation} from '@/lib/hub/dashboard-navigation';
import {featureVisible} from '@/lib/hub/dashboard-features';
import {settlementLinks} from '@/lib/kpi/settlement-partners';
import {redirect} from 'next/navigation';

export default async function SettlementsPage(){
 const navigation=await dashboardNavigation();
 if(!navigation)redirect('/kpi/login');
 if(!featureVisible(navigation.access,'settlement'))return <p>Åtkomst till avräkningskontroller krävs.</p>;
 return <KpiDetailShell query="" title="Avräkningskontroller" breadcrumb="Humla Dashboard / Transportadministration">
  <div className="content"><section className="panel"><div className="metrics-grid">{settlementLinks.map(({name,href})=>
   <Link key={href} href={href} className="metric-card" prefetch={false}><strong>{name}</strong></Link>)}</div></section></div>
 </KpiDetailShell>;
}
