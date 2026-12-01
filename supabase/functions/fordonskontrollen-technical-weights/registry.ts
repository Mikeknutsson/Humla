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
