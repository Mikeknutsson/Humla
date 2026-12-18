import {transportDocumentAccess} from '@/lib/hub/transport-document/access';
import {archiveTransportDocument} from '@/lib/hub/transport-document/archive';
import {normalizeDocumentNumber,readDocumentHeader,validDocumentDate} from '@/lib/hub/transport-document/archive-utils';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const maximum=3*1024*1024;
const failure=(error:string,status=400)=>Response.json({error},{status});
export async function POST(request:Request){
 const access=await transportDocumentAccess();
 if(access.status!=='ready')return failure('Behörighet saknas. Logga in i Humla igen.',access.status==='signed-out'?401:403);
 if(Number(request.headers.get('content-length'))>maximum+64*1024)return failure('PDF-filen får vara högst 3 MB.',413);
 let fd:FormData;
 try{fd=await request.formData();}catch{return failure('PDF-filen kunde inte läsas.');}
 const file=fd.get('file');
 if(!(file instanceof File)||!file.size||file.size>maximum)return failure('Välj en PDF-fil på högst 3 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')return failure('Filen är inte en giltig PDF.');
 const value=(key:string,max:number)=>{
  const raw=fd.get(key);
  if(raw===null)return '';
  if(typeof raw!=='string'||raw.trim().length>max)throw new Error('Kontrollera '+key+'.');
  return raw.trim();
 };
 let details;
 try{
  const enteredRaw=value('number',12),entered=enteredRaw?normalizeDocumentNumber(enteredRaw):null;
  if(enteredRaw&&!entered)return failure('Dokumentnumret ska ha exakt 12 tecken (0–9 och A–F).');
  await import('pdf-parse/worker');
  const {PDFParse}=await import('pdf-parse');
  const parser=new PDFParse({data:bytes});
  let header;
  try {
   const {pages}=await parser.getText();
   header=readDocumentHeader(pages.map(page=>page.text).join('\n'));
  }finally{await parser.destroy();}
  if(header.numbers.length>1)return failure('Flera olika dokumentnummer hittades. Ladda upp ett transportdokument per PDF.');
  const detected=header.numbers[0];
  if(detected&&entered&&detected!==entered)return failure('Det angivna numret stämmer inte med numret i PDF:n.');
  if(!detected&&(!entered||fd.get('manual_verified')!=='true'))return failure('Numret gick inte att läsa i PDF:n. Ange numret och bekräfta att du kontrollerat det på dokumentet.');
  const number=detected??entered;
  if(!number)return failure('Dokumentnummer saknas.');
  const date=value('date',10);
  if(date&&!validDocumentDate(date))return failure('Kontrollera transportdatumet.');
  if(date&&header.date&&date!==header.date)return failure('Det angivna datumet stämmer inte med datumet i PDF:n.');
  details={
   document_number:number,transport_date:header.date??(date||null),source:detected?'imported' as const:'imported_manual' as const,
   registration:value('registration',24).toUpperCase(),workify_order_number:value('order',50),delivery_number:value('delivery',50),
   consignor:value('consignor',110),receiver:value('receiver',110),origin:value('origin',240),destination:value('destination',240),
   waste_summary:value('material',2000),hazardous:null,
  };
 }catch{
  return failure('PDF:en kunde inte läsas. Kontrollera att filen inte är låst eller skadad och att uppgifterna är giltiga.');
 }
 try {
  return Response.json(await archiveTransportDocument(access,details,bytes));
 }catch{return failure('Dokumentet kunde inte sparas i biblioteket.',500);}
}
