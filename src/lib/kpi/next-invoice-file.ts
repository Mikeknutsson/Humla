import 'server-only';

import {validGravelDate} from '@/lib/hub/gravel-report/report';
import * as XLSX from 'xlsx';

export type InvoiceRow={
 row_number:number;
 project_number:string;
 reference:string;
 external_number:string|null;
 invoice_date:string|null;
 state:'draft'|'invoiced'|'cancelled';
 amount:number;
 ao:string|null;
};

const normalize=(value:string)=>value.toLocaleLowerCase('sv-SE').replace(/[^a-zåäö0-9]/g,'');
const aliases={
 project:['projektnr','projektnummer','projekt'],
 reference:['fakturanr','fakturanummer'],
 external:['externtfakturanr','externtfakturanummer'],
 date:['fakturadatum'],
 net:['nettobelopp','beloppexklmoms'],
 scope:['aoäta','arbetsordernr'],
 currency:['valuta','valutakod'],
 status:['status','fakturastatus'],
 credit:['kreditfaktura'],
 locked:['låst'],
};
function columns(headers:string[]) {
 const map=new Map(headers.map(header=>[normalize(header),header]));
 return Object.fromEntries(Object.entries(aliases).map(([field,names])=>[field,names.map(name=>map.get(name)).find(Boolean)])) as Record<keyof typeof aliases,string|undefined>;
}
export function isNextInvoiceExport(headers:string[]) {
 const {project,reference,external,date,net}=columns(headers);
 return Boolean(project&&reference&&external&&date&&net);
}
const isTrue=(value:string)=>/^(true|ja|x|1|✓)$/i.test(value);
function numberValue(value:string) {
 const stripped=value.trim().replace(/(?:\s*(?:sek|kr))$/i,'').trim().replace(/−/g,'-');
 const compact=stripped.replace(/^\((.+)\)$/,'-$1').replace(/(?:\s*(?:sek|kr))$/i,'').replace(/\s/g,'');
 const decimal=/^[+-]?\d+(?:[.,]\d{1,2})?$/.test(compact)?compact.replace(',','.'):
  /^[+-]?\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(compact)?compact.replaceAll('.','').replace(',','.'):
  /^[+-]?\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(compact)?compact.replaceAll(',',''):'';
 const parsed=Number(decimal);
 return decimal&&Number.isFinite(parsed)&&Math.abs(parsed)<1e12?parsed:null;
}
function invoiceDate(value:unknown,date1904:boolean) {
 if(typeof value==='number'||typeof value==='string'&&/^\d{5}(?:[.,]\d+)?$/.test(value)){
  const serial=Number(String(value).replace(',','.'));
  if(!Number.isFinite(serial)||serial<1||serial>2_958_465)return null;
  const cell=XLSX.SSF.parse_date_code(serial,{date1904});
  if(!cell)return null;
  value=`${cell.y}-${String(cell.m).padStart(2,'0')}-${String(cell.d).padStart(2,'0')}`;
 }
 if(typeof value!=='string')return null;
 const text=value.trim().replace(/[T ]\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i,'').trim();
 const ymd=text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
 const dmy=text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
 const parts=ymd?[ymd[1],ymd[2],ymd[3]]:dmy?[dmy[3].length===2?'20'+dmy[3]:dmy[3],dmy[2],dmy[1]]:null;
 if(!parts)return null;
 const date=parts.map(part=>part.padStart(2,'0')).join('-');
 return validGravelDate(date)?date:null;
}
const digits=(value:string)=>value.replace(/^0+(?=\d)/,'');
const formattedDigits=(value:string)=>value.trim().replace(/^(\d+)\.0+$/,'$1').replace(/^(\d{1,3}(?:[ \u00a0\u202f]\d{3})+)$/u,number=>number.replace(/\s/g,''));
const projectNumber=(value:string)=>formattedDigits(value).match(/^([A-Za-z0-9][A-Za-z0-9._/-]{0,34})(?:\s+(?![0-9]).+)?$/)?.[1]??null;
const aoCode=(value:string)=>value.match(/^(?:AO\s*[-:]?\s*)?(\d+)$/i)?.[1]??value;
const allowDraftExternal=(value:string)=>!value||/^(0+|draft|utkast|o:\s*\d+|[-–—])$/i.test(value);

