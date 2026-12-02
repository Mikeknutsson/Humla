import type {RoutePoint} from './route-bearing';

export const maxRoutePoints = 60000;
const precision = 1e6;

export function encodeRoutePath(path:RoutePoint[]):string {
  let lat=0,lng=0;
  let encoded='';
  function append(delta:number){
    let value=delta<0?-delta*2-1:delta*2;
    while(value>=32){
      encoded+=String.fromCharCode((value%32)+95);
      value=Math.floor(value/32);
    }
    encoded+=String.fromCharCode(value+63);
  }
  for(const point of path){
    const y=Math.round(point.lat*precision),x=Math.round(point.lng*precision);
    append(y-lat);
    append(x-lng);
    lat=y;
    lng=x;
  }
  return encoded;
}

export function decodeRoutePath(encoded:string):RoutePoint[] | null {
  const path:RoutePoint[]=[];
  let at=0,lat=0,lng=0;
  function read():number|null{
    let value=0;
    for(let shift=0;shift<=25&&at<encoded.length;shift+=5){
      const digit=encoded.charCodeAt(at++)-63;
      if(digit<0||digit>63)return null;
      value+=(digit%32)*2**shift;
      if(digit<32)return value%2===0?value/2:-(value+1)/2;
    }
    return null;
  }
  while(at<encoded.length){
    if(path.length===maxRoutePoints)return null;
    const dy=read(),dx=read();
    if(dy===null||dx===null)return null;
    lat+=dy;
    lng+=dx;
    if(Math.abs(lat)>90*precision||Math.abs(lng)>180*precision)return null;
    path.push({lat:lat/precision,lng:lng/precision});
  }
  return path;
}

// Keep turns while dropping redundant vertices. Splitting the work into windows
// bounds runtime even when every vertex lies outside the one-metre tolerance.
export function simplifyRoutePath(path:RoutePoint[]):RoutePoint[] {
  const result=[path[0]];
  for(let offset=0;offset<path.length-1;offset+=255){
    const end=Math.min(offset+255,path.length-1);
    const origin=path[offset];
    const mx=111195*Math.cos(origin.lat*Math.PI/180);
    const points=path.slice(offset,end+1).map(p=>({x:(p.lng-origin.lng)*mx,y:(p.lat-origin.lat)*111195}));
    const spans:[number,number][]=[[0,points.length-1]];
    while(spans.length){
      const [start,last]=spans.pop()!;
      const a=points[start],b=points[last],dx=b.x-a.x,dy=b.y-a.y,length2=dx*dx+dy*dy;
      let farthest=-1,distance2=1;
      let furthestAlong=0,furthestIndex=start;
      for(let i=start+1;i<last;i++){
        const x=points[i].x-a.x,y=points[i].y-a.y;
        const t=length2?Math.max(0,Math.min(1,(x*dx+y*dy)/length2)):0;
        if(furthestIndex>start&&t<furthestAlong&&(furthestAlong-t)**2*length2>1){
          farthest=furthestIndex;
          break;
        }
        if(t>furthestAlong){furthestAlong=t;furthestIndex=i;}
        const d=(x-t*dx)**2+(y-t*dy)**2;
        if(d>distance2){farthest=i;distance2=d;}
      }
      if(farthest===-1)result.push(path[offset+last]);
      else spans.push([farthest,last],[start,farthest]);
    }
  }
  return result;
}
