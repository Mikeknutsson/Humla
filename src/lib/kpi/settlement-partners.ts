import {settlementPath} from './transport-paths';

export const settlementsPath='/kpi/transportadministration/avrakningskontroller';
export const settlementLinks=[
 {name:'Stena',href:settlementPath},
 {name:'Björklunds grus',href:settlementsPath+'/bjorklunds-grus'},
 {name:'Flexilast',href:settlementsPath+'/flexilast'},
] as const;