async function readInvoicePdf(file:File):Promise<InvoiceRow> {
 await import('pdf-parse/worker');
 const {PDFParse}=await import('pdf-parse');
 const parser=new PDFParse({data:new Uint8Array(await file.arrayBuffer())});
 try {
  const {text}=await parser.getText({partial:[1]});
  const reference=text.match(/^FU\s*(\d+)\s*$/im)?.[1];
  const project=text.match(/Vårt\s*projektnr\.?[^\S\n]*\n[^\n]*?\b(\d{5})(?=\s|$)/i)?.[1];
  const net=text.match(/^\s*Nettobelopp[^\S\n]+([-−]?\d[\d \u00a0.,]*)\s*$/im)?.[1];
  const amount=net?numberValue(net):null;
  if(!/\bFAKTURAUNDERLAG\b/i.test(text)||!reference||!project||amount===null||!/att betala\s*\(sek\)/i.test(text)){
   throw new Error('PDF-filen behöver vara ett läsbart fakturaunderlag från NeXT med FU-nummer, projektnummer och nettobelopp i SEK. Använd fakturalistans Excel-export för färdiga fakturor.');
  }
  const ao=text.match(/Avser arbetsorder\s+(\d{5})-((?:ÄTA|Ä)?\s*\d+)\s*$/im);
  return {row_number:1,project_number:project,reference:digits(reference),external_number:null,invoice_date:null,state:'draft',amount,ao:ao?.[1]===project?ao[2]:null};
 } finally {
  await parser.destroy();
 }
}

function workbookRows(bytes:Uint8Array) {
 // Read the underlying cell value so Excel's locale and display precision
 // cannot change a reference, a date serial or a posted amount.
 const book=XLSX.read(bytes,{type:'array',raw:true,cellDates:false});
 for(const name of book.SheetNames){
  const sheet=book.Sheets[name];
  if(!sheet['!ref'])continue;
  const bounds=XLSX.utils.decode_range(sheet['!ref']);
  const headerRange={s:bounds.s,e:{r:Math.min(bounds.e.r,bounds.s.r+29),c:bounds.e.c}};
  const headerRows=XLSX.utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:'',range:headerRange,blankrows:true});
  const headerIndex=headerRows.findIndex(row=>isNextInvoiceExport(row.map(value=>String(value??''))));
  if(headerIndex<0)continue;
  const headerRow=bounds.s.r+headerIndex;
  if(bounds.e.r-headerRow>10000)throw new Error('Dela upp exporten i filer med högst 10 000 fakturarader.');
  const rows=XLSX.utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:'',range:{s:{r:headerRow,c:bounds.s.c},e:bounds.e},blankrows:true});
  const headers=rows[0].map(value=>String(value??''));
  const netColumn=bounds.s.c+headers.indexOf(columns(headers).net??'');
  const isAmountSubtotal=(row:number)=>{
   const cell=sheet[XLSX.utils.encode_cell({r:row-1,c:netColumn})];
   return typeof cell?.f==='string'&&/^(?:SUM|SUBTOTAL|AGGREGATE)\(/i.test(cell.f.trim());
  };
  return {headers,rows:rows.slice(1),firstRow:headerRow+2,date1904:book.Workbook?.WBProps?.date1904===true,isAmountSubtotal};
 }
 return null;
}

