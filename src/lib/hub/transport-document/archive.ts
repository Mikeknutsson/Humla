import 'server-only';

import {createHash} from 'node:crypto';
import type {transportDocumentAccess} from './access';
import type {DocumentFields} from './fields';
import {archiveSearchPattern} from './archive-utils';

type Access=Extract<Awaited<ReturnType<typeof transportDocumentAccess>>,{status:'ready'}>;
export type ArchiveEntry={
 id:string;document_number:string;transport_date:string|null;source:'generated'|'imported'|'imported_manual';created_at:string;
 registration:string;workify_order_number:string;delivery_number:string;consignor:string;receiver:string;
 origin:string;destination:string;waste_summary:string;hazardous:boolean|null;
};
type Entry=Omit<ArchiveEntry,'id'|'created_at'>;
const table='hub_transport_document_archive';
const columns='id,document_number,transport_date,source,created_at,registration,workify_order_number,delivery_number,consignor,receiver,origin,destination,waste_summary,hazardous';
export const transportDocumentPageSize=25;

export function generatedArchiveEntry(number:string,fields:DocumentFields):Entry {
 return {
  document_number:number,transport_date:fields.date,source:'generated',
  registration:fields.registration,workify_order_number:fields.workifyOrderNumber,delivery_number:fields.deliveryNumber,
  consignor:fields.consignor?.name??'',receiver:fields.receiver.name,origin:fields.origin.value,destination:fields.destination.value,
  waste_summary:fields.waste.map(w=>[w.code,w.name].join(' ')).join('; '),
  hazardous:fields.waste.some(w=>w.code.endsWith('*')),
 };
}

export async function archiveTransportDocument(access:Access,entry:Entry,pdf:Uint8Array) {
 const bytes=Buffer.from(pdf);
 const hash=createHash('sha256').update(bytes).digest('hex');
 const {data,error}=await access.db.from(table).insert({
  ...entry,tenant_id:access.tenantId,pdf:'\\x'+bytes.toString('hex'),
 }).select('id,document_number').single();
 if(!error&&data)return {id:data.id as string,number:data.document_number as string,duplicate:false};
 if(error?.code==='23505'){
  const existing=await access.db.from(table).select('id,document_number').eq('tenant_id',access.tenantId)
    .eq('document_number',entry.document_number).eq('sha256',hash).maybeSingle();
  if(!existing.error&&existing.data)return {id:existing.data.id as string,number:existing.data.document_number as string,duplicate:true};
 }
 throw new Error('Transportdokumentet kunde inte arkiveras.');
}

export async function readTransportArchive(access:Access,page:number,search:string,from:string,to:string) {
 let query=access.db.from(table).select(columns).eq('tenant_id',access.tenantId);
 if(search)query=query.ilike('search_text',archiveSearchPattern(search));
 if(from)query=query.gte('transport_date',from);
 if(to)query=query.lte('transport_date',to);
 const {data,error}=await query.order('transport_date',{ascending:false,nullsFirst:false}).order('created_at',{ascending:false}).order('id')
  .range(page*transportDocumentPageSize,page*transportDocumentPageSize+transportDocumentPageSize);
 if(error||!data)throw new Error('Transportdokumenten kunde inte hämtas.');
 return {entries:(data as ArchiveEntry[]).slice(0,transportDocumentPageSize),hasNext:data.length>transportDocumentPageSize};
}

export async function readTransportArchivePdf(access:Access,id:string) {
 const {data,error}=await access.db.from(table).select('document_number,pdf').eq('tenant_id',access.tenantId).eq('id',id).maybeSingle();
 if(error)throw new Error('Transportdokumentet kunde inte hämtas.');
 if(!data||typeof data.pdf!=='string'||!data.pdf.startsWith('\\x'))return null;
 return {number:data.document_number as string,bytes:Buffer.from(data.pdf.slice(2),'hex')};
}
