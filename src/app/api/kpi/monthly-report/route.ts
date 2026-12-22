import {createClient} from '@/lib/supabase/server';
import {cachedKpiReport} from '@/lib/kpi/report-cache';
import {managementPeriod,managementPreset,managementRange,previousManagementPeriod,type ManagementPeriod} from '@/lib/kpi/management-period';
import {monthlyExcel} from '@/lib/kpi/monthly-report-export';
import {departmentMonthlyPdf} from '@/lib/kpi/department-monthly-pdf';
import type {MonthlyTransportReport} from '@/lib/kpi/monthly-report';
export const runtime='nodejs';export const maxDuration=120;
export async function GET(request:Request){
 const db=await createClient();const {data:claims,error:authError}=await db.auth.getClaims();const userId=claims?.claims?.sub;
 if(authError||!userId)return Response.json({error:'Inloggning krävs.'},{status:401});
 const {data:member,error:memberError}=await db.from('hub_tenant_members') .select('tenant_id,role').eq('user_id',userId).eq('status','active').limit(1).maybeSingle();
 if(memberError||!member)return Response.json({error:'Arbetsyta saknas.'},{status:403});
 const {data:allowed,error:permissionError}=await db.rpc('hub_has_permission',{p_tenant_id:member.tenant_id,p_permission:'kpi.read'});
 if(permissionError||!allowed)return Response.json({error:'KPI-behörighet krävs.'},{status:403});
 const params=new URL(request.url).searchParams;
 let period:ManagementPeriod;
 try{period=managementPeriod(params);}catch(e){return Response.json({error:e instanceof Error?e.message:'Välj en giltig period.'},{status:400});}

 if(params.get('company')==='1'){
  if(member.role!=='owner')return Response.json({error:'Behörighet till VD-vyn saknas.'},{status:403});
  const previous=previousManagementPeriod(period);
  const result=await cachedKpiReport(userId,member.tenant_id,{report:'company-review-v1',from:period.from,to:period.to},async()=>
   db.rpc('hub_kpi_company_review_v1',{p_tenant_id:member.tenant_id,p_from:period.from,p_to:period.to,p_previous_from:previous.from,p_previous_to:previous.to}));
  if(result.error||!result.data)return Response.json({error:'Bolagsunderlaget kunde inte hämtas.'},{status:503});
  return Response.json(result.data,{headers:{'Cache-Control':'private, no-store'}});
 }

 const format=params.get('format');if(format&&!['xlsx','pdf'].includes(format))return Response.json({error:'Ogiltigt exportformat.'},{status:400});
 const costCenter=params.get('cost_center')?.trim()||'30';
 const variant=params.get('variant')==='ledning'?'ledning':'utforlig';
 if(!/^(10|20|30|40|50|60|90)(,(10|20|30|40|50|60|90))*$/.test(costCenter))return Response.json({error:'Ogiltigt kostnadsställe.'},{status:400});
 const filters=Object.fromEntries(['group','unit','vehicle','project'].filter(k=>params.get(k)).map(k=>[k,params.get(k)!]));
 if(JSON.stringify(filters).length>2000)return Response.json({error:'För stort urval.'},{status:400});
 const load=(p:ManagementPeriod,code:string,selectedFilters:Record<string,string>)=>cachedKpiReport<MonthlyTransportReport>(userId,member.tenant_id,{report:code==='20'?'management-period-v6-sortergard-external-work':'management-period-v4-personnel-comparison',from:p.from,to:p.to,costCenter:code,filters:selectedFilters},async()=>db.rpc('hub_kpi_management_report_v1',{p_tenant_id:member.tenant_id,p_from:p.from,p_to:p.to,p_cost_center:code,p_filters:selectedFilters}));
 if(params.get('trend')==='1'&&!format){
  const [year,month]=period.to.split('-').map(Number);
  const starts=Array.from({length:6},(_,index)=>new Date(Date.UTC(year,month-6+index,1)));
  const ranges=starts.filter(first=>first>=new Date(Date.UTC(2001,8,1))).map(first=>{
   const monthNumber=first.getUTCMonth()+1;
   const full=managementPreset('month',first.getUTCFullYear()-(monthNumber<9?1:0),monthNumber);
   return full.to>period.to?managementRange(full.from,period.to):full;
  });
  const expectedGeneration=params.get('generation');
  const expectedRevision=params.get('revision');
  const points=[];
  for(let offset=0;offset<ranges.length;offset+=3) {
   const reports=await Promise.all(ranges.slice(offset,offset+3).map(async range=>({range,result:await load(range,costCenter,filters)})));
   for(const {range,result} of reports) {
    const report=result.data;
    if(report&&(report.generation!==expectedGeneration||String(report.correction_revision??'')!==expectedRevision)){
     return Response.json({error:'Rapportunderlaget har uppdaterats. Hämta månadsrapporten igen.'},{status:409});
    }
    const monthReport=report?.month;
    const resultMetric=monthReport?.metrics.find(entry=>entry.key==='result');
    const coverage=monthReport?.coverage;
    const utilizationMetric=report?.month.metrics.find(entry=>entry.key==='vehicle_utilization');
    points.push({from:range.from,to:range.to,
     result:resultMetric?.status==='missing'?null:resultMetric?.value??null,
     resultPartial:resultMetric?.status==='partial',
     revenue:coverage?.revenue_months?monthReport?.recorded_revenue??null:null,
     cost:coverage?.cost_months?monthReport?.cost??null:null,
     utilization:utilizationMetric?.status==='missing'?null:utilizationMetric?.value??null,
     unavailable:!report});
   }
  }
  return Response.json({points},{headers:{'Cache-Control':'private, no-store'}});
 }
 const loadComparable=async(code:string,selectedFilters:Record<string,string>)=>{
  const [current,previous]=await Promise.all([load(period,code,selectedFilters),load(previousManagementPeriod(period),code,selectedFilters)]);
  if(current.data&&previous.data&&(current.data.generation!==previous.data.generation||current.data.correction_revision!==previous.data.correction_revision))return {data:null,error:{code:'GENERATION_CHANGED',message:'Underlaget uppdaterades under hämtningen. Hämta rapporten igen.'}};
  return current.data?{...current,data:{...current.data,previous:previous.data?{period:previous.data.period,month:previous.data.month,ytd:previous.data.ytd}:null,previous_available:!!previous.data}}:current;
 };
 const loadDepartment=(code:string)=>loadComparable(code,filters);
 if(format==='pdf'){
  const codes=[...new Set(costCenter.split(','))];
  if(codes.length>1)codes.unshift(costCenter);
  const names:Record<string,string>={'10':'Entreprenad','20':'Sortergården','30':'Transport','40':'Verkstad','50':'Fastigheter','60':'Skåne','90':'Övrigt'};
  const departments=[];
  for(let offset=0;offset<codes.length;offset+=2){
   departments.push(...await Promise.all(codes.slice(offset,offset+2).map(async code=>({
    code,name:code.includes(',')?'Sammanlagt':names[code],result:await loadDepartment(code),
   }))));
  }
  if(departments.some(d=>d.result.error||!d.result.data))return Response.json({error:'Underlag för samtliga valda avdelningar krävs för PDF-rapporten.'},{status:503});
  if(new Set(departments.map(d=>JSON.stringify([d.result.data!.generation,d.result.data!.correction_revision]))).size!==1)return Response.json({error:'KPI-underlaget uppdaterades under exporten. Hämta PDF igen.'},{status:503});
  try{const bytes=await departmentMonthlyPdf(departments.map(d=>({code:d.code,name:d.name,report:d.result.data!})),variant);return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="humla-manadsrapport-${variant}-${period.from}-${period.to}.pdf"`,'Cache-Control':'private, no-store'}});}catch{return Response.json({error:'PDF kunde inte skapas.'},{status:500});}
 }
 const part=format?null:params.get('part');
 const result=part==='current'?await load(period,costCenter,filters)
  :part==='previous'?await load(previousManagementPeriod(period),costCenter,filters)
  :await loadComparable(costCenter,filters);
 if(result.error||!result.data){console.error('[kpi monthly] report unavailable',{code:result.error?.code,part});return Response.json({error:'Månadsrapporten kunde inte hämtas från Hubben. Försök igen.'},{status:503});}
 const report=result.data;
 // Transaction details for full-year totals and comparisons belong in the export.
 const withoutFuelTransactions=(section:MonthlyTransportReport['month'])=>({...section,fuel_sources:section.fuel_sources?{...section.fuel_sources,transactions:[]}:undefined});
 const headers={'Cache-Control':'private, no-store'};
 if(part==='previous')return Response.json({generation:report.generation,correction_revision:report.correction_revision,previous:{period:report.period,month:withoutFuelTransactions(report.month),ytd:withoutFuelTransactions(report.ytd)}},{headers});
 if(!format)return Response.json({...report,ytd:withoutFuelTransactions(report.ytd),previous:report.previous?{...report.previous,month:withoutFuelTransactions(report.previous.month),ytd:withoutFuelTransactions(report.previous.ytd)}:null},{headers});
 try{const bytes=monthlyExcel(report);return new Response(new Uint8Array(bytes),{headers:{'Content-Type':format==='xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/pdf','Content-Disposition':`attachment; filename="humla-ledningsrapport-${period.from}-${period.to}.${format}"`,'Cache-Control':'private, no-store'}});}catch{ return Response.json({error:'Rapportfilen kunde inte skapas. Försök igen.'},{status:500});}
}
