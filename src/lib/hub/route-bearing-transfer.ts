import type {BearingSection} from './route-bearing';

const isBk2OrBk3=(section:BearingSection)=>section.roadClass===2||section.roadClass===3;

export function finalBearingRestrictionStart(sections:readonly BearingSection[]){
  let start=sections.length;
  while(start>0&&isBk2OrBk3(sections[start-1]))start--;
  return start>0&&start<sections.length?start:null;
}

export function transferSearchPoint(sections:BearingSection[]){
  const at=sections.findIndex(isBk2OrBk3);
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
