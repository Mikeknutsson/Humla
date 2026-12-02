import {pathMeters,type RoadLine,type RoutePoint} from './route-bearing';

type Edge={to:number; metres:number};
type Link={a:number;b:number;length:number;conditional:boolean};
type QueueItem={node:number;cost:number};
const nodeKey=(p:RoutePoint)=>p.lat.toFixed(5)+','+p.lng.toFixed(5);

// The graph only suggests waypoints. Google must route through them and the
// resulting geometry is checked independently before being shown as BK4.
export function bk4WaypointOptions(roads:RoadLine[],from:RoutePoint,to:RoutePoint):RoutePoint[][]{
  const nodes=[from,to];
  const known=new Map<string,number>();
  const links:Link[]=[];
  function index(p:RoutePoint){
    const key=nodeKey(p);
    const found=known.get(key);
    if(found!==undefined)return found;
    const i=nodes.push(p)-1;
    known.set(key,i);
    return i;
  }
  for(const road of roads){
    if(road.roadClass!==4&&road.roadClass!==5)continue;
    for(let i=1;i<road.path.length;i++){
      const a=index(road.path[i-1]),b=index(road.path[i]);
      if(a!==b)links.push({a,b,length:pathMeters([nodes[a],nodes[b]]),conditional:road.roadClass===5});
    }
  }

  function search(allowConditions:boolean){
    const edges:Edge[][]=nodes.map(()=>[]);
    const connect=(a:number,b:number,metres:number)=>{edges[a].push({to:b,metres});edges[b].push({to:a,metres});};
    for(const l of links){
      if(l.conditional&&!allowConditions)continue;
      connect(l.a,l.b,l.length*(l.conditional?1.12:1));
      for(const end of [0,1]){
        const p=nodes[end],a=nodes[l.a],b=nodes[l.b],xScale=111195*Math.cos(p.lat*Math.PI/180);
        const x=(a.lng-p.lng)*xScale,y=(a.lat-p.lat)*111195;
        const dx=(b.lng-a.lng)*xScale,dy=(b.lat-a.lat)*111195;
        const square=dx*dx+dy*dy;
        const t=square?Math.max(0,Math.min(1,-(x*dx+y*dy)/square)):0;
        const meters=Math.hypot(x+t*dx,y+t*dy);
        if(meters<=25){
          connect(end,l.a,meters+l.length*t);
          connect(end,l.b,meters+l.length*(1-t));
        }
      }
    }
    const distance=nodes.map(()=>Infinity),parent=nodes.map(()=>-1);
    const queue:QueueItem[]=[];
    const push=(item:QueueItem)=>{
      let i=queue.length;
      queue.push(item);
      while(i>0){
        const p=(i-1)>>1;
        if(queue[p].cost<=item.cost)break;
        queue[i]=queue[p];i=p;
      }
      queue[i]=item;
    };
    const pop=()=>{
      const item=queue[0],last=queue.pop()!;
      if(!queue.length)return item;
      let i=0;
      while(i*2+1<queue.length){
        let child=i*2+1;
        if(child+1<queue.length&&queue[child+1].cost<queue[child].cost)child++;
        if(queue[child].cost>=last.cost)break;
        queue[i]=queue[child];i=child;
      }
      queue[i]=last;
      return item;
    };
    distance[0]=0;
    push({node:0,cost:0});
    while(queue.length){
      const {node,cost}=pop();
      if(node===1)break;
      if(cost!==distance[node])continue;
      for(const e of edges[node]){
        const next=cost+e.metres;
        if(next>=distance[e.to])continue;
        parent[e.to]=node;distance[e.to]=next;push({node:e.to,cost:next});
      }
    }
    if(parent[1]===-1)return [];
    const path:RoutePoint[]=[];
    for(let node=parent[1];node>1;node=parent[node])path.push(nodes[node]);
    return [from,...path.reverse(),to];
  }

  const options:RoutePoint[][]=[];
  for(const allowConditions of [false,true]){
    const path=search(allowConditions);
    if(path.length<3)continue;
    const length=pathMeters(path);
    const step=Math.max(350,length/9);
    const via:RoutePoint[]=[];
    let travelled=0,last=0;
    for(let i=1;i<path.length-1;i++){
      travelled+=pathMeters([path[i-1],path[i]]);
      if(travelled-last<step||length-travelled<40)continue;
      via.push(path[i]);last=travelled;
    }
    if(!via.length)via.push(path[Math.floor(path.length/2)]);
    if(!options.some(other=>other.map(nodeKey).join('|')===via.map(nodeKey).join('|')))options.push(via);
  }
  return options;
}
