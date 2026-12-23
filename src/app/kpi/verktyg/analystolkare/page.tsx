import Link from 'next/link';
import { KpiDetailShell } from '@/app/_components/kpi-detail-shell';
import { yardAccess } from '@/lib/hub/sortergard-server';
import LabLibrary from './library';

export const dynamic = 'force-dynamic';

const pageSize = 40;
const route = '/kpi/verktyg/analystolkare';

export default async function Analystolkare({ searchParams }: { searchParams: Promise<{ sida?: string }> }) {
  const access = await yardAccess();
  const requestedPage = Number((await searchParams).sida);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;
  const offset = (page - 1) * pageSize;
  const result = access && await access.db.from('hub_fill_analyses')
    .select('id,sample_date,origin,report_ref,material,filename,parameters')
    .eq('tenant_id', access.tenantId)
    .or('site_id.is.null,parameters.like.Haltklassning:*')
    .order('created_at', { ascending: false }).order('id').range(offset, offset + pageSize);
  return <KpiDetailShell title="Analystolkare" breadcrumb="Humla / Verktyg" query="">
    <div className="content"><section className="panel">
      {!access ? <p>Du saknar behörighet till analysbiblioteket.</p> :
        !result || result.error ? <p role="alert">Analysbiblioteket kunde inte hämtas.</p> : <>
          <LabLibrary tenant={access.tenantId} entries={result.data.slice(0, pageSize)}/>
          <nav aria-label="Sidor i analysbiblioteket" style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
            {page > 1 && <Link href={route + '?sida=' + (page - 1)}>Föregående</Link>}
            {result.data.length > pageSize && <Link href={route + '?sida=' + (page + 1)}>Nästa</Link>}
          </nav>
        </>}
    </section></div>
  </KpiDetailShell>;
}
