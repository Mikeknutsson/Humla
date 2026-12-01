import {setTimeout} from 'node:timers/promises';
import {errorResponse, FortnoxApiError, FortnoxError, fortnoxRequest, fortnoxStore, owner, privateHeaders, sameOrigin, token} from '@/lib/fortnox/server';

import {invoiceIdentifier, invoiceResources} from '@/lib/fortnox/invoice-page';

export const runtime = 'nodejs';
export const maxDuration = 120;

const pageSize = 100;
const pagesPerResource = 10;
type Row = {resource: typeof invoiceResources[number][0]; external_id: string; payload: Record<string, unknown>};

function invoicePageError(error: string) {
  return Response.json({error}, {status: 502, headers: privateHeaders});
}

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
    for (const spec of invoiceResources) {
      const [resource, root, , label] = spec;
      const rows = new Map<string, Row>();
      for (let page = 1; page <= pagesPerResource; page++) {
        if (Date.now() > deadline) throw new FortnoxError('provider');
        const path = resource + '?page=' + page + '&limit=' + pageSize;
        let result;
        try {
          try {
            result = await fortnoxRequest(access, path);
          } catch (error) {
            if (!(error instanceof FortnoxError) || (error.code !== 'rate' &&
              (!(error instanceof FortnoxApiError) || error.httpStatus < 500))) throw error;
            await setTimeout(error.code === 'rate' ? 5000 : 800);
            result = await fortnoxRequest(access, path);
          }
        } catch (error) {
          if (!(error instanceof FortnoxError) || error.code !== 'provider') throw error;
          const detail = error instanceof FortnoxApiError
            ? ` (HTTP ${error.httpStatus}${error.providerCode ? ', Fortnox ' + error.providerCode : ''})` : '';
          console.warn('Fortnox invoice list failed', resource, page, detail);
          const message = error instanceof FortnoxApiError && error.providerMessage ? ' ' + error.providerMessage : '';
          return invoicePageError(`Fortnox kunde inte hämta ${label}, sida ${page}${detail}.${message} Ingen fakturasynkning sparades.`);
        }
        const items: unknown = result?.[root];
        const currentPage = Number(result?.MetaInformation?.['@CurrentPage']);
        if (!Array.isArray(items) || (items.length && Number.isFinite(currentPage) && currentPage !== page)) {
          console.warn('Fortnox invalid invoice page', resource, page);
          return invoicePageError(`Fortnox returnerade ett oväntat svar för ${label}, sida ${page}. Ingen fakturasynkning sparades.`);
        }
        for (const item of items as Record<string, unknown>[]) {
          const key = invoiceIdentifier(item, spec);
          if (!key) {
            console.warn('Fortnox missing invoice ID', resource, page);
            return invoicePageError(`En post bland ${label} på sida ${page} saknar faktura-id. Ingen fakturasynkning sparades.`);
          }
          rows.set(key, {resource, external_id: key, payload: item});
        }
        const totalPages = Number(result.MetaInformation?.['@TotalPages']);
        if (!items.length || (Number.isFinite(totalPages) ? page >= totalPages : items.length < pageSize)) break;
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
