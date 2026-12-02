import {classifyBearing,mostRestrictiveRoadClass,pathMeters,type RoadClass,type RoadLine,type RoutePoint} from './route-bearing';

import {bk4WaypointOptions} from './route-bearing-detour';

const endpoint='https://vektor.trafikverket.se/gis/rest/services/TVTF/Trafikverkets_b%C3%A4righetsklasser_extern/MapServer/0/query';
type Feature={
  attributes:{OBJECTID:number; Barighetsklass:number; BarighetsklassVinter:number|null};
  geometry?:{paths?:number[][][]};
};
const classCode=(value:number):RoadClass=>value===1||value===2||value===3||value===4||value===5?value:0;

async function query(path:RoutePoint[],signal:AbortSignal,corridor:number,bk4Only:boolean):Promise<Feature[]>{
  const geometry={paths:[path.map(p=>[+p.lng.toFixed(6),+p.lat.toFixed(6)])]};
  const params=new URLSearchParams({
    f:'json',geometry:JSON.stringify(geometry),geometryType:'esriGeometryPolyline',inSR:'4326',
    outSR:'4326',distance:String(corridor),units:'esriSRUnit_Meter',returnGeometry:'true',
    outFields:'OBJECTID,Barighetsklass,BarighetsklassVinter',
  });
  if(bk4Only)params.set('where','Barighetsklass IN (4,5)');
  const result=await fetch(endpoint+'?'+params,{signal,cache:'no-store'});
  if(!result.ok)throw new Error('Trafikverkets vägdata är tillfälligt otillgängliga.');
  const payload=await result.json() as {features?:Feature[];exceededTransferLimit?:boolean;error?:unknown};
  if(payload.error||!Array.isArray(payload.features))throw new Error('Trafikverket kunde inte svara på vägfrågan.');
  if(payload.exceededTransferLimit){
    if(path.length<=2)throw new Error('Vägunderlaget blev ofullständigt för rutten.');
    const mid=Math.floor(path.length/2);
    return [...await query(path.slice(0,mid+1),signal,corridor,bk4Only),...await query(path.slice(mid),signal,corridor,bk4Only)];
  }
  return payload.features;
}

async function readRoads(chunks:RoutePoint[][],signal:AbortSignal,corridor:number,bk4Only=false){
  const features=new Map<number,Feature>();
  for(let i=0;i<chunks.length;i+=6){
    const results=await Promise.all(chunks.slice(i,i+6).map(chunk=>query(chunk,signal,corridor,bk4Only)));
    for(const result of results)for(const feature of result)features.set(feature.attributes.OBJECTID,feature);
  }
  const roads:RoadLine[]=[];
  for(const {attributes:a,geometry} of features.values()){
    const normal=classCode(a.Barighetsklass);
    // The seasonal record cannot raise the planning limit or hide a documented BK2/BK3.
    const roadClass=a.BarighetsklassVinter==null?normal:mostRestrictiveRoadClass([normal,classCode(a.BarighetsklassVinter)]);
    for(const coordinates of geometry?.paths??[]){
      const points=coordinates.filter(([lng,lat])=>Number.isFinite(lat)&&Number.isFinite(lng))
        .map(([lng,lat])=>({lat,lng}));
      if(points.length>=2)roads.push({roadClass,path:points});
    }
  }
  return roads;
}

export async function inspectBearing(path:RoutePoint[],signal:AbortSignal){
  const chunks:RoutePoint[][]=[];
  for(let i=0;i<path.length-1;i+=69)chunks.push(path.slice(i,i+70));
  return classifyBearing(path,await readRoads(chunks,signal,35));
}

export async function searchBk4Waypoints(path:RoutePoint[],signal:AbortSignal){
  // Divide by geographical length to keep each wider NVDB query manageable.
  const chunks:RoutePoint[][]=[];
  let chunk=[path[0]],length=0;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],metres=pathMeters([a,b]);
    const steps=Math.max(1,Math.ceil(metres/8000));
    for(let part=1;part<=steps;part++){
      const point={lat:a.lat+(b.lat-a.lat)*part/steps,lng:a.lng+(b.lng-a.lng)*part/steps};
      chunk.push(point);
      length+=metres/steps;
      if(length>=18000||chunk.length>=70){
        chunks.push(chunk);chunk=[point];length=0;
      }
    }
  }
  if(chunk.length>1)chunks.push(chunk);
  const roads=await readRoads(chunks,signal,12000,true);
  return bk4WaypointOptions(roads,path[0],path[path.length-1]);
}
