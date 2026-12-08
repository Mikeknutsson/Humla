export type RegistryWeights = {
  tareKg?: number;
  registeredKg?: number;
  registeredPayloadKg?: number;
  trainKg?: number;
  towKg?: number;
  lengthMm?: number;
};

export const record=(value:unknown): value is Record<string,unknown> =>
  value!==null&&typeof value==='object'&&!Array.isArray(value);
const object=(value:unknown)=>record(value)?value:{};
const positiveKg=(value:unknown): value is number =>
  typeof value==='number'&&Number.isInteger(value)&&value>0&&value<=200000;

export function registryWeights(vehicle: Record<string,unknown>): RegistryWeights {
  const registry=object(vehicle.traffic_registry);
  const weights=object(registry.weights);
  const measurements=object(registry.measurements);
  const coupling=object(registry.coupling);
  const result:RegistryWeights={};
  if (positiveKg(weights.kerb)) result.tareKg=weights.kerb;
  // Lowered registration values need interpretation. Use the normal registered
  // total and max load only if there is no override or contradictory mass.
  if ((weights.total_lowered==null||weights.total_lowered===0) && positiveKg(weights.total) &&
      (result.tareKg===undefined||result.tareKg<=weights.total)) {
    result.registeredKg=weights.total;
    if (result.tareKg!==undefined && typeof weights.max_load==='number' &&
        weights.max_load===weights.total-result.tareKg) {
      result.registeredPayloadKg=weights.max_load;
    }
  }
  if (positiveKg(weights.max_combined)) result.trainKg=weights.max_combined;
  if (positiveKg(coupling.max_trailer_weight)) result.towKg=coupling.max_trailer_weight;
  if (typeof measurements.length==='number'&&Number.isFinite(measurements.length) &&
      measurements.length>0&&measurements.length<=60) {
    const mm=Math.round(measurements.length*1000);
    if (mm>0) result.lengthMm=mm;
  }
  return result;
}

export function matchRegisteredVehicle(row: Record<string,unknown>, sourceId: string, registration: string) {
  return String(row.id)===sourceId && typeof row.vrn==='string' &&
    row.vrn.trim().toUpperCase().replace(/\s/g,'')===registration;
}

const text=(value:unknown)=>typeof value==='string'&&value.trim().length>0&&value.trim().length<=140?value.trim():undefined;
const day=(value:unknown)=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return;
  const parsed=new Date(value+'T00:00:00Z');
  if(Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value)return value;
};
const axleCount=(value:unknown)=>typeof value==='number'&&Number.isInteger(value)&&value>=1&&value<=12?value:undefined;
const year=(value:unknown)=>typeof value==='number'&&Number.isInteger(value)&&value>=1900&&value<=2100?value:undefined;

export function registryFields(vehicle:Record<string,unknown>,now:string) {
  const registry=object(vehicle.traffic_registry);
  const identity=object(registry.identification);
  const engine=object(registry.engine);
  const inspections=object(registry.inspection);
  const status=object(registry.status);
  const fuels=Array.isArray(registry.fuel)?registry.fuel.filter(record).flatMap(f=>text(f.text)??[]):[];
  const result=text(inspections.prev_inspection_result);
  const facts:Record<string,{value:unknown;source:string;at:string;review?:boolean}>={};
  function add(fields:Record<string,unknown>,source:string) {
    for(const [key,value] of Object.entries(fields))if(value!==undefined&&value!==null&&value!=='')facts[key]={value,source,at:now};
  }
  add({internal:text(vehicle.internal_ref),make:text(vehicle.make),model:text(vehicle.model),type:text(vehicle.vehicle_type),vin:text(vehicle.vin)},'Fordonskontroll · fordonsregister');
  add({
    make:text(identity.make),model:text(identity.model),type:text(identity.vehicle_type),vin:text(identity.vin),
    year:year(identity.manufacturing_year)??year(identity.year),
    euro:text(engine.emission_class),fuel:fuels.length?[...new Set(fuels)].join(' / '):undefined,
    axleCount:axleCount(engine.number_of_axles),
    firstTraffic:day(status.first_time_in_traffic),firstRegistrationInspection:day(status.registration_inspection_first),
    inspection:day(inspections.prev_inspection),inspectionDue:day(inspections.next_inspection),
    inspectionResult:result==='GODK'?'Godkänd':result==='KBES'?'Krav på efterkontroll':result,
    inspectionFollowUp:day(inspections.command_expires_at),
    drivingProhibited:typeof inspections.driving_prohibited==='boolean'?inspections.driving_prohibited:undefined,
    ...registryWeights(vehicle),
  },'Fordonskontroll · Vägtrafikregistret');
  if(facts.year&&!year(identity.manufacturing_year))facts.year.review=true;
  if(facts.inspectionResult&&result!=='GODK'&&result!=='KBES')facts.inspectionResult.review=true;
  return facts;
}
