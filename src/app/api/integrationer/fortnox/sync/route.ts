import {setTimeout} from 'node:timers/promises';
import {errorResponse, FortnoxError, fortnoxRequest, fortnoxStore, owner, privateHeaders, sameOrigin, token} from '@/lib/fortnox/server';

export const runtime = 'nodejs';
export const maxDuration = 120;

const resources = [['invoices','Invoices','DocumentNumber'], ['supplierinvoices','SupplierInvoices','GivenNumber']] as const;
const pageSize = 100;
const pagesPerResource = 10;
type Row = {resource: typeof resources[number][0]; external_id: string; payload: Record<string, unknown>};

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({error: 'Begäran måste komma från Humlas Fortnox-sida.'},
    {status: 403, headers: privateHeaders});
  const member = await owner();
  if (!member) return errorResponse(new FortnoxError('session'));
  try {
    const status = await fortnoxStore<{connectedAt: string | null}>(member, 'status');
    if (!status.connectedAt) throw new FortnoxError('unconnected');
    const access = await token(member);
    const latest: Row[] = [];
    const counts: Record<string, number> = {};
    let limited = false;
    const deadline = Date.now() + 85000;
    for (const [resource, root, id] of resources) {
      const rows = new Map<string, Row>();
      for (let page = 1; page <= pagesPerResource; page++) {
        if (Date.now() > deadline) throw new FortnoxError('provider');
        const result = await fortnoxRequest(access, resource + '?page=' + page + '&limit=' + pageSize);
        const items: unknown = result?.[root];
        if (!Array.isArray(items)) throw new FortnoxError('provider');
        for (const item of items as Record<string, unknown>[]) {
          const key = item?.[id];
          if (typeof key !== 'string' && typeof key !== 'number') throw new FortnoxError('provider');
          rows.set(String(key), {resource, external_id: String(key), payload: item});
        }
        const totalPages = Number(result.MetaInformation?.['@TotalPages']);
        if (items.length < pageSize || (Number.isFinite(totalPages) && page >= totalPages)) break;
        if (page === pagesPerResource) limited = true;
        await setTimeout(300);
      }
      counts[resource] = rows.size;
      latest.push(...rows.values());
    }
    const saved = await fortnoxStore<{saved?: boolean; conflict?: boolean}>(member, 'sync', {rows: latest, connectedAt: status.connectedAt});
    if (saved.conflict) throw new FortnoxError('conflict');
    if (!saved.saved) throw new FortnoxError('storage');
    return Response.json({status: 'imported_raw_only', counts, limited}, {headers: privateHeaders});
  } catch (error) {
    return errorResponse(error);
  }
}
