import {transportDocumentAccess} from '@/lib/hub/transport-document/access';
import {projectNumberPattern} from '@/lib/hub/waste-report/lookup';
import {validGravelDate, type GravelSource} from '@/lib/hub/gravel-report/report';

const noStore = {'Cache-Control':'private, no-store'};
const reply = (data: unknown, status = 200) => Response.json(data,{status,headers:noStore});

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const number = query.get('projekt')?.trim() ?? '';
  const from = query.get('fran') || null;
  const to = query.get('till') || null;
  if (!projectNumberPattern.test(number)) return reply({error:'Ange ett giltigt projektnummer.'},400);
  if ((from && !validGravelDate(from)) || (to && !validGravelDate(to)) || (from && to && from > to)) {
    return reply({error:'Ange en giltig period. Från datum måste vara före eller samma som Till datum.'},400);
  }

  const access = await transportDocumentAccess();
  if (access.status === 'signed-out') return reply({error:'Logga in i Humla.'},401);
  if (access.status !== 'ready') return reply({error:'Behörighet för Transportledning krävs.'},403);

  const result = await access.db.rpc('hub_gravel_report',{
    p_tenant:access.tenantId,p_number:number,p_from:from,p_to:to,
  });
  if (result.error?.code === '42501') return reply({error:'Behörighet för Transportledning krävs.'},403);
  if (result.error) {
    console.error('[gravel-report]',result.error.code);
    return reply({error:'Leveransunderlaget kunde inte hämtas.'},502);
  }
  if (!result.data) return reply({error:'Projektnumret finns inte i Humla.'},404);

  const project = result.data as GravelSource;
  const documentId = query.get('kvitto');
  if (documentId === null) return reply(project);
  if (!project.weighings.some(row => row.documentId === documentId)) return reply({error:'Kvitto saknas för den valda perioden.'},404);
  const {data:doc,error} = await access.db.from('hub_documents').select('storage_reference,mime_type')
    .eq('tenant_id',access.tenantId).eq('id',documentId).maybeSingle();
  if (error || !doc) return reply({error:'Kvittofilen kunde inte hämtas.'},404);

  const {data:blob,error:downloadError} = await access.db.storage.from('hub-documents').download(doc.storage_reference);
  if (downloadError || !blob || blob.size > 4_000_000) return reply({error:'Kvittofilen kunde inte hämtas eller är för stor.'},502);
  return new Response(blob,{headers:{...noStore,'Content-Type':doc.mime_type,'X-Content-Type-Options':'nosniff'}});
}
