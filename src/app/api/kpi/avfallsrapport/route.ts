import {transportDocumentAccess} from '@/lib/hub/transport-document/access';
import {
  prepareWasteProject, projectNumberPattern, type ProjectSource, type ReceiptBundle,
} from '@/lib/hub/waste-report/lookup';

const noStore = {'Cache-Control':'private, no-store'};
const reply = (data: unknown, status = 200) =>
  Response.json(data,{status,headers:noStore});

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const number = params.get('projekt')?.trim() ?? '';
  const query = params.get('sok')?.trim();
  if (query === undefined && !projectNumberPattern.test(number)) return reply({error:'Ange ett giltigt projektnummer.'},400);

  const access = await transportDocumentAccess();
  if (access.status === 'signed-out') return reply({error:'Logga in i Humla för att hämta projektet.'},401);
  if (access.status !== 'ready') return reply({error:'Behörighet för Transportledning krävs.'},403);

  if (query !== undefined) {
    if (query.length < 2 || query.length > 110) return reply({error:'Ange mellan 2 och 110 tecken.'},400);
    const {data,error} = await access.db.rpc('hub_waste_report_search',{p_tenant:access.tenantId,p_query:query});
    if (error?.code === '42501') return reply({error:'Behörighet för Transportledning krävs.'},403);
    if (error) return reply({error:'Projektsökningen är tillfälligt otillgänglig.'},502);
    return reply({matches:data ?? []});
  }

  const scope = {p_tenant:access.tenantId,p_project_number:number};
  const part = params.get('del');
  if (part !== null) {
    const libraryId = params.get('arkiv') ?? '';
    const digest = params.get('summa') ?? '';
    if (!/^\d{1,3}$/.test(part) || !/^libfile[_-][a-f0-9]+$/.test(libraryId) || !/^[a-f0-9]{64}$/.test(digest)) {
      return reply({error:'Ogiltig bilageförfrågan.'},400);
    }
    const {data,error} = await access.db.rpc('hub_waste_report_receipts',{
      ...scope,p_library_id:libraryId,p_digest:digest,p_batch:Number(part),
    });
    if (error?.code === '42501') return reply({error:'Behörighet för Transportledning krävs.'},403);
    if (error) return reply({error:'Kvittona kunde inte hämtas.'},502);
    if (typeof data !== 'string') return reply({error:'Rapportens bilagor kunde inte hämtas.'},404);
    return new Response(new Uint8Array(Buffer.from(data,'base64')),{
      headers:{...noStore,'Content-Type':'application/octet-stream','X-Content-Type-Options':'nosniff'},
    });
  }

  const {data,error} = await access.db.rpc('hub_waste_report_lookup',scope);
  if (error?.code === '42501') return reply({error:'Behörighet för Transportledning krävs.'},403);
  if (error) {
    console.error('[waste-report-lookup]',{code:error.code});
    return reply({error:'Humla kunde inte hämta projektet. Försök igen.'},502);
  }
  if (!data) return reply({error:`Projektnummer ${number} saknas i Humlas projektregister.`},404);

  const project = data as ProjectSource;
  let bundle: ReceiptBundle | null = null;
  if (project.source === 'archive' && project.libraryId) {
    const receipts = await access.db.rpc('hub_waste_report_receipts',{...scope,p_library_id:project.libraryId});
    if (receipts.error) return reply({error:'Projektets bilagor kunde inte kontrolleras. Försök igen.'},502);
    bundle = receipts.data as ReceiptBundle | null;
  }
  return reply(prepareWasteProject(project,bundle));
}
