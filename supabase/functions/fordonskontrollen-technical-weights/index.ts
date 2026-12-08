import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {matchRegisteredVehicle, record, registryFields, registryWeights, type RegistryWeights} from './registry.ts';

const sourceUrl='https://fordonskontroll.app/external/api/fleet_manager/v1/vehicles';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const options={auth:{persistSession:false,autoRefreshToken:false}};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'},
});

Deno.serve(async(request:Request)=>{
  if (request.method!=='POST') return reply({error:'Metoden stöds inte.'},405);
  const url=Deno.env.get('SUPABASE_URL'), key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url||!key) return reply({error:'Humla Hub saknar serverkonfiguration.'},503);
  const db=createClient(url,key,options);
  const workerKey=request.headers.get('x-humla-worker-key');
  const bearer=request.headers.get('authorization');
  if (!workerKey&&!bearer?.startsWith('Bearer ')) return reply({error:'Autentisering krävs.'},401);

  const body:unknown=await request.json().catch(()=>null);
  if (!record(body)||typeof body.tenantId!=='string'||!uuid.test(body.tenantId)) {
    return reply({error:'Ogiltig organisation.'},400);
  }
  const tenantId=body.tenantId;
  if (workerKey) {
    const worker=await db.rpc('hub_verify_worker_key',{p_key:workerKey});
    if (worker.error||worker.data!==true) return reply({error:'Autentisering krävs.'},401);
  } else {
    const anon=Deno.env.get('SUPABASE_ANON_KEY');
    if (!anon) return reply({error:'Humla Hub saknar serverkonfiguration.'},503);
    const userDb=createClient(url,anon,{...options,global:{headers:{Authorization:bearer!}}});
    const {data:{user},error}=await userDb.auth.getUser(bearer!.slice(7));
    if (error||!user) return reply({error:'Autentisering krävs.'},401);
    const permission=await userDb.rpc('hub_has_permission',{p_tenant_id:tenantId,p_permission:'kpi.manage'});
    if (permission.error||permission.data!==true) return reply({error:'Administratörsbehörighet krävs.'},403);
  }

  const assetId=body.assetId;
  if (assetId!==undefined&&(typeof assetId!=='string'||!uuid.test(assetId))) return reply({error:'Ogiltigt fordon.'},400);
  const pilotIds=workerKey&&Array.isArray(body.assetIds)?body.assetIds.filter((id):id is string=>typeof id==='string'&&uuid.test(id)):undefined;
  const persist=body.persist===true;
  const runAt=new Date().toISOString();
  const connections=await db.from('hub_connections').select('id').eq('tenant_id',tenantId)
    .eq('connector_type','fordonskontrollen').in('status',['active','error']).limit(2);
  if (connections.error||connections.data?.length!==1) return reply({error:'En aktiv Fordonskontroll-anslutning krävs.'},409);
  const connection=connections.data[0].id;
  async function log(state:'ok'|'partial'|'error',summary:object) {
    if(!persist)return;
    const {error}=await db.from('hub_vehicle_registry_runs').insert({
      tenant_id:tenantId,connection_id:connection,started_at:runAt,state,summary,
    });
    if(error)console.error('technical sync log',error.code);
  }
  async function failure(error:string,status=502) {
    await log('error',{message:error,manual:typeof assetId==='string'});
    return reply({error},status);
  }
  let assetQuery=db.from('hub_fleet_asset_cards').select('object_id,data').eq('tenant_id',tenantId)
    .eq('status','active').eq('asset_type','Vehicle');
  if(typeof assetId==='string')assetQuery=assetQuery.eq('object_id',assetId);
  else if(pilotIds?.length)assetQuery=assetQuery.in('object_id',pilotIds);
  const [credentials,workspace,assets]=await Promise.all([
    db.rpc('hub_get_connection_credentials',{p_tenant_id:tenantId,p_connection_id:connection}),
    db.from('hub_vehicle_weight_revisions').select('config').eq('tenant_id',tenantId)
      .order('version',{ascending:false}).limit(1).maybeSingle(),
    assetQuery.limit(1000),
  ]);
  if (credentials.error) return failure('Fordonskontrolls anslutningsuppgifter kunde inte läsas.');
  if (assets.error||(!persist&&workspace.error)) return failure('Fordonsidentiteterna kunde inte läsas.');
  const configured:unknown=workspace.data?.config?.vehicles;
  const scoped=new Set(record(configured)?Object.entries(configured).filter(([,v])=>record(v)&&v.scope==='include').map(([id])=>id):[]);
  const token=credentials.data?.api_token??Deno.env.get('FORDONSKONTROLL_API_TOKEN');
  const secret=credentials.data?.api_secret??Deno.env.get('FORDONSKONTROLL_API_SECRET');
  if (!token) return failure('Fordonskontroll-anslutningen saknar en API-nyckel.',503);

  const active=new Map<string,string>();
  for (const asset of assets.data??[]) {
    if(!persist&&!scoped.has(asset.object_id))continue;
    const data=asset.data;
    const reg=data?.registration_number;
    if (typeof reg!=='string'||!(/^[A-Z]{3}[0-9]{2}[A-Z0-9]$/).test(reg)||
        data.active===false||data.in_use===false||data.fordonskontroll?.archived===true) continue;
    active.set(asset.object_id,reg);
  }
  const bySource=new Map<string,{assetId:string;registration:string}>();
  const references=await db.from('hub_external_references').select('object_id,external_id').eq('tenant_id',tenantId)
    .eq('connection_id',connection).eq('external_type','FordonskontrollVehicle').limit(1000);
  if(references.error)return failure('Fordonskontrolls identitetskopplingar kunde inte läsas.');
  for (const ref of references.data??[]) {
    const registration=active.get(ref.object_id);
    if (registration) bySource.set(ref.external_id,{assetId:ref.object_id,registration});
  }
  if(assetId&&bySource.size!==1)return failure('Fordonet saknar en entydig koppling till Fordonskontroll.',404);

  try {
    const candidates=new Map<string,{reg:string;matches:string[];fields:RegistryWeights;ambiguous:[]}>();
    const snapshots=new Map<string,ReturnType<typeof registryFields>>();
    const cursorHistory=new Set<string>();
    const headers:Record<string,string>={Accept:'application/json',Authorization:`Bearer ${token}`};
    if (secret) headers['X-TOKEN-SECRET']=secret;
    const deadline=AbortSignal.timeout(42000);
    const append='weights,axles,measurements,coupling,inspection,identification,fuel,status,engine';
    let cursor:string|undefined;
    for (let page=0;page<20;page++) {
      const target=new URL(assetId?sourceUrl+'/'+encodeURIComponent([...bySource.keys()][0]):sourceUrl);
      target.searchParams.set('append',append);
      if(!assetId)target.searchParams.set('limit','100');
      if (cursor) target.searchParams.set('cursor',cursor);
      const upstream=await fetch(target,{headers,redirect:'error',signal:deadline});
      if (!upstream.ok) return failure(`Fordonskontroll avvisade uppslaget (HTTP ${upstream.status}).`);
      const payload:unknown=await upstream.json();
      if (!record(payload)||(!assetId&&!Array.isArray(payload.data))) return failure('Oväntat svar från Fordonskontroll.');
      const records:unknown[]=assetId?[payload]:payload.data as unknown[];
      for (const row of records.filter(record)) {
        const sourceId=String(row.id), match=bySource.get(sourceId);
        if (!match||!matchRegisteredVehicle(row,sourceId,match.registration)) continue;
        const registry=registryFields(row,runAt);
        if(persist&&Object.keys(registry).length)snapshots.set(match.assetId,registry);
        const fields=registryWeights(row);
        if (Object.keys(fields).length) candidates.set(match.assetId,{
          reg:match.registration,matches:[match.assetId],fields,ambiguous:[],
        });
      }
      const next=payload.next_cursor;
      if (assetId||typeof next!=='string'||!next) {
        const rows=[...candidates.values()].sort((a,b)=>a.reg.localeCompare(b.reg));
        const count=snapshots.size;
        if(persist) {
          const values=[...snapshots].map(([object_id,fields])=>({object_id,fields}));
          const recordsWithRegistry=values.filter(v=>Object.values(v.fields).some(f=>f.source.endsWith('Vägtrafikregistret'))).length;
          for(let offset=0;offset<values.length;offset+=75) {
            const {error}=await db.rpc('hub_merge_vehicle_registry',{p_tenant:tenantId,p_connection:connection,p_rows:values.slice(offset,offset+75),p_observed:runAt});
            if(error)return failure('Tekniska registeruppgifter kunde inte sparas.');
          }
          await log(!count?'error':count<bySource.size||recordsWithRegistry<count?'partial':'ok',{
            received:count,registry:recordsWithRegistry,expected:bySource.size,unmapped:active.size-bySource.size,manual:typeof assetId==='string',
            ...(count?{}:{message:'Ingen verifierad fordonsidentitet returnerades.'}),
          });
        }
        return reply({candidates:rows,unmatched:bySource.size-rows.length,expected:bySource.size,synced:count});
      }
      if (cursorHistory.has(next)) break;
      cursorHistory.add(next);
      cursor=next;
    }
    return failure('Fordonskontrolls sidindelning kunde inte läsas färdigt.');
  } catch {
    return failure('Fordonskontroll kunde inte svara på det tekniska uppslaget.');
  }
});
