import Link from 'next/link';
import {redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {dashboardToolGroups} from '@/app/_components/dashboard-tools';
import {dashboardNavigation} from '@/lib/hub/dashboard-navigation';

export default async function ToolsPage({searchParams}:{searchParams:Promise<{access_denied?:string}>}) {
  const navigation = await dashboardNavigation();
  if (!navigation) redirect('/kpi/login');
  const groups = dashboardToolGroups(navigation.access);
  const query=await searchParams;
  return <KpiDetailShell title="Verktyg" breadcrumb="Humla" query="" backLink={false}>
    <div className="content">
      {query.access_denied&&<section className="panel" role="alert">Du saknar åtkomst till den funktionen, eller behörigheten kunde inte verifieras. Välj en tillgänglig funktion.</section>}
      {groups.length ? groups.map(({label,links})=><section className="panel" key={label}>
        <h2>{label}</h2>
        <div className="metrics-grid">
          {links.map(({href,label,description,icon:Icon})=><Link className="metric-card" key={href} href={href} prefetch={false}>
            <Icon size={22}/><strong>{label}</strong><span>{description}</span>
          </Link>)}
        </div>
      </section>) : <section className="panel"><p>Du har inga tilldelade verktyg.</p></section>}
    </div>
  </KpiDetailShell>;
}