export function readNextInvoiceFile(file:File):Promise<InvoiceRow[]>;
export function readNextInvoiceFile(file:File,options:{optional:true}):Promise<InvoiceRow[]|null>;
export async function readNextInvoiceFile(file:File,{optional=false}:{optional?:boolean}={}) {
 if(/\.pdf$/i.test(file.name))return [await readInvoicePdf(file)];
 const table=workbookRows(new Uint8Array(await file.arrayBuffer()));
 if(!table){
  if(optional)return null;
  throw new Error('Exportera listan från Faktura i NeXT med Projektnr, Faktura nr, Externt fakturanr, Fakturadatum och Nettobelopp.');
 }
 const mapping=columns(table.headers);
 const indices=new Map(table.headers.map((header,index)=>[header,index]));
 const seen=new Set<string>(),externals=new Set<string>();
 const invoices:InvoiceRow[]=[];
 for(const [index,row] of table.rows.entries()){
  if(!row.some(value=>String(value??'').trim()))continue;
  const cell=(name:keyof typeof aliases)=>row[indices.get(mapping[name]??'')??-1];
  const get=(name:keyof typeof aliases)=>String(cell(name)??'').trim();
  const row_number=table.firstRow+index;
  const projectInput=get('project'),referenceInput=get('reference');
  const firstText=String(row.find(value=>String(value??'').trim())??'').trim();
  const totalLabel=/^(totalt?|totalsumma|summa|delsumma)(?:\s+.*)?$/i;
  if(!get('external')&&(
   !referenceInput&&totalLabel.test(projectInput||firstText)||
   !projectInput&&totalLabel.test(referenceInput)||
   !projectInput&&!referenceInput&&table.isAmountSubtotal(row_number)
  ))continue;
  const originalRef=referenceInput.match(/^(FU[\s:#-]*)?(.*)$/i);
  const ref=formattedDigits(originalRef?.[2]??'');
  const external=formattedDigits(get('external'));
  const externalNumber=/^[0-9]{1,35}$/.test(external)&&!/^[0]+$/.test(external)?digits(external):null;
  const isDraft=!externalNumber;
  const cancelled=/^(makulerad|annullerad|cancelled)$/i.test(get('status'));
  const confirmed=originalRef?.[1]&&externalNumber?isTrue(get('locked'))||/^(fakturerad|skickad|betald|exporterad|invoiced)$/i.test(get('status')):true;
  const billedDate=invoiceDate(cell('date'),table.date1904);
  const project=projectNumber(projectInput);
  const value=cell('net');
  const net=typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<1e12
   ? Math.sign(value)*Math.round((Math.abs(value)+Number.EPSILON)*100)/100
   : numberValue(get('net'));
  if(row_number>10001)throw new Error('Dela upp filen så att fakturaraderna ligger inom de första 10 001 Excelraderna.');
  const errors=[
   !project&&'Projektnr måste ange ett enda projekt',
   (!/^\d{1,35}$/.test(ref)||/^0+$/.test(ref))&&'Faktura nr måste innehålla NeXT-numret',
   (!externalNumber&&!allowDraftExternal(external))&&'Externt fakturanr måste vara ett nummer eller ett känt utkastvärde',
   !confirmed&&!cancelled&&'FU-numret har ett externt nummer, men Låst eller fakturastatus bekräftar inte fakturan',
   (!isDraft&&!cancelled&&!billedDate)&&'Fakturadatum saknas eller är ogiltigt för den färdiga fakturan',
   net===null&&'Nettobelopp måste vara ett belopp exklusive moms',
   get('currency')&&!/^sek(?:\s*[-–·]?\s*(?:svenska kronor|kr))?$/i.test(get('currency'))&&'Valuta måste vara SEK',
  ].filter(Boolean);
  if(errors.length||!project||net===null)throw new Error(`Excelrad ${row_number} – ${errors.join('. ')}.`);
  const reference=digits(ref);
  const key=project+'|'+reference;
  const alias=project+'|'+externalNumber;
  if(seen.has(key)||externalNumber&&externals.has(alias))throw new Error(`Flera rader gäller samma faktura vid Excelrad ${row_number}. Exportera fakturalistan med en rad per faktura.`);
  seen.add(key);
  if(externalNumber)externals.add(alias);
  invoices.push({row_number,project_number:project,reference,external_number:externalNumber,invoice_date:billedDate,
   state:cancelled?'cancelled':isDraft?'draft':'invoiced',amount:isTrue(get('credit'))?-Math.abs(net):net,ao:aoCode(get('scope'))||null});
 }
 if(!invoices.length||invoices.length>10000)throw new Error('Exporten måste innehålla mellan 1 och 10 000 fakturarader.');
 return invoices;
}

export function previewNextInvoiceFile(rows:InvoiceRow[]) {
 const invoiced=rows.filter(row=>row.state==='invoiced');
 const drafts=rows.filter(row=>row.state==='draft');
 const total=(set:InvoiceRow[])=>Math.round(set.reduce((sum,row)=>sum+Math.round(row.amount*100),0))/100;
 return {rows:rows.length,projectCount:new Set(rows.map(row=>row.project_number)).size,
  invoiced:total(invoiced),draft:total(drafts),postedCount:invoiced.length,draftCount:drafts.length,
  sample:rows.slice(0,8)};
}
