export type RoutePoint = {lat:number; lng:number};
export type RoadClass = 0 | 1 | 2 | 3 | 4 | 5;
export type RoadLine = {roadClass:RoadClass; path:RoutePoint[]};
export type BearingSection = RoadLine & {fromMeters:number; toMeters:number};

export function mostRestrictiveRoadClass(codes:RoadClass[]):RoadClass {
  // Unknown is planned as BK1. Retain any positively identified lower class.
  return ([3,2,0,1,5,4] as const).find(code=>codes.includes(code))??0;
}

const metres = 111195;
const cellSize = 40;
const sampleSize = 15;
const matchDistance = 22;
const ambiguityDistance = 7;

export function pathMeters(path:RoutePoint[]) {
  return path.slice(1).reduce((sum,b,i)=>{
    const a=path[i];
    return sum+Math.hypot((b.lat-a.lat)*metres,(b.lng-a.lng)*metres*Math.cos((a.lat+b.lat)*Math.PI/360));
  },0);
}

export function classifyBearing(path:RoutePoint[], roads:RoadLine[]):BearingSection[] {
  const centre=path[0];
  const longitudeScale=metres*Math.cos(centre.lat*Math.PI/180);
  const local=(p:RoutePoint)=>({x:(p.lng-centre.lng)*longitudeScale,y:(p.lat-centre.lat)*metres});
  type Segment={x:number;y:number;dx:number;dy:number;length:number;roadClass:RoadClass};
  const cells=new Map<string,Set<Segment>>();
  const key=(x:number,y:number)=>x+':'+y;
  for (const road of roads) for (let i=1;i<road.path.length;i++) {
    const a=local(road.path[i-1]),b=local(road.path[i]);
    const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
    if (!length) continue;
    const segment={...a,dx,dy,length,roadClass:road.roadClass};
    const steps=Math.ceil(length/cellSize);
    for(let n=0;n<=steps;n++) {
      const k=key(Math.floor((a.x+n/steps*dx)/cellSize),Math.floor((a.y+n/steps*dy)/cellSize));
      const cell=cells.get(k)??new Set<Segment>();
      cell.add(segment);
      cells.set(k,cell);
    }
  }

  function match(p:RoutePoint,dx:number,dy:number,length:number):RoadClass {
    const {x,y}=local(p);
    const cx=Math.floor(x/cellSize),cy=Math.floor(y/cellSize);
    const distances=new Map<RoadClass,number>();
    for(let i=cx-1;i<=cx+1;i++) for(let j=cy-1;j<=cy+1;j++) {
      for(const s of cells.get(key(i,j))??[]) {
        const dot=dx*s.dx+dy*s.dy;
        if(Math.abs(dot)<length*s.length*0.7)continue;
        const t=Math.max(0,Math.min(1,((x-s.x)*s.dx+(y-s.y)*s.dy)/s.length**2));
        const distance=Math.hypot(x-s.x-t*s.dx,y-s.y-t*s.dy);
        if(distance<=matchDistance && distance<(distances.get(s.roadClass)??Infinity))distances.set(s.roadClass,distance);
      }
    }
    const closest=[...distances].sort((a,b)=>a[1]-b[1]);
    // Nearby parallel roads, ramps and road-class changes are not interchangeable.
    if(!closest.length || (closest.length>1&&closest[1][1]-closest[0][1]<=ambiguityDistance)) {
      // Adjacent connected segments may have different classes. Keep the more restrictive
      // candidate, or mark unknown when the source has conflicting or seasonal data.
      const candidates=closest.filter(([,d])=>d-closest[0][1]<=ambiguityDistance).map(([code])=>code);
      return mostRestrictiveRoadClass(candidates);
    }
    return closest[0][0];
  }
  const sections:BearingSection[]=[];
  let travelled=0;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],dx=(b.lng-a.lng)*longitudeScale,dy=(b.lat-a.lat)*metres;
    const len=Math.hypot(dx,dy);
    if(!len)continue;
    const steps=Math.ceil(len/sampleSize);
    const point=(t:number)=>({lat:a.lat+(b.lat-a.lat)*t,lng:a.lng+(b.lng-a.lng)*t});
    for(let n=0;n<steps;n++){
      const roadClass=match(point((n+0.5)/steps),dx,dy,len);
      const from=travelled+n/steps*len,to=travelled+(n+1)/steps*len;
      const last=sections.at(-1),end=point((n+1)/steps);
      if(last?.roadClass===roadClass){
        last.toMeters=to;
        if(n===0)last.path.push(end);
        else last.path[last.path.length-1]=end;
      }else sections.push({roadClass,fromMeters:from,toMeters:to,path:[point(n/steps),end]});
    }
    travelled+=len;
  }
  return sections;
}
