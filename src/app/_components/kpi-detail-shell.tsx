import Link from 'next/link';
import {ArrowLeft} from 'lucide-react';
import {featureVisible} from '@/lib/hub/dashboard-features';
import {availableWorkspace,dashboardNavigation} from '@/lib/hub/dashboard-navigation';
import styles from './kpi-detail-shell.module.css';
import {DashboardSidebar} from './dashboard-sidebar';
import {KpiWorkspace,KpiSidebarToggle} from './kpi-workspace';

export async function KpiDetailShell({
 query,children,title='Kostnader & underlag',breadcrumb='Humla Dashboard / Transport / Underlag',backLink=true,
}:{
 query:string;children:React.ReactNode;title?:string;breadcrumb?:string;backLink?:boolean;
}) {
 const navigation=await dashboardNavigation();
 const p=new URLSearchParams(query);
 for(const k of ['level','grain','page','view','auth_retry']) p.delete(k);
 p.set('view','kpi');
 const back=navigation && (featureVisible(navigation.access,"units")?`/kpi?${p}`:availableWorkspace(navigation.access));
 return <div className="kpi-app"><KpiWorkspace hasSidebar={Boolean(navigation)}>
  {navigation&&<DashboardSidebar userName={navigation.userName} access={navigation.access} query={query}/>}
  <main className={styles.main}>
   <header className="topbar">
    {navigation&&<KpiSidebarToggle/>}
    <div><span className="breadcrumb">{breadcrumb}</span><h1>{title}</h1></div>
    {back && backLink && <Link href={back} prefetch={false} className="secondary"><ArrowLeft size={16}/>Tillbaka till arbetsytan</Link>}
   </header>
   {children}
  </main>
 </KpiWorkspace></div>;
}
