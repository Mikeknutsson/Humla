import {carrierFits, inScope, hasNoSeparateCarrier, materialTrailerCarrier, type Asset, type RoadBearingClass, type Config, type Evidence, type Pair, type Profile, type Scenario, type Technical, type VehicleDetails, type Workspace} from './model';
import {axleKg, groupKg, inWinter, minimumGap, tableKg} from './rules';

type Constraint = {x: number; y: number; max: number; label: string};
type Point = [number, number];
type Status = 'verified' | 'preliminary' | 'blocked' | 'missing';
export type WeightResult = {
  status: Status;
  grossKg: number | null;
  payloadKg: number | null;
  loadingKg: Point | null;
  preliminaryLoadingKg?: {truck: Point; trailer?: Point};
  factor: string;
  missing: string[];
};
export type Calculation = {
  truck: string;
  trailer?: string;
  units: {reg: string; tareKg?: number; carrierKg?: number; carrierAddedKg?: number; carrierAssumed?: boolean; equipmentKg?: number; registeredKg?: number; registeredPayloadKg?: number; estimatedBogieCapsKg?: [number, number]}[];
  tareKg: number | null;
  registeredKg: number | null;
  axles: number | null;
  BK1: WeightResult;
  BK4: WeightResult;
};

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const sum = (values: number[]) => values.reduce((a,b) => a+b,0);
const total = (values: (number | undefined)[]) => values.every(finite) ? sum(values as number[]) : null;
const verified = (e?: Evidence) => Boolean(e?.verifiedOn && e.reference);
const missingResult = (status: Status, factor: string, missing: string[] = []): WeightResult =>
  ({status,factor,missing,grossKg:null,payloadKg:null,loadingKg:null});

export function companyRestriction(config: Config, truck: Asset, trailer: Asset | undefined, transport: Scenario['transport']) {
  if (truck.kind !== 'truck' || (trailer && trailer.kind !== 'trailer')) return 'Fel fordonsklass';
  if (truck.status !== 'active' || (trailer && trailer.status !== 'active')) return 'Fordonet är inaktivt';
  if (!inScope(truck,config) || (trailer && !inScope(trailer,config))) return 'Fordonet ingår inte i den tunga fordonsflottan';
  if (trailer && config.vehicles[truck.id]?.noTow) return 'Lastbilen saknar drag';
  if (trailer && config.vehicles[trailer.id]?.machineOnly && transport !== 'machine') return 'Släpet används endast för maskintransport';
  const fixed = config.pairs.find(p => p.rule === 'fixed' && (p.truck === truck.id || p.trailer === trailer?.id));
  if (fixed && (fixed.truck !== truck.id || fixed.trailer !== trailer?.id)) return 'Fast fordonskombination';
  if (trailer && config.pairs.some(p => p.truck === truck.id && p.trailer === trailer.id && p.rule === 'blocked')) return 'Spärrad fordonskombination';
}

function unit(asset: Asset, details: VehicleDetails | undefined, config: Config, scenario: Scenario, trailer: boolean) {
  const technical = details?.technical ?? {};
  const trailerPreset = trailer && scenario.transport === 'material' ? materialTrailerCarrier(config, details) : undefined;
  const fixedCarrier=hasNoSeparateCarrier(details);
  const carrierId = fixedCarrier ? undefined : trailer ? scenario.trailerCarrier || trailerPreset : scenario.truckCarrier;
  const override = fixedCarrier ? undefined : trailer ? scenario.trailerCarrierKg : scenario.truckCarrierKg;
  const carrier = config.carriers.find(c => c.id === carrierId && carrierFits(c,asset.kind));
  const included = fixedCarrier ? true : technical.carrierIncluded;
  // Legacy standards can fall back to the vehicle's registered flak weight.
  // A selected vehicle-specific carrier describes the actual type being modeled.
  const usesVehicleWeight = !carrier || (carrier.assumed && !carrier.vehicleKind && technical.carrierKg!==undefined);
  const carrierKg = override ?? (usesVehicleWeight ? technical.carrierKg : carrier?.kg);
  const presumedSeparate=technical.body==='07'||technical.body==='09'||trailerPreset!==undefined;
  const carrierAddedKg = included === true ? 0 : included === false || presumedSeparate ? carrierKg : undefined;
  const carrierAssumed = carrierAddedKg !== 0 && override===undefined && Boolean(carrier?.assumed &&
    (!usesVehicleWeight || !verified(details?.evidence.carrierKg)));
  const profile = technical.profiles?.[scenario.transport];
  const equipmentKg = technical.equipmentKg;
  const empty = total([technical.tareKg,carrierAddedKg,equipmentKg]);
  const output = {
    reg:asset.reg,tareKg:technical.tareKg,carrierKg,carrierAddedKg,carrierAssumed,equipmentKg,
    registeredKg:technical.registeredKg,registeredPayloadKg:technical.registeredPayloadKg,
    estimatedBogieCapsKg:trailer ? estimatedBogieCaps(details) : undefined,
  };
  return {asset,details,technical,carrierAddedKg,profile,empty,output};
}
type Unit = ReturnType<typeof unit>;

