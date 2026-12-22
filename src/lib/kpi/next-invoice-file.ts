import 'server-only';

import {parseImportFile} from './parser';
import {validGravelDate} from '@/lib/hub/gravel-report/report';
import * as XLSX from 'xlsx';

type InvoiceRow={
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
 const cleaned=value.trim().replace(/\s|sek|kr/gi,'').replace(/−/g,'-');
 const decimal=/^-?\d+(?:[.,]\d{1,2})?$/.test(cleaned)?cleaned.replace(',','.'):
  /^-?\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(cleaned)?cleaned.replaceAll('.','').replace(',','.') : '';
 const number=Number(decimal);
 return decimal&&Number.isFinite(number)&&Math.abs(number)<1e12?number:null;
}
function invoiceDate(value:string) {
 if(validGravelDate(value))return value;
 if(/^\d{5}$/.test(value)){
  const cell=XLSX.SSF.parse_date_code(Number(value));
  if(cell)return invoiceDate(`${cell.y}-${String(cell.m).padStart(2,'0')}-${String(cell.d).padStart(2,'0')}`);
 }
 const match=value.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
 if(!match)return null;
 const date=`${match[3].length===2?'20':''}${match[3]}-${match[2].padStart(2,'0')}-${match[1].padStart(2,'0')}`;
 return validGravelDate(date)?date:null;
}
const digits=(value:string)=>value.replace(/^0+(?=\d)/,'');
const projectNumber=(value:string)=>value.match(/^([A-Za-z0-9][A-Za-z0-9._/-]{0,34})(?:\s+(?![0-9])[^,;]+)?$/)?.[1]??null;
const aoCode=(value:string)=>value.match(/^(?:AO\s*[-:]?\s*)?(\d+)$/i)?.[1]??value;
const allowDraftExternal=(value:string)=>!value||/^(draft|utkast|o:\s*\d+|[-–])$/i.test(value);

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

export async function readNextInvoiceFile(file:File) {
 if(/\.pdf$/i.test(file.name))return [await readInvoicePdf(file)];
 const table=await parseImportFile(file);
 if(!isNextInvoiceExport(table.headers)){
  throw new Error('Exportera listan från Faktura i NeXT med Projektnr, Faktura nr, Externt fakturanr, Fakturadatum och Nettobelopp.');
 }
 if(!table.rows.length||table.rows.length>10000)throw new Error('Exporten måste innehålla mellan 1 och 10 000 fakturarader.');
 const mapping=columns(table.headers);
 const seen=new Set<string>(),externals=new Set<string>();
 return table.rows.map((row,index):InvoiceRow=>{
  const get=(name:keyof typeof aliases)=>row[mapping[name]??'']?.trim()??'';
  const originalRef=get('reference').match(/^(FU\s*)?(\d+)$/i);
  const external=get('external');
  const externalNumber=/^\d+$/.test(external)?digits(external):null;
  const isDraft=Boolean(originalRef?.[1])||!externalNumber;
  const cancelled=/^(makulerad|annullerad|cancelled)$/i.test(get('status'));
  const billedDate=invoiceDate(get('date'));
  const project=projectNumber(get('project'));
  const net=numberValue(get('net'));
  const row_number=index+2;
  if(!project||!originalRef||originalRef[2].length>35||net===null||externalNumber&&externalNumber.length>35||
    get('currency')&&!/^sek$/i.test(get('currency'))||(!externalNumber&&!allowDraftExternal(external))||
    originalRef[1]&&externalNumber||(!isDraft&&!cancelled&&!billedDate)){
   throw new Error(`Excelrad ${row_number} har ett ogiltigt projekt, fakturanummer, datum, valuta eller nettobelopp.`);
  }
  const reference=digits(originalRef[2]);
  const key=project+'|'+reference;
  const alias=project+'|'+externalNumber;
  if(seen.has(key)||externalNumber&&externals.has(alias))throw new Error(`Flera rader gäller samma faktura vid Excelrad ${row_number}. Exportera fakturalistan med en rad per faktura.`);
  seen.add(key);
  if(externalNumber)externals.add(alias);
  return {row_number,project_number:project,reference,external_number:externalNumber,invoice_date:billedDate,
   state:cancelled?'cancelled':isDraft?'draft':'invoiced',amount:isTrue(get('credit'))?-Math.abs(net):net,ao:aoCode(get('scope'))||null};
 });
}

export function previewNextInvoiceFile(rows:InvoiceRow[]) {
 const invoiced=rows.filter(row=>row.state==='invoiced');
 const drafts=rows.filter(row=>row.state==='draft');
 const total=(set:InvoiceRow[])=>Math.round(set.reduce((sum,row)=>sum+Math.round(row.amount*100),0))/100;
 return {rows:rows.length,projectCount:new Set(rows.map(row=>row.project_number)).size,
  invoiced:total(invoiced),draft:total(drafts),postedCount:invoiced.length,draftCount:drafts.length,
  sample:rows.slice(0,8)};
}
