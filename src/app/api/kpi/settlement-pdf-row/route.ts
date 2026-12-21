import {createClient} from '@/lib/supabase/server';
import {highlightSettlementPdf} from '@/lib/kpi/settlement-pdf-highlight';

export const runtime = 'nodejs';
export const maxDuration = 30;
const maxBytes = 4 * 1024 * 1024;

export async function GET(request: Request) {
 const params = new URL(request.url).searchParams;
 const partner = params.get('partner') ?? '';
 const reference = params.get('reference') ?? '';
 const day = params.get('day') ?? '';
 const registration = params.get('registration') || null;
 const invoice = params.get('invoice') || null;
 const parsedDay = Date.parse(day);
 if (!['stena','bjorklunds-grus','flexilast'].includes(partner) ||
  !(partner === 'stena' ? /^\d{8}$/ : /^\d{5,9}$/).test(reference) ||
  !/^20\d{2}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(parsedDay) || new Date(parsedDay).toISOString().slice(0,10) !== day ||
  (registration && registration.length > 32) ||
  (invoice !== null && !/^\d{5,16}$/.test(invoice)) || (partner !== 'stena' && !invoice))
  return Response.json({error:'Ogiltig referens till PDF-underlaget.'},{status:400});

 const db = await createClient();
 const {data: {user}} = await db.auth.getUser();
 if (!user) return Response.json({error:'Logga in igen.'},{status:401});
 const {data: member} = await db.from('hub_tenant_members').select('tenant_id')
  .eq('user_id',user.id).eq('status','active').maybeSingle();
 if (!member) return Response.json({error:'Behörighet saknas.'},{status:403});
 const {data: evidence, error} = await db.rpc('hub_settlement_pdf_row_evidence',{
  p_tenant:member.tenant_id,p_partner:partner,p_reference:reference,p_day:day,p_registration:registration,p_invoice:invoice,
 }).maybeSingle<{attachment_id:string;filename:string;line_count:number}>();
 if (error?.code === '42501') return Response.json({error:'Behörighet saknas.'},{status:403});
 if (error) return Response.json({error:'PDF-kopplingen kunde inte kontrolleras.'},{status:503});
 if (!evidence) return Response.json({error:'Det finns ingen entydigt kopplad PDF-avräkning för körningen.'},{status:404});

 try {
  const signed = await db.functions.invoke('gmail-document-import',{body:{action:'download',id:evidence.attachment_id}});
  if (signed.error || !signed.data?.url) throw Error('Det sparade dokumentet är inte tillgängligt.');
  const url = new URL(signed.data.url);
  if (url.origin !== new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin ||
   !url.pathname.startsWith('/storage/v1/object/sign/')) throw Error('Dokumentlänken är ogiltig.');
  const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000),cache:'no-store'});
  if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) throw Error('PDF-filen kunde inte hämtas.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > maxBytes || new TextDecoder().decode(bytes.subarray(0,5)) !== '%PDF-') throw Error('Ogiltig PDF-fil.');
  const marked = await highlightSettlementPdf(bytes,{partner,reference,day,registration,lineCount:evidence.line_count})
   .catch(() => ({bytes,page:null}));
  return new Response(new Uint8Array(marked.bytes),{headers:{
   'Content-Type':'application/pdf',
   'Content-Disposition':'inline',
   'Cache-Control':'private, no-store',
   'X-Content-Type-Options':'nosniff',
   'X-Humla-Pdf-Page':String(marked.page ?? 0),
   'X-Humla-Pdf-Name':encodeURIComponent(evidence.filename),
  }});
 } catch {
  return Response.json({error:'PDF-filen kunde inte hämtas. Försök igen.'},{status:502});
 }
}
