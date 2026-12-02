import Link from 'next/link';
import {redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {dashboardTools} from '@/app/_components/dashboard-tools';
import {dashboardNavigation} from '@/lib/hub/dashboard-navigation';

export default async function ToolsPage() {
  const navigation = await dashboardNavigation();
  if (!navigation) redirect('/kpi/login');
  const tools = dashboardTools(navigation.access);
  return <KpiDetailShell title="Verktyg" breadcrumb="Humla" query="" backLink={false}>
    <div className="content">
      {tools.length ? <div className="metrics-grid">
        {tools.map(({href,label,description,icon:Icon})=><Link className="metric-card" key={href} href={href} prefetch={false}>
          <Icon size={22}/><strong>{label}</strong><span>{description}</span>
        </Link>)}
      </div> : <section className="panel"><p>Du har inga tilldelade verktyg.</p></section>}
    </div>
  </KpiDetailShell>;
}
