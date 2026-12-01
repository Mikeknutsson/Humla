import {transportDocumentAccess} from '@/lib/hub/transport-document/access';
import {prepareWasteProject, projectNumberPattern, type ProjectSource} from '@/lib/hub/waste-report/lookup';

const reply = (data: unknown, status = 200) =>
  Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});

export async function GET(request: Request) {
  const number = new URL(request.url).searchParams.get('projekt')?.trim() ?? '';
  if (!projectNumberPattern.test(number)) return reply({error:'Ange ett giltigt projektnummer.'},400);

  const access = await transportDocumentAccess();
  if (access.status === 'signed-out') return reply({error:'Logga in i Humla för att hämta projektet.'},401);
  if (access.status !== 'ready') return reply({error:'Behörighet för Transportledning krävs.'},403);

  const {data,error} = await access.db.rpc('hub_waste_report_lookup',{p_tenant:access.tenantId,p_project_number:number});
  if (error?.code === '42501') return reply({error:'Behörighet för Transportledning krävs.'},403);
  if (error) {
    console.error('[waste-report-lookup]',{code:error.code});
    return reply({error:'Humla kunde inte hämta projektet. Försök igen.'},502);
  }
  if (!data) return reply({error:`Projektnummer ${number} saknas i Humlas projektregister.`},404);

  return reply(prepareWasteProject(data as ProjectSource));
}
