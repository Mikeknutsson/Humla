import Link from 'next/link';
import {GoogleMapsProvider} from '@/app/_components/google-maps-provider';
import {readGoogleMapsConfig} from '@/lib/hub/google-maps-config';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {reportYear,yardAccess,yardReport} from '@/lib/hub/sortergard-server';
import type {ReportVersion,Weighing} from '@/lib/hub/sortergard-report';
import type {Compliance} from '@/lib/hub/sortergard-compliance';
import YardWorkspace from './workspace';

export const dynamic='force-dynamic';

export default async function Page({searchParams}:{searchParams:Promise<{year?:string;version?:string}>}) {
  const params=await searchParams;
  const year=reportYear(params.year), latest=reportYear();
  const access=await yardAccess();
  const selected=/^[a-f0-9-]{36}$/i.test(params.version??'')?params.version:undefined;
  const [report,archive,maps,compliance]=access?await Promise.all([yardReport(access,year,selected?'version':'read',{id:selected}),yardReport(access,year,'archive'),selected?null:readGoogleMapsConfig(access.db,access.tenantId),access.db.rpc('hub_sortergard_compliance_v1',{p_tenant:access.tenantId,p_year:year,p_action:'read',p_args:selected?{version:selected}:{}})]):[null,null,null,null];
  if(report?.error)console.error('[yard annual report] lookup failed',{code:report.error.code,year,archived:!!selected});
  const version=selected?report?.data as (ReportVersion&{rows:Weighing[]})|null:null;
  return <KpiDetailShell title="Årsrapport Miljöförbundet" breadcrumb="Humla Dashboard / Sortergården" query="">
    <div className="content">
      {access&&<section className="panel"><Link href="/kpi/sortergarden/utfyllnad" className="secondary">Utfyllnad & analysbibliotek</Link></section>}
      {!access ? <section className="panel">KPI-administratör krävs för årsrapporten.</section> :
        !report?.data || report.error ? <section className="panel">Rapporten kunde inte hämtas. <Link href="?">Öppna aktuell rapport</Link></section> :
        <GoogleMapsProvider browserKey={maps?.browserKey??null}><YardWorkspace key={`${year}:${selected??''}`} year={year} latest={latest} version={version}
          compliance={!compliance?.error&&compliance?.data?compliance.data as Compliance:null} rows={version?.rows??report.data as Weighing[]} archive={archive?.error?null:archive?.data as ReportVersion[]}/></GoogleMapsProvider>}
    </div>
  </KpiDetailShell>;
}
