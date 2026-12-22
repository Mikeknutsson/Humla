import {createClient} from '@/lib/supabase/server';
import type {InternalRow} from '@/lib/kpi/internal-transfers';
import type {ProjectReport} from '@/lib/hub/project-report';
import {isWorkifyCategory,normalizeWorkifyReference,workifyNumber,type WorkifyReportRow,type WorkifyReport} from '@/lib/hub/project-workify-report';
export const runtime='nodejs';
export const maxDuration=60;
const headers={'Cache-Control':'private, no-store'};
const validDate=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
const dateAt=(ms:number)=>new Date(ms).toISOString().slice(0,10);
const day=86400000;
export async function GET(req:Request){
 const db=await createClient(),{data:{user}}=await db.auth.getUser();
 if(!user)return Response.json({error:'Inloggning krävs.'},{status:401,headers});
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
 if(!member)return Response.json({error:'Arbetsyta saknas.'},{status:403,headers});
 const {data:allowed}=await db.rpc('hub_has_permission',{p_tenant_id:member.tenant_id,p_permission:'kpi.read'});
 if(!allowed)return Response.json({error:'Behörighet för projektuppföljning krävs.'},{status:403,headers});
 const q=new URL(req.url).searchParams,project=q.get('project'),from=q.get('from')??'',to=q.get('to')??'',months=q.has('months')?q.get('months')!.split(',').map(Number):null;
 if(!project||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(project)||!validDate(from)||!validDate(to)||to<from||Date.parse(to)-Date.parse(from)>1096*day||(months&&(months.length>12||months.some(n=>!Number.isInteger(n)||n<1||n>12))))return Response.json({error:'Ogiltigt projekt- eller datumurval.'},{status:400,headers});
 const tenant=member.tenant_id;
 try{
  // Exactly the same eligible source-line IDs and original amounts used by ProjectReport,
  // not its paginated transaction list and not a second accounting transfer.
  const chunks:{from:string;to:string}[]=[];
  for(let start=Date.parse(from);start<=Date.parse(to);start+=365*day)chunks.push({from:dateAt(start),to:dateAt(Math.min(start+364*day,Date.parse(to)))});
  const [reportResult,...parts]=await Promise.all([
   db.rpc('hub_kpi_project_report_v5',{p_tenant_id:tenant,p_from:from,p_to:to,p_project:project,p_months:months}).abortSignal(AbortSignal.timeout(48000)),
   ...chunks.map(c=>db.rpc('hub_kpi_internal_transfers_v1',{p_tenant_id:tenant,p_from:c.from,p_to:c.to,p_months:months}).abortSignal(AbortSignal.timeout(48000)))
  ]);
  if(reportResult.error||!reportResult.data||parts.some(p=>p.error||!p.data))throw Error('Källunderlaget kunde inte läsas. Välj en kortare period eller försök igen.');
  const report=reportResult.data as ProjectReport;
  const selected=report.projects.find(p=>p.id===project);
  if(!selected)return Response.json({error:'Projektet finns inte i det aktiva projektregistret.'},{status:404,headers});
  const eligible=new Map(report.internal_workify_rows.map(r=>[r.id,r]));
  const classified=new Map<string,InternalRow>();
  for(const part of parts)for(const r of part.data.rows as InternalRow[]){
   if(r.project===selected.project_number&&eligible.has(r.row_id))classified.set(r.row_id,r);
  }
  if(classified.size!==eligible.size)throw Error('Workify-underlaget har ändrats under hämtningen. Försök igen.');
  const included=[...classified.values()].filter(r=>isWorkifyCategory(r.category));
  const raw=new Map<string,{source_data:Record<string,unknown>;quantity:number|string|null}>();
  const ids=included.map(r=>r.row_id);
  for(let i=0;i<ids.length;i+=150){
   const {data,error}=await db.from('kpi_import_rows').select('id,source_data,quantity').eq('tenant_id',tenant).in('id',ids.slice(i,i+150));
   if(error||!data)throw Error('Arbetsorderreferenser kunde inte läsas. Försök igen.');
   for(const r of data)raw.set(r.id,r);
  }
  if(raw.size!==ids.length)throw Error('Ofullständigt Workify-underlag. Försök igen.');
  const rows:WorkifyReportRow[]=included.map(r=>{
   const original=raw.get(r.row_id)!,cost=eligible.get(r.row_id)!;
   return {id:r.row_id,date:r.occurred_on,order:r.order,reference:normalizeWorkifyReference(original.source_data?.Objektnummer),article:r.article,description:r.description||String(original.source_data?.Artikelnamn??''),comment:r.comment??'',category:r.category as WorkifyReportRow['category'],quantity:workifyNumber(original.quantity)??workifyNumber(original.source_data?.Kvantitet)??workifyNumber(r.quantity),unit:r.unit??'',amount:cost.original,charged:cost.charged,status:r.status};
  });
  const result:WorkifyReport={projectNumber:selected.project_number,projectName:selected.project_name,from,to,months,rows,otherRows:eligible.size-included.length};
  return Response.json(result,{headers});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Workify-underlaget kunde inte läsas.'},{status:503,headers});}
}
