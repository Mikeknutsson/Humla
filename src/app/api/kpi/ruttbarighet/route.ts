import {stockholmDate} from '@/lib/hub/material-price-bank';
import {pathMeters,type BearingSection,type RoutePoint} from '@/lib/hub/route-bearing';
import {decodeRoutePath,maxRoutePoints,simplifyRoutePath} from '@/lib/hub/route-bearing-path';
import {inspectBearing,searchBk4Waypoints} from '@/lib/hub/route-bearing-nvdb';
import {finalBearingRestrictionStart} from '@/lib/hub/route-bearing-transfer';
import {calculateRoadWeights} from '@/lib/hub/vehicle-weights/calculate';
import {readVehicleWeights,vehicleWeightAccess} from '@/lib/hub/vehicle-weights/data';
import {defaultCarrier,inScope,vehiclePickerGroup,type Workspace} from '@/lib/hub/vehicle-weights/model';

export const runtime='nodejs';
export const maxDuration=60;
const fail=(error:string,status:number)=>Response.json({error},{status});
const active=(w:Workspace)=>w.assets.filter(a=>a.status==='active'&&inScope(a,w.config));
const validPoint=(p:RoutePoint)=>p&&Number.isFinite(p.lat)&&p.lat>=54&&p.lat<=70&&
  Number.isFinite(p.lng)&&p.lng>=10&&p.lng<=25;
const maxBodyBytes=3500000;
function parsePath(value:unknown){
  const path=typeof value==='string'?decodeRoutePath(value):value;
  if(!Array.isArray(path)||path.length<2||path.length>maxRoutePoints||!path.every(validPoint))return null;
  const length=pathMeters(path);
  return length>0&&length<=650000?simplifyRoutePath(path):null;
}

function summarizeBearing(sections:BearingSection[],weights:NonNullable<ReturnType<typeof calculateRoadWeights>>){
  const codes=[...new Set(sections.map(s=>s.roadClass))].sort((a,b)=>a-b);
  const limits=codes.map(code=>({code,weight:weights[code]}));
  const unresolved=limits.find(l=>l.weight.payloadKg===null);
  const problem=unresolved?unresolved.weight.factor:!limits.length?'Vägunderlag saknas för rutten.':undefined;
  const lowest=limits.sort((a,b)=>a.weight.payloadKg!-b.weight.payloadKg!)[0];
  return {problem,limit:!problem&&lowest?{
    roadClass:lowest.code,payloadKg:lowest.weight.payloadKg,grossKg:lowest.weight.grossKg,
    factor:lowest.weight.factor,vehicleStatus:lowest.weight.status,
  }:null};
}

export async function GET(){
  const access=await vehicleWeightAccess();
  if(access.status!=='ready')return fail('Behörighet till Fordonsvikter krävs.',access.status==='signed-out'?401:403);
  try{
    const w=await readVehicleWeights(access);
    return Response.json(active(w).map(a=>({
      id:a.id,reg:a.reg,kind:a.kind,group:vehiclePickerGroup(w,a),
      noTow:w.config.vehicles[a.id]?.noTow??false,
      fixed:w.config.pairs.find(p=>p.rule==='fixed'&&(a.kind==='truck'?p.truck:p.trailer)===a.id)?.[a.kind==='truck'?'trailer':'truck'],
    })),{headers:{'Cache-Control':'no-store'}});
  }catch{return fail('Fordonslistan kunde inte hämtas.',503);}
}

export async function POST(request:Request){
  const access=await vehicleWeightAccess();
  if(access.status!=='ready')return fail('Behörighet till Fordonsvikter krävs.',access.status==='signed-out'?401:403);
  if(Number(request.headers.get('content-length'))>maxBodyBytes)return fail('Ruttunderlaget är för stort.',413);
  const raw=await request.text();
  if(raw.length>maxBodyBytes)return fail('Ruttunderlaget är för stort.',413);
  const input=await Promise.resolve().then(()=>JSON.parse(raw)).catch(()=>null);
  const candidates:unknown=input?.encodedPaths??input?.paths;
  if(typeof input?.truck!=='string'||(input.trailer!==undefined&&typeof input.trailer!=='string')||
    !Array.isArray(candidates)||candidates.length===0||candidates.length>3){
    return fail('Rutten kunde inte tolkas.',400);
  }
  const paths=candidates.map(parsePath);
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(42000)]);
  if(input.action==='search-bk4'){
    const [main]=paths;
    if(paths.length!==1||!main||main.length>16000)return fail('Huvudrutten kunde inte tolkas.',400);
    try{return Response.json(await searchBk4Waypoints(main,signal));}
    catch{return fail('Sökningen efter BK4-omvägar kunde inte slutföras.',503);}
  }
  try{
    const w=await readVehicleWeights(access);
    const date=stockholmDate();
    const transport=w.config.vehicles[input.trailer]?.machineOnly?'machine':'material';
    const scenario={
      truck:input.truck,trailer:input.trailer,date,transport,specialBk4:false,
      truckCarrier:defaultCarrier(w,input.truck,transport),
      trailerCarrier:input.trailer?defaultCarrier(w,input.trailer,transport):undefined,
    } as const;
    const weights=calculateRoadWeights(w,scenario);
    if(!weights)return fail('Fordonet hittades inte.',404);
    if(weights[1].status==='blocked')return fail(weights[1].factor,422);
    const routes=await Promise.all(paths.map(async(path)=>{
      if(!path||path.length>16000){
        return {sections:[],problem:'Ruttens geometri kunde inte kontrolleras. Kontrollen stöder svenska rutter på högst 650 km.',limit:null};
      }
      try{
        const sections=await inspectBearing(path,signal);
        const startIndex=finalBearingRestrictionStart(sections);
        const beforeFinalRestriction=startIndex===null?undefined:{
          startIndex,...summarizeBearing(sections.slice(0,startIndex),weights),
        };
        return {sections,...summarizeBearing(sections,weights),beforeFinalRestriction};
      }catch{return {sections:[],problem:'Vägdata kunde inte hämtas för rutten. Försök igen.',limit:null};}
    }));
    return Response.json(routes);
  }catch{return fail('Bärighetskontrollen kunde inte slutföras.',503);}
}
