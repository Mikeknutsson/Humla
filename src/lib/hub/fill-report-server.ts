import 'server-only';
import {yardAccess} from './sortergard-server';
import type {FillSite,FillStage,FillAnalysis,FillDelivery,FillProject} from './fill-report';
type Access=NonNullable<Awaited<ReturnType<typeof yardAccess>>>;
async function rows<T>(access:Access,table:string,site?:string):Promise<T[]> {
 const result:T[]=[];
 for(let offset=0;;offset+=500) {
  let query=access.db.from(table).select('*').eq('tenant_id',access.tenantId);
  if(site) query=query.eq('site_id',site);
  const {data,error}=await query.order('id').range(offset,offset+499);
  if(error) throw new Error('Underlaget kunde inte hämtas.');
  result.push(...(data as T[]));
  if(data.length<500) return result;
 }
}
export async function fillWorkspace(access:Access,selected?:string) {
 const sites=await rows<FillSite>(access,'hub_fill_sites');
 const site=sites.find(s=>s.id===selected)??sites[0]??null;
 if(!site) return {sites,site,stages:[],analyses:[],deliveries:[],projects:[]};
 const [stages,analyses,deliveries,projectsResponse]=await Promise.all([
  rows<FillStage>(access,'hub_fill_stages',site.id),rows<FillAnalysis>(access,'hub_fill_analyses',site.id),
  rows<FillDelivery>(access,'hub_fill_deliveries',site.id),
  access.db.from('hub_objects').select('id,data').eq('tenant_id',access.tenantId).eq('object_type','Project').order('id').limit(1000),
 ]);
 if(projectsResponse.error) throw new Error('Projektregistret kunde inte hämtas.');
 const projects:FillProject[]=(projectsResponse.data??[]).map(p=>({id:p.id,label:[p.data?.project_number,p.data?.display_name].filter(Boolean).join(' – ')||p.id})).sort((a,b)=>a.label.localeCompare(b.label,'sv',{numeric:true}));
 return {sites,site,stages,analyses,deliveries,projects};
}
