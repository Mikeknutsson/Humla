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
    .select('id,sample_date,origin,lot,report_ref,material,filename,parameters')
    .eq('tenant_id', access.tenantId)
    .or('site_id.is.null,parameters.like.Haltklassning:*')
    .order('created_at', { ascending: false }).order('id').range(offset, offset + pageSize);
  const mail = access && await access.db.from('hub_gmail_attachments')
    .select('id,filename,lab_status,lab_error').eq('tenant_id', access.tenantId)
    .in('lab_status', ['pending', 'review']).order('received_at', { ascending: false }).limit(15);
  return <KpiDetailShell title="Analystolkare" breadcrumb="Humla / Verktyg" query="">
    <div className="content"><section className="panel">
      {!access ? <p>Du saknar behörighet till analysbiblioteket.</p> :
        !result || result.error ? <p role="alert">Analysbiblioteket kunde inte hämtas.</p> : <>
          <LabLibrary tenant={access.tenantId} entries={result.data.slice(0, pageSize)}>
            <nav aria-label="Sidor i analysbiblioteket" style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
            {page > 1 && <Link href={route + '?sida=' + (page - 1)}>Föregående</Link>}
            {result.data.length > pageSize && <Link href={route + '?sida=' + (page + 1)}>Nästa</Link>}
          </nav>
          </LabLibrary>
          {mail && !!mail.data?.length && <details>
            <summary>Mejlimport att följa upp ({mail.data.length})</summary>
            <ul>{mail.data.map(item => <li key={item.id}><strong>{item.filename}</strong> · {item.lab_error || 'Väntar på tolkning'}</li>)}</ul>
          </details>}

        </>}
    </section></div>
  </KpiDetailShell>;
}
