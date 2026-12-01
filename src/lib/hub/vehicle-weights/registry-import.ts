import type {Config, Technical} from './model';
import {validField} from './validate';

type RegistryCandidate={reg:string;matches:string[];fields:Partial<Technical>};

export function mergeMissingRegistryFields(config:Config,candidates:RegistryCandidate[],date:string,reference:string) {
  const vehicles={...config.vehicles};
  let fieldCount=0;
  let vehicleCount=0;
  for (const candidate of candidates) {
    if (candidate.matches.length!==1) continue;
    const id=candidate.matches[0];
    const current=vehicles[id];
    if (current?.scope!=='include') continue;
    const technical={...current.technical};
    const evidence={...current.evidence};
    let added=0;
    for (const [field,value] of Object.entries(candidate.fields)) {
      const key=field as keyof Technical;
      if (key==='profiles' || Object.hasOwn(technical,key) || !validField(key,value)) continue;
      Object.assign(technical,{[key]:value});
      evidence[key]={origin:'fordonskontrollen',reference:`${reference} · ${candidate.reg}`,verifiedOn:date};
      added++;
    }
    if (!added) continue;
    if (technical.profiles) {
      technical.profiles=Object.fromEntries(Object.entries(technical.profiles).map(([name,profile])=>
        [name,{...profile,evidence:{...profile.evidence,verifiedOn:undefined}}]));
    }
    vehicles[id]={...current,technical,evidence};
    fieldCount+=added;
    vehicleCount++;
  }
  return {config:fieldCount?{...config,vehicles}:config,fields:fieldCount,vehicles:vehicleCount};
}
