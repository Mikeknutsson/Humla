import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {matchRegisteredVehicle, record, registryWeights, type RegistryWeights} from './registry.ts';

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

  const [connections,workspace]=await Promise.all([
    db.from('hub_connections').select('id').eq('tenant_id',tenantId)
      .eq('connector_type','fordonskontrollen').eq('status','active').limit(2),
    db.from('hub_vehicle_weight_revisions').select('config').eq('tenant_id',tenantId)
      .order('version',{ascending:false}).limit(1).maybeSingle(),
  ]);
  if (connections.error||connections.data?.length!==1) return reply({error:'En aktiv Fordonskontroll-anslutning krävs.'},409);
  if (workspace.error) return reply({error:'Fordonsurvalet kunde inte läsas.'},502);
  const vehicles:unknown=workspace.data?.config?.vehicles;
  const ids=record(vehicles)?Object.entries(vehicles).filter(([,v])=>record(v)&&v.scope==='include').map(([id])=>id):[];
  if (!ids.length) return reply({candidates:[],unmatched:0,expected:0});
  if (ids.length>250) return reply({error:'Fordonsurvalet är för stort för en hämtning.'},422);

  const connection=connections.data[0].id;
  const [credentials,references,assets]=await Promise.all([
    db.rpc('hub_get_connection_credentials',{p_tenant_id:tenantId,p_connection_id:connection}),
    db.from('hub_external_references').select('object_id,external_id').eq('tenant_id',tenantId)
      .eq('connection_id',connection).eq('external_type','FordonskontrollVehicle').in('object_id',ids),
    db.from('hub_fleet_asset_cards').select('object_id,data').eq('tenant_id',tenantId)
      .eq('status','active').eq('asset_type','Vehicle').in('object_id',ids),
  ]);
  if (references.error||assets.error) return reply({error:'Fordonsidentiteterna kunde inte läsas.'},502);
  const token=credentials.data?.api_token??Deno.env.get('FORDONSKONTROLL_API_TOKEN');
  const secret=credentials.data?.api_secret??Deno.env.get('FORDONSKONTROLL_API_SECRET');
  if (!token) return reply({error:'Fordonskontroll-anslutningen saknar en API-nyckel.'},503);

  const active=new Map<string,string>();
  for (const asset of assets.data??[]) {
    const data=asset.data;
    const reg=data?.registration_number;
    if (typeof reg!=='string'||!(/^[A-Z]{3}[0-9]{2}[A-Z0-9]$/).test(reg)||
        data.active===false||data.in_use===false||data.fordonskontroll?.archived===true) continue;
    active.set(asset.object_id,reg);
  }
  const bySource=new Map<string,{assetId:string;registration:string}>();
  for (const ref of references.data??[]) {
    const registration=active.get(ref.object_id);
    if (registration) bySource.set(ref.external_id,{assetId:ref.object_id,registration});
  }

  try {
    const candidates=new Map<string,{reg:string;matches:string[];fields:RegistryWeights;ambiguous:[]}>();
    const cursorHistory=new Set<string>();
    const headers:Record<string,string>={Accept:'application/json',Authorization:`Bearer ${token}`};
    if (secret) headers['X-TOKEN-SECRET']=secret;
    const deadline=AbortSignal.timeout(22000);
    let cursor:string|undefined;
    for (let page=0;page<20;page++) {
      const target=new URL(sourceUrl);
      target.searchParams.set('append','weights,axles,measurements,coupling');
      target.searchParams.set('limit','100');
      if (cursor) target.searchParams.set('cursor',cursor);
      const upstream=await fetch(target,{headers,redirect:'error',signal:deadline});
      if (!upstream.ok) return reply({error:`Fordonskontroll avvisade uppslaget (HTTP ${upstream.status}).`},502);
      const payload:unknown=await upstream.json();
      if (!record(payload)||!Array.isArray(payload.data)) return reply({error:'Oväntat svar från Fordonskontroll.'},502);
      for (const row of payload.data.filter(record)) {
        const sourceId=String(row.id), match=bySource.get(sourceId);
        if (!match||!matchRegisteredVehicle(row,sourceId,match.registration)) continue;
        const fields=registryWeights(row);
        if (Object.keys(fields).length) candidates.set(match.assetId,{
          reg:match.registration,matches:[match.assetId],fields,ambiguous:[],
        });
      }
      const next=payload.next_cursor;
      if (typeof next!=='string'||!next) {
        const rows=[...candidates.values()].sort((a,b)=>a.reg.localeCompare(b.reg));
        return reply({candidates:rows,unmatched:active.size-rows.length,expected:active.size});
      }
      if (cursorHistory.has(next)) break;
      cursorHistory.add(next);
      cursor=next;
    }
    return reply({error:'Fordonskontrolls sidindelning kunde inte läsas färdigt.'},502);
  } catch {
    return reply({error:'Fordonskontroll kunde inte svara på det tekniska uppslaget.'},502);
  }
});
