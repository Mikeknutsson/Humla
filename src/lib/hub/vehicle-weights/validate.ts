import {fieldLabels, type Config, type Evidence, type Pair, type Profile, type Technical, type Workspace} from './model';

const record = (v: unknown): v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const number = (v: unknown, min=0, max=200000): v is number => typeof v==='number' && Number.isFinite(v) && v>=min && v<=max;
const integer = (v: unknown,min=0,max=200000) => number(v,min,max) && Number.isInteger(v);
const str = (v: unknown,max=250) => typeof v==='string' && v.length<=max;
export const validDate = (v: unknown): v is string => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const bool = (v: unknown) => typeof v==='boolean';
const array = (v: unknown, max: number, each: (x: unknown)=>boolean): boolean => Array.isArray(v) && v.length<=max && v.every(each);
const optional = (v: unknown, test: (x: unknown)=>boolean) => v===undefined || test(v);
const enumOf = (v: unknown,...values: string[]) => typeof v==='string' && values.includes(v);

function validEvidence(v: unknown): v is Evidence {
  return record(v) && enumOf(v.origin,'fordonskontrollen','registration','project','manual') &&
    str(v.reference,500) && !!String(v.reference).trim() && optional(v.verifiedOn,validDate);
}
function profile(v: unknown): v is Profile {
  return record(v) && integer(v.carrierKg) && integer(v.equipmentKg) &&
    array(v.emptyAxlesKg,12,x=>integer(x,1,40000)) &&
    array(v.payloadShares,12,x=>number(x,0,1)) && validEvidence(v.evidence);
}
const checks: {[K in keyof Required<Technical>]: (v: unknown)=>boolean} = {
  tareKg:v=>integer(v,1),registeredKg:v=>integer(v,1),registeredPayloadKg:v=>integer(v),
  technicalKg:v=>integer(v,1),trainKg:v=>integer(v,1),towKg:v=>integer(v,1),
  lengthMm:v=>integer(v,1,60000),axleCount:v=>integer(v,2,12),
  axleGapsMm:v=>array(v,11,n=>integer(n,1,55000)),
  axles:v=>array(v,12,x=>record(x)&&integer(x.technicalKg,1,40000)&&optional(x.driven,bool)&&optional(x.twin,bool)&&optional(x.air,bool)),
  groups:v=>array(v,6,x=>record(x)&&integer(x.first,0,11)&&[2,3].includes(Number(x.count))&&typeof x.count==='number'&&integer(x.technicalKg,1,65000)),
  axleConfiguration:v=>str(v),body:v=>typeof v==='string' && /^\d{2}$/.test(v),
  carrierIncluded:bool,carrierKg:v=>integer(v,0,30000),equipmentKg:v=>integer(v,0,30000),
  hitchType:v=>str(v),hitchToAxleMm:v=>integer(v,-10000,25000),
  hitchDKn:v=>number(v,0,1000),hitchDcKn:v=>number(v,0,1000),hitchSKg:v=>integer(v,0,50000),
  hitchVKn:v=>number(v,0,1000),specialLimitKg:v=>integer(v,1),restrictions:v=>str(v,3500),
  firstRegistered:validDate,profiles:v=>record(v)&&Object.entries(v).every(([k,x])=>enumOf(k,'material','machine')&&profile(x)),
};
export const validField = (field: keyof Technical, value: unknown) => Object.hasOwn(checks,field) && checks[field](value);

function isPair(v: unknown): v is Pair {
  return record(v) && str(v.truck,36) && str(v.trailer,36) &&
    optional(v.rule,x=>enumOf(x,'fixed','blocked','current')) && optional(v.label,str) &&
    optional(v.couplingKg,x=>integer(x,1)) && optional(v.gapMm,x=>integer(x,1,25000)) &&
    optional(v.lengthMm,x=>integer(x,1,60000)) && optional(v.zeroVertical,bool) && optional(v.bk4Over64,bool) &&
    optional(v.evidence,validEvidence);
}

export function validConfig(config: unknown, workspace: Workspace): config is Config {
  if (!record(config)||!record(config.vehicles)||!array(config.pairs,3500,isPair)||
      !array(config.carriers,100,v=>record(v)&&str(v.id,36)&&!!v.id&&str(v.name,100)&&!!String(v.name).trim()&&integer(v.kg,0,30000)&&bool(v.assumed)&&
        optional(v.vehicleKind,x=>enumOf(x,'truck','trailer'))&&optional(v.transport,x=>enumOf(x,'material','machine'))&&
        optional(v.source,x=>str(x,500)))) return false;
  const c=config as Config;
  const asset=new Map(workspace.assets.map(v=>[v.id,v]));
  const known=new Set([...asset.keys(),...Object.keys(workspace.config.vehicles)]);
  if (new Set(c.carriers.map(p=>p.id)).size!==c.carriers.length || !c.carriers.some(p=>p.id==='grus')) return false;
  if (Object.entries(c.vehicles).some(([id,v])=>!known.has(id)||!record(v)||!record(v.technical)||!record(v.evidence)||
      !optional(v.scope,x=>enumOf(x,'include','exclude'))||!optional(v.noTow,bool)||!optional(v.machineOnly,bool)||
      Object.entries(v.technical).some(([k,x])=>!Object.hasOwn(fieldLabels,k)||!validField(k as keyof Technical,x))||
      Object.entries(v.evidence).some(([k,e])=>!Object.hasOwn(v.technical,k)||!validEvidence(e)))) return false;
  const keys=new Set<string>(), trucks=new Set<string>(), trailers=new Set<string>();
  for (const p of c.pairs) {
    const key=`${p.truck}/${p.trailer}`;
    const knownPair=workspace.config.pairs.some(q=>q.truck===p.truck&&q.trailer===p.trailer);
    if (keys.has(key)||(!knownPair&&(asset.get(p.truck)?.kind!=='truck'||asset.get(p.trailer)?.kind!=='trailer'))) return false;
    keys.add(key);
    if (p.rule!=='fixed') continue;
    if (trucks.has(p.truck)||trailers.has(p.trailer)||c.vehicles[p.truck]?.noTow) return false;
    trucks.add(p.truck);trailers.add(p.trailer);
  }
  return true;
}