const axlesOf = (technical: Technical) => technical.axles ?? [];
const positionsOf = (technical: Technical) => {
  const positions = [0];
  for (const gap of technical.axleGapsMm ?? []) positions.push(positions[positions.length-1]+gap);
  return positions;
};
const spans = (indices: number[], positions: number[]) => positions[indices[indices.length-1]]-positions[indices[0]];
const last = <T>(a: T[]) => a[a.length-1];
const indices = (length: number, offset = 0) => Array.from({length},(_,i) => offset+i);
const axleRange = (first: number,count: number) => indices(count,first);

function estimatedBogieCaps(details?: VehicleDetails): [number, number] | undefined {
  const {axles,axleCount,axleGapsMm,groups} = details?.technical ?? {};
  if (groups !== undefined || axles?.length !== 4 || (axleCount ?? axles.length) !== 4 ||
      axleGapsMm?.length !== 3 || !verified(details?.evidence.axles) || !verified(details?.evidence.axleGapsMm)) return;
  const [front,middle,rear] = axleGapsMm;
  if (front >= 2000 || middle < 2000 || rear >= 2000) return;
  return [
    Math.min(axles[0].technicalKg+axles[1].technicalKg,groupKg(2,front,false)),
    Math.min(axles[2].technicalKg+axles[3].technicalKg,groupKg(2,rear,false)),
  ];
}

function usableProfile(unit: Unit): unit is Unit & {profile: Profile; empty: number} {
  const {profile,technical,empty,carrierAddedKg} = unit;
  const n = technical.axleCount ?? technical.axles?.length;
  return Boolean(profile && n && n >= 2 && n <= 12 && empty !== null &&
    profile.carrierKg === carrierAddedKg && profile.equipmentKg === technical.equipmentKg &&
    profile.emptyAxlesKg.length === n && profile.payloadShares.length === n &&
    Math.abs(sum(profile.emptyAxlesKg)-empty) <= 0.000001 && Math.abs(sum(profile.payloadShares)-1) <= 0.000001);
}

function missingUnit(unit: Unit) {
  const missing: string[] = [];
  const {technical:t,details,asset} = unit;
  const n = t.axleCount ?? t.axles?.length;
  const required: (keyof Technical)[] = ['tareKg','registeredKg','registeredPayloadKg','technicalKg','axles','axleGapsMm','groups','equipmentKg','lengthMm'];
  if (t.specialLimitKg !== undefined) required.push('specialLimitKg');
  for (const field of required) {
    if (t[field] === undefined || !verified(details?.evidence[field])) missing.push(`${asset.reg}: verifierad ${{
      tareKg:'tjänstevikt',registeredKg:'totalvikt',registeredPayloadKg:'maxlast',technicalKg:'teknisk totalvikt',
      axles:'axeldata',axleGapsMm:'axelavstånd',groups:'axelgrupper',equipmentKg:'utrustningsvikt',
      lengthMm:'fordonslängd',specialLimitKg:'särskild viktgräns',
    }[field as string] ?? field}`);
  }
  if (t.axles?.some(a=>a.driven===undefined||a.twin===undefined||a.air===undefined)) {
    missing.push(`${asset.reg}: drivning, dubbelmontage och fjädring per axel`);
  }
  if (!n || n !== t.axles?.length || n-1 !== t.axleGapsMm?.length) missing.push(`${asset.reg}: fullständig axelgeometri`);
  if (unit.carrierAddedKg === undefined || (!verified(details?.evidence.carrierIncluded) &&
      !details?.machineOnly && !(t.body==='10' && verified(details?.evidence.body)))) {
    missing.push(`${asset.reg}: kontrollera vad tjänstevikten inkluderar`);
  }
  if (unit.output.carrierAssumed) missing.push(`${asset.reg}: faktisk flakvikt behöver bekräftas`);
  if (!usableProfile(unit) || !verified(unit.profile.evidence)) missing.push(`${asset.reg}: uppmätt lastfördelning för vald utrustning`);
  if (t.restrictions && t.specialLimitKg === undefined) missing.push(`${asset.reg}: särskild begränsning behöver bedömas`);
  return missing;
}

