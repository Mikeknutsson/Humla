import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {yardAccess} from '@/lib/hub/sortergard-server';
import {fillWorkspace} from '@/lib/hub/fill-report-server';
import Workspace from '../workspace';

export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<{site?:string}>}) {
 const access=await yardAccess();
 const params=await searchParams;
 const result=access?await fillWorkspace(access,params.site).catch(()=>null):null;
 return <KpiDetailShell title="Analysbibliotek" breadcrumb="Humla / Rapporter / Miljö" query="">
 <div className="content">{!access?<section className="panel">Behörighet för miljörapportering krävs.</section>:!result?<section className="panel">Underlaget kunde inte hämtas. Försök igen.</section>:!result.site?<section className="panel">Ingen utfyllnadsplats registrerad.</section>:<Workspace key={result.site.id} {...result} site={result.site} mode="analysis"/>}</div>
 </KpiDetailShell>;
}
