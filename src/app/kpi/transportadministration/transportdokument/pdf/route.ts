import {transportDocumentAccess} from '@/lib/hub/transport-document/access';
import {parseTransportDocument} from '@/lib/hub/transport-document/input';
import {archiveTransportDocument,generatedArchiveEntry} from '@/lib/hub/transport-document/archive';
import {createTransportDocumentNumber, DocumentTextError, renderTransportDocument} from '@/lib/hub/transport-document/pdf';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const access = await transportDocumentAccess();
  if (access.status !== 'ready') return Response.json({error:'Behörighet saknas. Logga in i Humla igen.'},
    {status:access.status === 'signed-out' ? 401 : 403});
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return Response.json({error:'Dokumentet kunde inte läsas.'},{status:415});
  }
  const maximumSize = 240_000;
  if (Number(request.headers.get('content-length')) > maximumSize) return Response.json({error:'Dokumentet är för stort.'},{status:413});
  const body = await request.text();
  if (body.length > maximumSize) return Response.json({error:'Dokumentet är för stort.'},{status:413});
  let fields;
  try {
    fields = parseTransportDocument(JSON.parse(body));
  } catch (error) {
    return Response.json({error:error instanceof SyntaxError ? 'Dokumentet kunde inte läsas.' :
      error instanceof Error ? error.message : 'Kontrollera formuläret.'},{status:400});
  }
  try {
    const number = createTransportDocumentNumber();
    const pdf = await renderTransportDocument(fields,number);
    // Fail closed: no numbered PDF is issued unless its exact bytes have been archived.
    await archiveTransportDocument(access,generatedArchiveEntry(number,fields),pdf);
    return new Response(new Uint8Array(pdf),{headers:{
      'Content-Type':'application/pdf',
      'Content-Disposition':`attachment; filename="Transportdokument-${number}.pdf"`,
      'X-Document-Number':number,
      'Cache-Control':'no-store',
    }});
  } catch (error) {
    if (error instanceof DocumentTextError) return Response.json({error:error.message},{status:400});
    console.error('Transportdokument PDF could not be generated',error);
    return Response.json({error:'PDF:en kunde inte skapas eller sparas i biblioteket. Försök igen.'},{status:500});
  }
}