// A preliminary calculation can still bound known axle groups without guessing
// load distribution. Combine non-overlapping axle and group limits.
function lowerClassAxleCap(bk:'BK2'|'BK3',t:Technical) {
  const count=t.axleCount??t.axles?.length;
  if(!count)return undefined;
  const gaps=t.axleGapsMm?.length===count-1?t.axleGapsMm:undefined;
  const prefix=[0];
  for(let n=1;n<=count;n++){
    const axle=t.axles?.[n-1]?.technicalKg??Infinity;
    let cap=prefix[n-1]+Math.min(axle,axleKg(bk,false));
    if(gaps&&n>=2&&gaps[n-2]<2000)cap=Math.min(cap,prefix[n-2]+groupKg(2,gaps[n-2],false,bk));
    if(gaps&&n>=3&&gaps[n-3]+gaps[n-2]<5000)cap=Math.min(cap,prefix[n-3]+groupKg(3,gaps[n-3]+gaps[n-2],false,bk));
    prefix.push(cap);
  }
  return prefix[count];
}

function preliminary(units: Unit[], bk: RoadBearingClass, missing: string[], scenario: Scenario, pair?: Pair): WeightResult {
  const knownSpan = (t: Technical) => t.axleGapsMm?.length && (t.axleCount ?? t.axles?.length) === t.axleGapsMm.length+1
    ? sum(t.axleGapsMm) : undefined;
  const caps = units.map(({technical:t,output},index) => {
    const bounds = [t.registeredKg,t.technicalKg,t.specialLimitKg];
    if (output.estimatedBogieCapsKg) bounds.push(sum(output.estimatedBogieCapsKg));
    const span=knownSpan(t);
    if (span!==undefined) bounds.push(tableKg(bk,span,index===1));
    if(bk==='BK2'||bk==='BK3')bounds.push(lowerClassAxleCap(bk,t));
    if(index===0&&bk==='BK2'&&t.axleCount===2)bounds.push(18000);
    if (index===0 && bk==='BK1' && t.axleCount) bounds.push(t.axleCount===2?18000:t.axleCount===3?28000:32000);
    if (t.tareKg!==undefined && t.registeredPayloadKg!==undefined) bounds.push(t.tareKg+t.registeredPayloadKg);
    const known = bounds.filter(finite);
    return known.length ? Math.min(...known) : null;
  });
  // Okänd extra utrustning kan minska den verkliga nyttolasten. Dra endast av
  // dokumenterad egenvikt i det preliminära taket och behåll utrustningsfältet tomt.
  const unitEmpty = units.map(u=>u.empty??total([u.technical.tareKg,u.carrierAddedKg])??undefined);
  const empty = total(unitEmpty);
  const machineTrailer = units.length>1 && scenario.transport==='machine';
  if (machineTrailer && finite(unitEmpty[0]) && caps[0]!==null) caps[0]=Math.min(caps[0],unitEmpty[0]);
  const upper = total(caps.map(x=>x ?? undefined));
  const train = units.length > 1 ? units[0].technical.trainKg : undefined;
  const tow = units.length > 1 ? units[0].technical.towKg : undefined;
  const tableLimit={BK1:64000,BK2:51400,BK3:Infinity,BK4:74000}[bk];
  const bounds = [
    {kg:upper ?? Infinity,label:machineTrailer?'Maskinen lastas på släpet':'Kända individuella viktgränser'},
    {kg:tableLimit,label:`Tabellens yttersta gräns ${bk}`},
    {kg:train ?? Infinity,label:'Maximal tågvikt'},
    {kg:pair?.couplingKg ?? Infinity,label:'Kopplingsgräns'},
  ];
  if (tow !== undefined && caps[0] !== null) bounds.push({kg:caps[0]+tow,label:'Maximal släpvagnsvikt'});
  if (units.length===2 && pair?.gapMm) {
    const length=total([knownSpan(units[0].technical),pair.gapMm,knownSpan(units[1].technical)]);
    if (length!==null) bounds.push({kg:tableKg(bk,length),label:`Bruttoviktstabell ${bk}, hela ekipaget`});
  }
  bounds.sort((a,b)=>a.kg-b.kg);
  if (empty === null || upper === null) return missingResult('missing',missing[0] ?? 'Tekniska uppgifter saknas',missing);
  if (bounds[0].kg < empty) return missingResult('preliminary',`Uppgiven egenvikt överstiger gränsen: ${bounds[0].label}`,missing);
  const payloadKg=bounds[0].kg-empty;
  const emptyTruck=unitEmpty[0]!;
  const truckCap=caps[0]!-emptyTruck;
  const trailerCap=units.length===2 ? Math.min(caps[1]!,tow??Infinity)-unitEmpty[1]! : 0;
  let preliminaryLoadingKg: WeightResult['preliminaryLoadingKg'];
  if (truckCap>=0 && trailerCap>=0 && payloadKg<=truckCap+trailerCap) {
    preliminaryLoadingKg={
      truck:[Math.max(0,payloadKg-trailerCap),Math.min(payloadKg,truckCap)],
      trailer:units.length===2 ? [Math.max(0,payloadKg-truckCap),Math.min(payloadKg,trailerCap)] : undefined,
    };
  }
  return {...missingResult('preliminary',bounds[0].label,missing),grossKg:bounds[0].kg,payloadKg,preliminaryLoadingKg};
}

