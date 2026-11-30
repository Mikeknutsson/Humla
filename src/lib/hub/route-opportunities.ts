import * as XLSX from 'xlsx/xlsx.mjs';

export type RouteSource = 'stena' | 'known' | 'fixed' | 'humla' | 'flexible';
export type RouteOpportunity = {
  id:string; source:RouteSource; title:string; origin:string; destination:string;
  date:string; customer:string; equipment:string; quantity:number|null;
  goods:string; notes:string; status:string; timeStart:string|null; timeEnd:string|null;
  vehicle:string|null; targetPricePerTon:number|null; reference:string|null;
  lastSeenAt:string|null; loadStatus:string|null;
};
export type SavedRouteJob = {
  object_id:string; kind:'known'|'fixed'|'flexible'; title:string; customer:string|null;
  origin:string; destination:string; first_date:string; last_date:string;
  weekdays:number[]; start_time:string|null; end_time:string|null; equipment:string|null;
  vehicle:string|null; quantity:number|null; notes:string|null; status:string;
};
const text=(value:unknown)=>String(value??'').trim();
const normal=(value:unknown)=>text(value).toLocaleLowerCase('sv-SE').replace(/\s+/g,'').replace(/[\u00ad_.-]/g,'');
const asNumber=(value:unknown):number|null=>{
 if(value==null||text(value)==='')return null;
 const n=typeof value==='number'?value:Number(text(value).replace(/\s/g,'').replace(',','.'));
 return Number.isFinite(n)?n:null;
};
const parseDate=(value:unknown):string|null=>{
 if(typeof value==='number') {
   const d=XLSX.SSF.parse_date_code(value);
   return d?String(d.y).padStart(4,'0')+'-'+String(d.m).padStart(2,'0')+'-'+String(d.d).padStart(2,'0'):null;
 }
 if(value instanceof Date && !Number.isNaN(value.valueOf()))return value.toISOString().slice(0,10);
 const v=text(value);
 if(/^\d{4}-\d\d-\d\d$/.test(v))return v;
 if(/^\d\d?[/.]\d\d?[/.]\d{4}$/.test(v)){
   const [day,month,year]=v.split(/[/.]/);
   return year+'-'+month.padStart(2,'0')+'-'+day.padStart(2,'0');
 }
 return null;
};
function stenaReference(value:unknown){
 const html=text(value);
 // The Stena export contains an HTML button, not a clickable portal URL.
 const bid=html.match(/P15_TRPBESTNR['"]?\s*:\s*['"](\d{8,16})['"]/i)
    ??html.match(/name=["']f42["']\s+value=["'](\d{8,16})["']/i);
 return bid?.[1]??null;
}
export function stenaReport(bytes:Uint8Array,receivedAt:string):RouteOpportunity[]{
 if(bytes.byteLength>8*1024*1024)throw new Error('Anbudsrapporten är för stor.');
 const workbook=XLSX.read(bytes,{type:'array',cellDates:false});
 const sheet=workbook.Sheets[workbook.SheetNames[0]??''];
 if(!sheet)throw new Error('Rapporten saknar kalkylblad.');
 const matrix=XLSX.utils.sheet_to_json<unknown[]>(sheet,{header:1,defval:'',raw:true});
 const headers=(matrix[0]??[]).map(normal);
 const index=(...aliases:string[])=>headers.findIndex(label=>aliases.map(normal).includes(label));
 const columns={
   origin:index('Avsändarort'), destination:index('Mottagarort'),
   date:index('Leveransdatum'), quantity:index('AntalLB'), equipment:index('LB-typ'),
   article:index('Artikel'), goods:index('Varugrupp'), loadStatus:index('Laststatus'),
   notes:index('Anmärkning'), target:index('Målpris(SEK/ton)'), reference:index('Läggbud'),
 };
 if(columns.origin<0||columns.destination<0||columns.date<0||columns.reference<0)
   throw new Error('Stenas rapport har ändrat kolumner. Kontrollera filformatet.');
 const seen=new Set<string>();
 const result:RouteOpportunity[]=[];
 for(const values of matrix.slice(1,10001)){
   if(!values.some(v=>text(v)))continue;
   const cell=(key:keyof typeof columns)=>columns[key]<0?'':values[columns[key]];
   const origin=text(cell('origin')),destination=text(cell('destination'));
   const date=parseDate(cell('date')),reference=stenaReference(cell('reference'));
   if(!origin||!destination||!date||!reference)continue;
   if(seen.has(reference))continue;seen.add(reference);
   const article=text(cell('article')),goods=text(cell('goods'));
   result.push({
     id:'stena:'+reference,source:'stena',title:'Stena '+reference,
     origin,destination,date,customer:'Stena',equipment:text(cell('equipment'))||'Ej angivet',
     quantity:asNumber(cell('quantity')),goods:[goods,article].filter(Boolean).join(' · '),
     notes:text(cell('notes')).slice(0,2000),status:'Anbud – ej bekräftat',
     timeStart:null,timeEnd:null,vehicle:null,
     targetPricePerTon:asNumber(cell('target')),reference,lastSeenAt:receivedAt,
     loadStatus:text(cell('loadStatus'))||null,
   });
 }
 if(result.length===0)throw new Error('Inga giltiga Stena-uppdrag hittades i rapporten.');
 return result;
}
const addDays=(date:string,days:number)=>new Date(Date.parse(date+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
const weekday=(date:string)=>{const day=new Date(date+'T12:00:00Z').getUTCDay();return day===0?7:day;};
export function expandRouteJobs(jobs:SavedRouteJob[],from:string,to:string):RouteOpportunity[]{
 const result:RouteOpportunity[]=[];
 for(const job of jobs){
   let date=job.first_date>from?job.first_date:from;
   const last=job.last_date<to?job.last_date:to;
   for(let i=0;date<=last && i<370;i++,date=addDays(date,1)){
     if(job.kind==='fixed' && !job.weekdays.includes(weekday(date)))continue;
     if(job.status==='cancelled')continue;
     result.push({
       id:job.object_id+':'+date,source:job.kind,title:job.title,
       origin:job.origin,destination:job.destination,date,
       customer:job.customer??'',equipment:job.equipment??'Ej angivet',
       quantity:job.quantity,goods:'',notes:job.notes??'',status:job.status,
       timeStart:job.start_time,timeEnd:job.end_time,vehicle:job.vehicle,
       targetPricePerTon:null,reference:job.object_id,lastSeenAt:null,loadStatus:null,
     });
   }
 }
 return result;
}
export function routeDateRange(today:string,days=21){
 return {from:today,to:addDays(today,days)};
}
export function routeMapUrl(first:RouteOpportunity,second:RouteOpportunity){
 const query=new URLSearchParams({
   api:'1',travelmode:'driving',
   origin:first.origin+', Sverige',
   destination:second.destination+', Sverige',
   waypoints:first.destination+', Sverige|'+second.origin+', Sverige',
 });
 return 'https://www.google.com/maps/dir/?'+query.toString();
}