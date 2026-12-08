import 'server-only';

import {loadNextResourceFile,nextResourceBatches,type ResourceAccess} from '@/lib/kpi/next-resource-source';
import {readNextArticleFile} from '@/lib/kpi/next-article-file';
import {
  matchWorkshopOrders,shiftWorkshopDay,workshopDay,type WorkshopOrder,
  type WorkshopEvidence,type WorkshopInput,type WorkshopProject,
} from './workshop-order-match';

const pageSize=500;

async function readPages<T>(load:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:{message:string}|null}>) {
  const rows:T[]=[];
  for(let offset=0;;offset+=pageSize) {
    const {data,error}=await load(offset,offset+pageSize-1);
    if(error)throw new Error(error.message);
    rows.push(...(data??[]));
    if(!data||data.length<pageSize)return rows;
  }
}

const normalize=(value:string|null|undefined)=>(value??'').trim().toUpperCase();
const centerNames:Record<string,string>={
  '10':'Entreprenad','20':'Sortergården','30':'Transport','40':'Verkstad','50':'Fastigheter','60':'Skåne','90':'Övrigt',
};
export function workshopCenter(value:string|null|undefined) {
  const name=(value??'').trim();
  return centerNames[name]??(normalize(name).startsWith('ENTREPRENAD')?'Entreprenad':name);
}

type Identity={object_id:string;object_type:string;identity_type:string;identity_value:string};
type Vehicle={id:string;registration:string|null;internal_ref:string|null;vehicle_external_id:string|null};
type ProjectRegister={project_number:string;project_name:string|null;cost_center:string|null;cost_center_name:string|null};
type JobRecord={id:string;reports:{description?:string}[]|null};

async function loadOrders({db,tenantId}:ResourceAccess,from:string,to:string) {
  // Read an extra UTC day on either side, then evaluate the exact Swedish calendar day.
  const lo=shiftWorkshopDay(from,-1)+'T00:00:00Z';
  const hi=shiftWorkshopDay(to,2)+'T00:00:00Z';
  const rows=await readPages((first,last)=>db.from('hub_workshop_workorders')
    .select('id,order_number,title,description,vehicle,vehicle_external_id,planned_start,planned_end,completed_at,planned_window_hours,linked_fault_count')
    .eq('tenant_id',tenantId)
    .or(`and(completed_at.gte.${lo},completed_at.lt.${hi}),and(completed_at.is.null,planned_start.gte.${lo},planned_start.lt.${hi})`)
    .order('id').range(first,last));
  const scoped=rows.filter(row=>{
    const day=workshopDay(row.completed_at??row.planned_start);
    return day&&day>=from&&day<=to;
  });
  const ids=scoped.map(row=>row.id as string);
  const records:JobRecord[]=[];
  for(let offset=0;offset<ids.length;offset+=100) {
    const {data,error}=await db.from('hub_objects').select('id,reports:data->fordonskontroll->fault_reports')
      .eq('tenant_id',tenantId).in('id',ids.slice(offset,offset+100))
      .overrideTypes<JobRecord[],{merge:false}>();
    if(error)throw new Error(error.message);
    records.push(...(data??[]));
  }
  const faults=new Map(records.map(row=>[row.id,(row.reports??[]).flatMap(fault=>fault?.description?[fault.description]:[])]));
  return scoped.map(row=>({...row,faults:faults.get(row.id as string)??[]}) as WorkshopOrder);
}