// Exakt maximering i hela kg. Skär först den kontinuerliga polygonen och pröva
// sedan heltalslaster i fallande totalvikt med analytiska intervall för bilens last.
function maximize(constraints: Constraint[]): Point | null {
  let polygon: Point[] = [[0,0],[74000,0],[74000,74000],[0,74000]];
  for (const row of constraints) {
    const evaluate = ([x,y]: Point) => row.x*x+row.y*y-row.max;
    const clipped: Point[] = [];
    for (let i=0;i<polygon.length;i++) {
      const first=polygon[i], second=polygon[(i+1)%polygon.length];
      const a=evaluate(first), b=evaluate(second);
      if (a <= 1e-8) clipped.push(first);
      if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
        const f=a/(a-b);
        clipped.push([first[0]+f*(second[0]-first[0]),first[1]+f*(second[1]-first[1])]);
      }
    }
    polygon=clipped;
    if (!polygon.length) return null;
  }
  for (let weight=Math.floor(Math.max(...polygon.map(([x,y])=>x+y))+1e-8);weight>=0;weight--) {
    let low=0, high=weight;
    for (const row of constraints) {
      const coefficient=row.x-row.y, right=row.max-row.y*weight;
      if (coefficient > 0) high=Math.min(high,Math.floor(right/coefficient+1e-8));
      else if (coefficient < 0) low=Math.max(low,Math.ceil(right/coefficient-1e-8));
      else if (right < -1e-8) {high=-1;break;}
    }
    if (low <= high) return [low,weight-low];
  }
  return null;
}

