import {calculate, companyRestriction, type Calculation} from './calculate';
import {inScope, type BearingClass, type Scenario, type Workspace} from './model';

export type FleetInput = Pick<Scenario,'transport'|'date'|'specialBk4'> & {
  excluded?: string[];
  locks?: {truck: string; trailer: string}[];
  truckCarrier?: string;
  trailerCarrier?: string;
};

export function combinations(workspace: Workspace, input: FleetInput) {
  const available = workspace.assets.filter(a => a.status === 'active' && inScope(a,workspace.config) && !input.excluded?.includes(a.id));
  const trucks = available.filter(x=>x.kind==='truck');
  const trailers = available.filter(x=>x.kind==='trailer');
  const results: Calculation[] = [];
  for (const truck of trucks) for (const trailer of [undefined,...trailers]) {
    if (companyRestriction(workspace.config,truck,trailer,input.transport)) continue;
    results.push(calculate(workspace,{
      ...input,truck:truck.id,trailer:trailer?.id,
      truckCarrier:input.truckCarrier ?? defaultCarrier(workspace,truck.id,input.transport),
      trailerCarrier:input.trailerCarrier ?? (trailer && defaultCarrier(workspace,trailer.id,input.transport)),
    })!);
  }
  return {results,truckIds:trucks.map(t=>t.id),trailerIds:trailers.map(t=>t.id)};
}

export function defaultCarrier(workspace: Workspace, id: string, transport: Scenario['transport']) {
  const body = workspace.config.vehicles[id]?.technical.body;
  return transport === 'material' && (body==='07'||body==='09') ? 'grus' : undefined;
}

// Ungerska algoritmen, rektangulär minimering med minst en kolumn per rad.
export function assign(costs: number[][]): number[] {
  const n=costs.length;
  if (!n) return [];
  const m=costs[0].length;
  const u=new Array<number>(n+1).fill(0), v=new Array<number>(m+1).fill(0);
  const p=new Array<number>(m+1).fill(0), previous=new Array<number>(m+1).fill(0);
  for (let i=1;i<=n;i++) {
    p[0]=i;
    let j=0;
    const min=new Array<number>(m+1).fill(Infinity);
    const used=new Array<boolean>(m+1).fill(false);
    do {
      used[j]=true;
      const row=p[j];
      let delta=Infinity, next=0;
      for (let k=1;k<=m;k++) if (!used[k]) {
        const reduced=costs[row-1][k-1]-u[row]-v[k];
        if (reduced<min[k]) {min[k]=reduced;previous[k]=j;}
        if (min[k]<delta) {delta=min[k];next=k;}
      }
      for (let k=0;k<=m;k++) {
        if (used[k]) {u[p[k]]+=delta;v[k]-=delta;}
        else min[k]-=delta;
      }
      j=next;
    } while (p[j]!==0);
    do {
      const next=previous[j];
      p[j]=p[next];
      j=next;
    } while (j!==0);
  }
  const assignment=new Array<number>(n).fill(-1);
  for (let j=1;j<=m;j++) if (p[j]) assignment[p[j]-1]=j-1;
  return assignment;
}

const key = (truck: string,trailer?: string) => `${truck}/${trailer??''}`;

export function optimize(workspace: Workspace, input: FleetInput, data = combinations(workspace,input)) {
  const {results,truckIds,trailerIds}=data;
  const index=new Map(results.map(r=>[key(r.truck,r.trailer),r]));
  const locks=new Map<string,string>();
  const reserved=new Set<string>();
  const unavailable: string[]=[];
  for (const pair of [...workspace.config.pairs.filter(p=>p.rule==='fixed' && truckIds.includes(p.truck)), ...input.locks??[]]) {
    if (locks.get(pair.truck)===pair.trailer) continue;
    if (locks.has(pair.truck) || reserved.has(pair.trailer) || !index.has(key(pair.truck,pair.trailer))) {
      unavailable.push(pair.truck);
      continue;
    }
    locks.set(pair.truck,pair.trailer);
    reserved.add(pair.trailer);
  }
  const context = (bk: BearingClass) => {
    const rows=truckIds.filter(id=>!locks.has(id) && !unavailable.includes(id));
    const cols=trailerIds.filter(id=>!reserved.has(id));
    const valid = (t: string,s?: string) => {
      const row=index.get(key(t,s));
      return row?.[bk].status==='verified' && row[bk].payloadKg!==null ? row : undefined;
    };
    const lockedRows=[...locks].map(([t,s])=>valid(t,s)).filter((v): v is Calculation=>Boolean(v));
    const candidates=rows.map(t=>[...cols.map(s=>valid(t,s)),valid(t)]);
    const scale=rows.length+1;
    const score=(r?: Calculation) => r ? -scale*r[bk].payloadKg!-1 : 0;
    const scores=candidates.map((r,i)=>[
      ...cols.map((_,j)=>r[j] ? score(r[j]) : 100_000_000),
      ...rows.map((_,j)=>i===j ? score(r[cols.length]) : 100_000_000),
    ]);
    const selected=[...lockedRows,...assign(scores).map((col,row)=>candidates[row][Math.min(col,cols.length)]).filter((v):v is Calculation=>Boolean(v))];
    const current=truckIds.map(t=>{
      const p=workspace.config.pairs.find(p=>p.truck===t && (p.rule==='current'||p.rule==='fixed'));
      return p ? valid(t,p.trailer) : workspace.config.vehicles[t]?.noTow ? valid(t) : undefined;
    });
    const covered=new Set(selected.map(r=>r.truck));
    const payloadKg=selected.length ? selected.reduce((sum,r)=>sum+r[bk].payloadKg!,0) : null;
    const sameScope=current.filter((r):r is Calculation=>!!r && covered.has(r.truck));
    const baselineTrailers=sameScope.flatMap(r=>r.trailer?[r.trailer]:[]);
    const baselineKg=selected.length && sameScope.length===selected.length && baselineTrailers.length===new Set(baselineTrailers).size
      ? sameScope.reduce((sum,r)=>sum+r[bk].payloadKg!,0) : null;
    return {
      selected:selected.map(r=>({truck:r.truck,trailer:r.trailer,payloadKg:r[bk].payloadKg!,factor:r[bk].factor})),
      payloadKg,baselineKg,gainKg:payloadKg===null||baselineKg===null ? null : payloadKg-baselineKg,
      omitted:truckIds.filter(t=>!covered.has(t)),unavailable,
    };
  };
  return {BK1:context('BK1'),BK4:context('BK4')};
}