async function projectIdentities({db,tenantId}:ResourceAccess) {
  const [identities,vehicles,register]=await Promise.all([
    readPages((from,to)=>db.from('hub_identity_keys')
      .select('object_id,object_type,identity_type,identity_value').eq('tenant_id',tenantId)
      .in('identity_type',['next_project_number','next_project_reference','next_machine_article_number'])
      .order('id').range(from,to).overrideTypes<Identity[],{merge:false}>()),
    readPages((from,to)=>db.from('hub_objects')
      .select('id,registration:data->>registration_number,internal_ref:data->>internal_ref,vehicle_external_id:data->fordonskontroll->>id')
      .eq('tenant_id',tenantId).eq('object_type','Vehicle')
      .order('id').range(from,to).overrideTypes<Vehicle[],{merge:false}>()),
    readPages((from,to)=>db.from('kpi_next_project_register')
      .select('project_number,project_name,cost_center,cost_center_name').eq('tenant_id',tenantId)
      .order('project_number').range(from,to).overrideTypes<ProjectRegister[],{merge:false}>()),
  ]);
  const projectIds = new Map<string,string>();
  const machineIds = new Map<string,string>();
  const registered = new Map(register.map(row=>[normalize(row.project_number),row]));
  for(const key of identities) {
    const number=normalize(key.identity_value);
    if(key.identity_type==='next_machine_article_number'&&key.object_type==='Project')machineIds.set(number,key.object_id);
    else if(key.object_type==='Project'||key.object_type==='Vehicle'&&!projectIds.has(number))projectIds.set(number,key.object_id);
  }
  const vehicleBySource = new Map(vehicles.filter(row=>row.vehicle_external_id).map(row=>[row.vehicle_external_id!,row]));
  const vehicleByReg = new Map(vehicles.filter(row=>row.registration).map(row=>[normalize(row.registration),row]));
  const projectById = new Map<string,WorkshopProject>();
  const projects = new Map<string,WorkshopProject>();
  for(const [number,id] of projectIds) {
    const reg=registered.get(number);
    const project={id,number,name:reg?.project_name??number,center:workshopCenter(reg?.cost_center_name??reg?.cost_center)};
    projects.set(number,project);
    projectById.set(id,project);
  }
  const forVehicle = new Map(identities.filter(key=>key.object_type==='Vehicle'&&key.identity_type==='next_project_number')
    .map(key=>[key.object_id,projects.get(normalize(key.identity_value))]));
  return (order:WorkshopOrder):WorkshopInput=>{
    const title=normalize(order.vehicle);
    const vehicle=vehicleBySource.get(order.vehicle_external_id??'')??vehicleByReg.get(title);
    const sourceProject=projects.get(normalize(vehicle?.internal_ref));
    const machine=projectById.get(machineIds.get(title)??'');
    const printedNumber=title.match(/^M?(\d{4})$|\((\d{4})\)$/);
    const project=machine??(vehicle&&forVehicle.get(vehicle.id))??sourceProject??
      projects.get(printedNumber?.[1]??printedNumber?.[2]??'')??null;
    const sharedProject=!!project&&(Boolean(printedNumber?.[2])||/\+|externa kunder|redskap övrigt/i.test(project.name));
    return {project,order,sharedProject};
  };
}

type BookedTime={
  id:string;batch_id:string;occurred_on:string;project_reference:string;paid_hours:number;
  employee_number:string|null;source_row:number;role:string|null;diary:string|null;nextOrder:string|null;
  approval:string|null;timeCode:string|null;loggedEmployee:string|null;
};
type BookedBatch={id:string;file_name:string|null;completed_at:string|null;created_at:string};

async function timeEvidence({db,tenantId}:ResourceAccess,projectRefs:Map<string,WorkshopProject>,from:string,to:string) {
  const projects=[...projectRefs.keys()];
  const rows:BookedTime[]=[];
  for(let offset=0;offset<projects.length;offset+=80) {
    rows.push(...await readPages((first,last)=>db.from('kpi_import_rows')
      .select('id,batch_id,occurred_on,project_reference,paid_hours,employee_number,source_row:row_number,role:source_data->>Roll,diary:source_data->>Dagboksnotering,nextOrder:source_data->>"AO/ÄTA",approval:source_data->>Godkänd,timeCode:source_data->>Tidkod,loggedEmployee:source_data->>"Anställningsnr"')
      .eq('tenant_id',tenantId).eq('data_kind','next_historical_time').eq('is_valid',true)
      .gt('paid_hours',0).gte('occurred_on',from).lte('occurred_on',to)
      .in('project_reference',projects.slice(offset,offset+80))
      .neq('source_data->>Dagboksnotering','')
      .order('batch_id').order('row_number').order('id').range(first,last).overrideTypes<BookedTime[],{merge:false}>()));
  }
  const batchIds=[...new Set(rows.map(row=>row.batch_id))];
  const batches=new Map<string,BookedBatch>();
  for(let offset=0;offset<batchIds.length;offset+=100) {
    const {data,error}=await db.from('kpi_import_batches').select('id,file_name,completed_at,created_at')
      .eq('tenant_id',tenantId).eq('status','completed').in('id',batchIds.slice(offset,offset+100))
      .overrideTypes<BookedBatch[],{merge:false}>();
    if(error)throw new Error(error.message);
    for(const batch of data??[])batches.set(batch.id,batch);
  }
  const latest=new Map<string,{batch:BookedBatch;row:WorkshopEvidence}>();
  const occurrences=new Map<string,number>();
  for(const row of rows) {
    const project=projectRefs.get(normalize(row.project_reference)),batch=batches.get(row.batch_id);
    if(!batch||!project)continue;
    const quantity=Number(row.paid_hours),text=row.diary?.trim()||row.role||'';
    const signature=JSON.stringify([project.id,project.number,row.occurred_on,row.nextOrder,
      row.loggedEmployee||row.employee_number,quantity,row.role,row.timeCode,text]);
    const withinBatch=JSON.stringify([row.batch_id,signature]);
    const occurrence=(occurrences.get(withinBatch)??0)+1;
    occurrences.set(withinBatch,occurrence);
    const key=JSON.stringify([signature,occurrence]),existing=latest.get(key);
    const stamp=(entry:BookedBatch)=>entry.completed_at??entry.created_at;
    // Keep approval evidence and preserve distinct, identical rows within one export.
    const approved=/^(true|ja|1)$/i.test(row.approval??'');
    const hasApproval=row.approval!==null&&row.approval!=='';
    if(existing&&(existing.row.approved&&!approved||
      Boolean(existing.row.approved)===approved&&stamp(existing.batch)>=stamp(batch)))continue;
    latest.set(key,{batch,row:{id:row.id,project,nextOrder:row.nextOrder??'',day:row.occurred_on,text,
      quantity,unit:'tim',kind:'time',source:batch.file_name??'NeXT Bokf timmar',
      reference:`Rad ${row.source_row}`,approved:hasApproval?approved:undefined}});
  }
  return [...latest.values()].map(({row})=>row);
}