function calculateClass(bk: RoadBearingClass, truck: Unit, trailer: Unit | undefined, pair: Pair | undefined, scenario: Scenario): WeightResult {
  const units = trailer ? [truck,trailer] : [truck];
  const missing = units.flatMap(missingUnit);
  const tt = truck.technical;
  const st = trailer?.technical;
  const pairGap = pair?.gapMm ?? (tt.hitchToAxleMm !== undefined && st?.hitchToAxleMm !== undefined
    ? tt.hitchToAxleMm+st.hitchToAxleMm : undefined);
  if (tt.lengthMm !== undefined && tt.lengthMm > 25250) missing.push('Fordonslängden kräver separat bedömning');
  if (trailer) {
    if (tt.trainKg === undefined || !verified(truck.details?.evidence.trainKg)) missing.push('Verifierad tågvikt');
    if (tt.towKg === undefined || !verified(truck.details?.evidence.towKg)) missing.push('Verifierad maximal släpvagnsvikt');
    if (!verified(pair?.evidence) || pair?.couplingKg === undefined || pair.zeroVertical !== true) missing.push('Verifierat kopplingsunderlag för det aktuella ekipaget');
    if (!pairGap || (pair?.gapMm === undefined && (!verified(truck.details?.evidence.hitchToAxleMm) || !verified(trailer.details?.evidence.hitchToAxleMm)))) missing.push('Mått mellan bilens sista och släpets första axel');
    if (!pair?.lengthMm || pair.lengthMm > 25250) missing.push('Kontrollerad ekipagelängd inom 25,25 m');
  }
  if (missing.length || !usableProfile(truck) || (trailer && !usableProfile(trailer))) return preliminary(units,bk,missing,scenario,pair);

  const truckCount = truck.profile.emptyAxlesKg.length;
  const truckIndices = indices(truckCount);
  const trailerIndices = trailer ? indices(trailer.profile.emptyAxlesKg.length,truckCount) : [];
  const truckPositions = positionsOf(tt);
  const positions = [...truckPositions,...(st ? positionsOf(st).map(p=>p+last(truckPositions)+pairGap!) : [])];
  const axles = [...axlesOf(tt), ...(st ? axlesOf(st) : [])];
  const empty = [...truck.profile.emptyAxlesKg, ...(trailer?.profile.emptyAxlesKg ?? [])];
  const truckShares = [...truck.profile.payloadShares,...trailerIndices.map(()=>0)];
  const trailerShares = [...truckIndices.map(()=>0),...(trailer?.profile.payloadShares ?? [])];
  const gross = sum(empty);
  const combo = [...truckIndices,...trailerIndices];
  const driven = truckIndices.filter(i=>axles[i].driven);
  if (!driven.length || trailerIndices.some(i=>axles[i].driven)) return preliminary(units,bk,['Kontrollera drivande axlar'],scenario,pair);
  const constraints: Constraint[] = [];
  const weight = (group: number[], max: number, label: string) => {
    constraints.push({x:sum(group.map(i=>truckShares[i])),y:sum(group.map(i=>trailerShares[i])),
      max:max-sum(group.map(i=>empty[i])),label});
  };
  const ratio = (a: number[], b: number[], r: number, label: string) => {
    const difference = (loads: number[]) => r*sum(b.map(i=>loads[i]))-sum(a.map(i=>loads[i]));
    constraints.push({x:difference(truckShares),y:difference(trailerShares),max:-difference(empty),label});
  };

  function equipmentAllowance(group: number[], base: number, alternative: number, label: string) {
    const drive = group.filter(i=>axles[i].driven);
    if (drive.some(i=>axles[i].twin && axles[i].air)) {
      weight(group,alternative,label);
    } else if (drive.length && drive.every(i=>axles[i].twin)) {
      weight(group,base,label);
      const basic = constraints.pop()!;
      weight(group,alternative,label);
      const enhanced = constraints.pop()!;
      // Samma regel kan uppfyllas vid den lägre vikten, även utan 9,5-tonsvillkoret.
      for (const i of group) weight([i],9500,`${label}, 9,5 ton per axel`);
      variants.push({basic,enhanced,conditional:constraints.splice(constraints.length-group.length)});
    } else weight(group,base,label);
  }

  const variants: {basic:Constraint;enhanced:Constraint;conditional:Constraint[]}[] = [];
  if (!trailer) constraints.push({x:0,y:1,max:0,label:'Enkelbil'});
  if (trailer && scenario.transport === 'machine') constraints.push({x:1,y:0,max:0,label:'Maskinen lastas på släpet'});
  for (const [unit, group] of [[truck,truckIndices],[trailer,trailerIndices]] as const) {
    if (!unit) continue;
    const t=unit.technical;
    const name=unit.asset.reg;
    weight(group,t.registeredKg!,`Registrerad totalvikt ${name}`);
    weight(group,t.technicalKg!,`Teknisk totalvikt ${name}`);
    weight(group,t.tareKg!+t.registeredPayloadKg!,`Registrerad maxlast ${name}`);
    if (t.specialLimitKg !== undefined) weight(group,t.specialLimitKg,`Särskild viktgräns ${name}`);
    weight(group,tableKg(bk,spans(group,positions),unit===trailer),`Bruttoviktstabell ${bk}, ${name}`);
    if (bk==='BK1' && unit===truck) {
      if (truckCount===2) weight(group,18000,'BK1, tvåaxlig lastbil');
      else equipmentAllowance(group,truckCount===3?25000:31000,truckCount===3?28000:32000,'BK1, lastbilens axelkonfiguration');
    }
    if(bk==='BK2'&&unit===truck&&truckCount===2)weight(group,18000,'BK2, tvåaxlig lastbil');
    if (bk==='BK4' && scenario.specialBk4 && unit===truck && !(t.firstRegistered && verified(unit.details?.evidence.firstRegistered) && t.firstRegistered <= '2018-12-31')) {
      equipmentAllowance(group,32000,74000,'BK4 med särskilda villkor, lastbilens dubbelmontage');
    }
    for (const g of t.groups!) {
      const groupAxles=axleRange(g.first+group[0],g.count);
      if (!groupAxles.every(i=>group.includes(i))) return preliminary(units,bk,[`${name}: ogiltig teknisk axelgrupp`],scenario,pair);
      weight(groupAxles,g.technicalKg,`Tekniskt ${g.count===2?'boggitryck':'trippelaxeltryck'} ${name}`);
    }
    for (const i of group) {
      weight([i],Math.min(axles[i].technicalKg,axleKg(bk,Boolean(axles[i].driven))),`Axeltryck ${name}, axel ${i-group[0]+1}`);
      for (const [count,threshold] of [[2,2000],[3,5000]]) {
        if (!group.includes(i+count-1)) continue;
        const groupAxles=axleRange(i,count), span=spans(groupAxles,positions);
        if (span>=threshold) continue;
        const label=`${count===2?'Boggitryck':'Trippelaxeltryck'} ${name}`;
        const normal=groupKg(count,span,false,bk), enhanced=groupKg(count,span,true,bk);
        if (normal!==enhanced && unit===truck) equipmentAllowance(groupAxles,normal,enhanced,label);
        else weight(groupAxles,normal,label);
      }
    }
  }

  if (trailer) {
    weight(combo,tableKg(bk,last(positions)),`Bruttoviktstabell ${bk}, hela ekipaget`);
    weight(combo,tt.trainKg!,'Maximal tågvikt');
    weight(combo,pair!.couplingKg!,'Verifierat kopplingsunderlag');
    weight(trailerIndices,tt.towKg!,'Maximal släpvagnsvikt');
    const edgeGroup = (ordered: number[]) =>
      ordered.length>=3 && Math.abs(positions[ordered[2]]-positions[ordered[0]])<5000 ? 3 :
        ordered.length>=2 && Math.abs(positions[ordered[1]]-positions[ordered[0]])<2000 ? 2 : 1;
    const rear=edgeGroup([...truckIndices].reverse());
    const front=edgeGroup(trailerIndices);
    if (pairGap! < minimumGap(bk,rear,front)) {
      // 4 kap. 13 § andra stycket. Strikt under respektive tabellvärde.
      for (let i=0;i<combo.length;i++) for (let j=i;j<combo.length;j++) {
        const group=axleRange(i,j-i+1);
        const mm=spans(group,positions);
        weight(group,(i>=truckCount ? tableKg(bk,mm,true) : Math.max(tableKg(bk,mm),tableKg(bk,mm,true)))-1,'Kort kopplingsavstånd, axelkombination enligt 4 kap. 13 §');
      }
    }
  }

  let alternatives: Constraint[][] = [constraints];
  for (const v of variants) alternatives = alternatives.flatMap(rows=>[
    [...rows,v.basic],[...rows,v.enhanced,...v.conditional],
  ]);
  if (trailer && truckCount===2 && driven.length===1 && inWinter(scenario.date)) {
    const start=constraints.length;
    ratio(driven,combo,0.25,'Vinterkrav, minst 25 % på drivaxeln');
    const driveRule=constraints.pop()!;
    ratio(truckIndices,trailerIndices,1/1.5,'Vinterkrav, släpvagnens vikt högst 1,5 gånger bilens');
    const trailerRule=constraints.pop()!;
    constraints.length=start;
    alternatives=alternatives.flatMap(rows=>[[...rows,driveRule],[...rows,trailerRule]]);
  }

  if (trailer && bk==='BK4') {
    weight(combo,64000,'BK4 över 64 ton, tekniska villkor');
    const base=constraints.pop()!;
    let higher: Constraint[] | undefined;
    if (pair?.bk4Over64 === true) {
      ratio(driven,combo,0.20,'BK4 över 64 ton, drivaxelbelastning');
      higher=[constraints.pop()!];
      if (scenario.specialBk4 && !(st!.firstRegistered && verified(trailer.details?.evidence.firstRegistered) && st!.firstRegistered <= '2018-12-31')) {
        ratio(trailerIndices.filter(i=>axles[i].twin),trailerIndices,0.65,'BK4 med särskilda villkor, 65 % på dubbelmonterade släpaxlar');
        higher.push(constraints.pop()!);
      }
    }
    alternatives=alternatives.flatMap(rows=>higher ? [[...rows,base],[...rows,...higher]] : [[...rows,base]]);
  }

  const evaluated = alternatives.map(rows=>({rows,point:maximize(rows)})).filter((v): v is {rows: Constraint[]; point: Point} => v.point!==null);
  const best = evaluated.sort((a,b)=>sum(b.point)-sum(a.point))[0];
  if (!best) return missingResult('blocked','Ingen lastfördelning uppfyller de kontrollerade viktgränserna');
  const [x,y]=best.point;
  const tight=best.rows.filter(r=>r.x>0||r.y>0).sort((a,b)=>
    (a.max-a.x*x-a.y*y)/Math.max(Math.abs(a.x),Math.abs(a.y))-(b.max-b.x*x-b.y*y)/Math.max(Math.abs(b.x),Math.abs(b.y)));
  const binding=[...new Set(tight.filter(row=>row.max-row.x*x-row.y*y<1).map(row=>row.label))];
  const factor=binding.slice(0,3).join(' · ') || tight[0]?.label || 'Lastfördelning';
  return {status:'verified',grossKg:gross+x+y,payloadKg:x+y,loadingKg:[x,y],factor,missing:[]};
}

