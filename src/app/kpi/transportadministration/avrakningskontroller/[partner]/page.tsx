import Link from 'next/link';
import {notFound,redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {dashboardNavigation} from '@/lib/hub/dashboard-navigation';
import {featureVisible} from '@/lib/hub/dashboard-features';
import {settlementLinks,settlementsPath} from '@/lib/kpi/settlement-partners';
import FileComparison from './file-comparison';

export default async function PartnerSettlementPage({params}:{params:Promise<{partner:string}>}){
 const {partner}=await params;
 const target=settlementLinks.find(link=>link.href===settlementsPath+'/'+partner);
 if(!target)notFound();
 const navigation=await dashboardNavigation();
 if(!navigation)redirect('/kpi/login');
 if(!featureVisible(navigation.access,'settlement'))return <p>Åtkomst till avräkningskontroller krävs.</p>;
 return <KpiDetailShell query="" title={target.name} breadcrumb="Transportadministration / Avräkningskontroller">
  <div className="content"><p><Link href={settlementsPath} prefetch={false}>Alla avräkningskontroller</Link></p>
  <FileComparison key={partner} partner={target.name}/></div>
 </KpiDetailShell>;
}
