import type {BearingSection} from './route-bearing';

export function transferSearchPoint(sections:BearingSection[]){
  const at=sections.findIndex(s=>s.roadClass===2||s.roadClass===3);
  if(at<0)return null;
  // Search near the approach to the first restriction. Every candidate's
  // actual access road is checked separately, including the terminal entrance.
  const approach=sections[at-1];
  return approach?.path.at(-1)??sections[at].path[0];
}

export function transferTrips(inboundKg:number|null,outboundKg:number|null){
  if(inboundKg===null||outboundKg===null||outboundKg<=0||inboundKg<=0)return null;
  return Math.ceil(inboundKg/outboundKg);
}