function prepareCalculation(workspace: Workspace, scenario: Scenario) {
  const truck = workspace.assets.find(a=>a.id===scenario.truck);
  const trailer = workspace.assets.find(a=>a.id===scenario.trailer);
  if (!truck || (scenario.trailer && !trailer)) return null;
  const {config}=workspace;
  const a=unit(truck,config.vehicles[truck.id],config,scenario,false);
  const b=trailer && unit(trailer,config.vehicles[trailer.id],config,scenario,true);
  const units=b ? [a,b] : [a];
  const denied=companyRestriction(config,truck,trailer,scenario.transport);
  const pair=config.pairs.find(p=>p.truck===truck.id && p.trailer===trailer?.id);
  const weight=(bk:RoadBearingClass,specialBk4=scenario.specialBk4)=>denied
    ? missingResult('blocked',denied)
    : calculateClass(bk,a,b,pair,{...scenario,specialBk4});
  return {weight,summary:{
    truck:truck.id,trailer:trailer?.id,units:units.map(u=>u.output),
    tareKg:total(units.map(u=>u.empty ?? undefined)),registeredKg:total(units.map(u=>u.technical.registeredKg)),
    axles:total(units.map(u=>u.technical.axleCount ?? u.technical.axles?.length)),
  }};
}

export function calculate(workspace:Workspace,scenario:Scenario):Calculation|null {
  const prepared=prepareCalculation(workspace,scenario);
  return prepared?{...prepared.summary,BK1:prepared.weight('BK1'),BK4:prepared.weight('BK4')}:null;
}

export function calculateBk1(workspace:Workspace,scenario:Scenario) {
  const prepared=prepareCalculation(workspace,scenario);
  return prepared?{...prepared.summary,BK1:prepared.weight('BK1')}:null;
}

export function calculateRoadWeights(workspace:Workspace,scenario:Scenario) {
  const prepared=prepareCalculation(workspace,scenario);
  if(!prepared)return null;
  const {weight}=prepared;
  const bk1=weight('BK1');
  return {0:bk1,1:bk1,2:weight('BK2'),3:weight('BK3'),4:weight('BK4',false),5:weight('BK4',true)};
}
