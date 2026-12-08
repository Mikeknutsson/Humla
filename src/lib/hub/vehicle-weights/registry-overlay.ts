import {mergeMissingRegistryFields} from './registry-import';
import type {Workspace,Technical} from './model';

export type RegistryObservations = Record<string,{value:unknown;source:string;at:string;review?:boolean}>;
const technicalKeys=['tareKg','registeredKg','registeredPayloadKg','technicalKg','trainKg','towKg','lengthMm','axleCount','axleGapsMm','axles','groups'] as const;

export function withRegistryWeights(workspace:Workspace,observations:Record<string,RegistryObservations>) {
  let config=workspace.config;
  for(const asset of workspace.assets) {
    const row=observations[asset.id];
    if(!row)continue;
    for(const field of technicalKeys) {
      const entry=row[field];
      if(!entry||entry.review||!entry.at||!entry.source.endsWith('Vägtrafikregistret'))continue;
      config=mergeMissingRegistryFields(config,[{
        reg:asset.reg,matches:[asset.id],fields:{[field]:entry.value} as Partial<Technical>,
      }],entry.at.slice(0,10),entry.source).config;
    }
  }
  return {...workspace,config};
}
