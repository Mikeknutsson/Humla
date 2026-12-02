import {classifyBearing,mostRestrictiveRoadClass,type RoadClass,type RoadLine,type RoutePoint} from './route-bearing';

const endpoint='https://vektor.trafikverket.se/gis/rest/services/TVTF/Trafikverkets_b%C3%A4righetsklasser_extern/MapServer/0/query';
type Feature={
  attributes:{OBJECTID:number; Barighetsklass:number; BarighetsklassVinter:number|null};
  geometry?:{paths?:number[][][]};
};
const classCode=(value:number):RoadClass=>value===1||value===2||value===3||value===4||value===5?value:0;

async function query(path:RoutePoint[],signal:AbortSignal):Promise<Feature[]>{
  const geometry={paths:[path.map(p=>[+p.lng.toFixed(6),+p.lat.toFixed(6)])]};
  const params=new URLSearchParams({
    f:'json',geometry:JSON.stringify(geometry),geometryType:'esriGeometryPolyline',inSR:'4326',
    outSR:'4326',distance:'35',units:'esriSRUnit_Meter',returnGeometry:'true',
    outFields:'OBJECTID,Barighetsklass,BarighetsklassVinter',
  });
  const result=await fetch(endpoint+'?'+params,{signal,cache:'no-store'});
  if(!result.ok)throw new Error('Trafikverkets vägdata är tillfälligt otillgängliga.');
  const payload=await result.json() as {features?:Feature[];exceededTransferLimit?:boolean;error?:unknown};
  if(payload.error||!Array.isArray(payload.features))throw new Error('Trafikverket kunde inte svara på vägfrågan.');
  if(payload.exceededTransferLimit){
    if(path.length<=2)throw new Error('Vägunderlaget blev ofullständigt för rutten.');
    const mid=Math.floor(path.length/2);
    return [...await query(path.slice(0,mid+1),signal),...await query(path.slice(mid),signal)];
  }
  return payload.features;
}

export async function inspectBearing(path:RoutePoint[],signal:AbortSignal){
  const chunks:RoutePoint[][]=[];
  for(let i=0;i<path.length-1;i+=69)chunks.push(path.slice(i,i+70));
  const features=new Map<number,Feature>();
  for(let i=0;i<chunks.length;i+=6){
    const results=await Promise.all(chunks.slice(i,i+6).map(chunk=>query(chunk,signal)));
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
  return classifyBearing(path,roads);
}