async function articleEvidence(access:ResourceAccess,projects:Map<string,WorkshopProject>,from:string,to:string) {
  const {data,error}=await nextResourceBatches(access);
  if(error)throw new Error(error.message);
  const hashes=new Set<string>();
  const batches=(data??[]).filter(batch=>{
    if(!batch.file_hash||hashes.has(batch.file_hash))return false;
    hashes.add(batch.file_hash);
    return (!batch.period_start||batch.period_start<=to)&&(!batch.period_end||batch.period_end>=from);
  });
  const usedDays=new Set<string>(),coverage=new Map<string,string>();
  const rows:WorkshopEvidence[]=[];
  let failed=0,loaded=0;
  // Newest available snapshot owns a project/day. Older exports fill gaps across departments.
  for(let offset=0;offset<batches.length;offset+=3) {
    const slice=batches.slice(offset,offset+3);
    const files=await Promise.allSettled(slice.map(async batch=>{
      const parsed=readNextArticleFile(await loadNextResourceFile(access,batch),{includeWorkshop:true});
      if(!parsed.workshopColumns)throw new Error('Article columns unavailable');
      return parsed.workshopRows;
    }));
    for(const [index,file] of files.entries()) {
      if(file.status==='rejected'){failed++;continue;}
      loaded++;
      const batch=slice[index],days=new Set<string>();
      for(const row of file.value) {
        const day=row.performed_on,project=projects.get(normalize(row.project));
        if(!day||day<from||day>to||!project)continue;
        const key=JSON.stringify([project.number,day]);
        if(usedDays.has(key))continue;
        days.add(key);
        const center=workshopCenter(row.center)||project.center;
        if(!coverage.has(center)||coverage.get(center)!<day)coverage.set(center,day);
        rows.push({id:`${batch.id}:${row.sheet}:${row.source_row}`,project:{...project,center},day,
          nextOrder:row.work_order,text:row.article,quantity:row.quantity,unit:row.unit,
          kind:'article',source:batch.file_name??'NeXT Resursuppföljning',
          reference:`${row.sheet}, rad ${row.source_row}`,code:row.code});
      }
      for(const day of days)usedDays.add(day);
    }
  }
  return {rows,coverage,failed,loaded};
}

export async function workshopOrderReport(access:ResourceAccess,from:string,to:string) {
  const [orders,resolve]=await Promise.all([
    loadOrders(access,shiftWorkshopDay(from,-2),shiftWorkshopDay(to,2)),projectIdentities(access),
  ]);
  const inputs=orders.map(resolve);
  const projects=new Map(inputs.flatMap(({project})=>project?[[project.number,project] as const]:[]));
  const warnings:string[]=[];
  const [articles,diaries]=await Promise.allSettled([
    articleEvidence(access,projects,from,to),timeEvidence(access,projects,from,to),
  ]);
  if(articles.status==='rejected')warnings.push('NeXT:s artikelunderlag kunde inte hämtas.');
  else if(articles.value.failed)warnings.push(`${articles.value.failed} NeXT-exporter kunde inte läsas för perioden.`);
  else if(!articles.value.loaded)warnings.push('Ingen NeXT-arbetsorderexport hittades för perioden.');
  if(diaries.status==='rejected')warnings.push('NeXT:s tidrapporter kunde inte hämtas.');
  const matches=matchWorkshopOrders(inputs,[
    ...(articles.status==='fulfilled'?articles.value.rows:[]),...(diaries.status==='fulfilled'?diaries.value:[]),
  ]).filter(({order})=>{
    const day=workshopDay(order.completed_at??order.planned_start);
    return day&&day>=from&&day<=to;
  });
  return {matches,warnings,coverage:articles.status==='fulfilled'?[...articles.value.coverage.entries()].filter(x=>x[0]).sort():[]};
}
