import 'server-only';
import type {createClient} from '@/lib/supabase/server';
import {expandRouteJobs,routeDateRange,stenaReport,type RouteOpportunity,type SavedRouteJob} from './route-opportunities';
import {weekMonday} from './route-week';

type Db=Awaited<ReturnType<typeof createClient>>;
export type RoutePlannerData={
  opportunities:RouteOpportunity[];
  saved:SavedRouteJob[];
  reportAt:string|null;
  reportError:string|null;
  importedCount:number;
};

const value=(v:unknown)=>typeof v==='string'?v.trim():'';
function fromCanonicalOrder(row:{id:string;data:unknown},from:string,to:string):RouteOpportunity|null{
  const d=row.data as Record<string,unknown>|null;
  if(!d||typeof d!=='object')return null;
  // Do not guess missing geographic locations from customer/project names.
  const origin=value(d.origin_address)||value(d.pickup_address)||value(d.origin);
  const destination=value(d.destination_address)||value(d.delivery_address)||value(d.destination);
  const start=value(d.planned_start)||value(d.date);
  const date=start.slice(0,10);
  if(!origin||!destination||!date||date<from||date>to||!/^\d{4}-\d\d-\d\d$/.test(date))return null;
  return {
    id:'hub:'+row.id,source:'humla',
    title:value(d.title)||('Humla-order '+value(d.order_number)),
    origin,destination,date,customer:value(d.customer_name),
    equipment:value(d.equipment)||'Ej angivet',quantity:null,goods:'',
    notes:value(d.note),status:'Planerad i Humla',
    timeStart:null,timeEnd:null,vehicle:value(d.vehicle)||null,
    targetPricePerTon:null,reference:row.id,lastSeenAt:null,loadStatus:null,
  };
}
export async function readRoutePlanner(db:Db,tenant:string,today:string):Promise<RoutePlannerData>{
  const {to}=routeDateRange(today);
  const from=weekMonday(today);
  const [{data:attachments,error:attachmentsError},{data:manual,error:manualError},{data:canonical}]=await Promise.all([
    db.from('hub_gmail_attachments')
      .select('document_id,filename,received_at')
      .eq('tenant_id',tenant).eq('status','stored')
      .eq('filename','Rapport.xlsx').ilike('subject','%nbud%')
      .order('received_at',{ascending:false}).limit(1),
    db.from('hub_route_jobs').select('object_id,kind,title,customer,origin,destination,first_date,last_date,weekdays,start_time,end_time,equipment,vehicle,quantity,notes,status')
      .eq('tenant_id',tenant).gte('last_date',from).lte('first_date',to).order('first_date',{ascending:true}).limit(500),
    db.from('hub_objects').select('id,data').eq('tenant_id',tenant).eq('object_type','TransportOrder')
      .eq('status','active').limit(200),
  ]);
  const saved=(manual??[]) as SavedRouteJob[];
  let reportAt:string|null=null;
  let reportError:string|null=attachmentsError?'Bilagorna kunde inte läsas ur Gmail-importen.':null;
  if(manualError)reportError=[reportError,'Körningsbanken kunde inte läsas.'].filter(Boolean).join(' ');
  let offers:RouteOpportunity[]=[];
  const file=attachments?.[0];
  if(file?.document_id){
    reportAt=file.received_at;
    try{
      const {data:document,error:documentError}=await db.from('hub_documents')
        .select('storage_reference,storage_provider')
        .eq('id',file.document_id).eq('tenant_id',tenant).single();
      if(documentError||!document||document.storage_provider!=='supabase')
        throw new Error('Rapporten saknar tillgänglig dokumentfil.');
      const {data:blob,error:downloadError}=await db.storage.from('hub-documents').download(document.storage_reference);
      if(downloadError||!blob)throw new Error('Rapportfilen kunde inte hämtas från lagringen.');
      offers=stenaReport(new Uint8Array(await blob.arrayBuffer()),file.received_at);
      // Do not present an old portal export as currently available bids.
      // Keep the original document in Hub for historical analysis.
      const received=Date.parse(file.received_at);
      if(!Number.isFinite(received)||Date.now()-received>48*60*60*1000){
        reportError='Stenas senaste anbudsrapport är äldre än 48 timmar. Anbuden visas inte som aktuella förrän en ny rapport importerats.';
        offers=[];
      }
    }catch(error){reportError=error instanceof Error?error.message:'Rapporten kunde inte tolkas.';}
  }else if(!attachmentsError)reportError='Ingen Stena-anbudsrapport finns i dokumentinkorgen.';
  const hub=(canonical??[]).flatMap(row=>{
    const route=fromCanonicalOrder(row,from,to);
    return route?[route]:[];
  });
  return {
    opportunities:[...offers,...expandRouteJobs(saved,from,to),...hub],
    saved,reportAt,reportError,importedCount:offers.length,
  };
}
