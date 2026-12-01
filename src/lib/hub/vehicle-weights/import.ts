import {normalizeReg, type Asset, type Technical} from './model';

type Candidate = {
  reg: string;
  matches: string[];
  page: number;
  fields: Partial<Technical>;
  ambiguous: (keyof Technical)[];
};

const numberLabels: [keyof Technical,string][] = [
  ['tareKg','Tjänstevikt(?:\\s*\\(kg\\))?'],
  ['registeredKg','(?:Registrerad )?Totalvikt(?:\\s*\\(kg\\))?'],
  ['registeredPayloadKg','(?:Maxlast|Maximal lastvikt|Max lastvikt)(?:\\s*\\(kg\\))?'],
  ['technicalKg','(?:Tekniskt tillåten totalvikt|Teknisk totalvikt)(?:\\s*\\(kg\\))?'],
  ['trainKg','(?:Maximal tågvikt|Max tågvikt|Högsta sammanlagda bruttovikt)(?:\\s*\\(kg\\))?'],
  ['towKg','(?:Maximal släpvagnsvikt|Max släpvagnsvikt)(?:\\s*\\(kg\\))?'],
  ['axleCount','Antal axlar'],
  ['lengthMm','(?:Fordonslängd|Längd)(?:\\s*\\(mm\\))?'],
  ['carrierKg','(?:Flakvikt|Lastbärarens vikt)(?:\\s*\\(kg\\))?'],
  ['hitchToAxleMm','(?:Avstånd kopplingspunkt till axel|Kopplingspunkt till närmaste axel)(?:\\s*\\(mm\\))?'],
  ['hitchDKn','D[- ]värde(?:\\s*\\(kN\\))?'],['hitchDcKn','Dc[- ]värde(?:\\s*\\(kN\\))?'],
  ['hitchSKg','S[- ]värde(?:\\s*\\(kg\\))?'],['hitchVKn','V[- ]värde(?:\\s*\\(kN\\))?'],
  ['body','Karosstillägg'],
];
const numberedCodes: [keyof Technical,string][] = [
  ['tareKg','G'],['registeredKg','F\\.2'],['technicalKg','F\\.1'],['trainKg','F\\.3'],['towKg','O\\.1'],['axleCount','L'],
];

export function extractCandidates(pages: {num:number;text:string}[], assets: Asset[]): Candidate[] {
  const known = new Map<string,string[]>();
  for (const a of assets) known.set(normalizeReg(a.reg),[...known.get(normalizeReg(a.reg))??[],a.id]);
  const result: Candidate[]=[];
  for (const page of pages) {
    // Radankring hindrar till exempel "Teknisk totalvikt" från att bli registrerad totalvikt.
    const lines=page.text.replace(/\u00a0/g,' ');
    const labels=[...lines.matchAll(/(?:(?:\(A\)[ \t]*)?Registreringsnummer|Reg\.?[ \t]*nr\.?|(?:^|\n)[ \t]*\(A\))[ \t]*(?:\(A\))?[ \t]*[:\-]?[ \t]*([A-ZÅÄÖ]{3}\s*\d{2}[A-Z0-9])/gimu)];
    const headings=labels.length ? labels : [...lines.matchAll(/^\s*([A-ZÅÄÖ]{3}\s*\d{2}[A-Z0-9])(?=\s|$)/gmu)];
    for (const [i,heading] of headings.entries()) {
      const reg=normalizeReg(heading[1]);
      const block=lines.slice(heading.index+heading[0].length,headings[i+1]?.index??lines.length);
      const fields: Partial<Technical>={};
      const ambiguous: (keyof Technical)[]=[];
      for (const field of new Set([...numberLabels,...numberedCodes].map(([key])=>key))) {
        const patterns=[
          ...numberLabels.filter(([k])=>k===field).map(([,s])=>s),
          ...numberedCodes.filter(([k])=>k===field).map(([,s])=>`\\(${s}\\)`),
        ];
        const pattern=new RegExp(`(?:^|\\n)\\s*(?:${patterns.join('|')})\\s*[:=]?\\s*(\\d{1,6}(?:[ .]\\d{3}(?!\\d))*(?:,\\d+)?)(?:\\s*(kg|mm|kN|ton|m)\\b)?(?=[^\\d]|$)`,'giu');
        const values=[...block.matchAll(pattern)].map(m=>{
          const unit=m[2]?.toLowerCase();
          const value=Number(m[1].replace(/[ .]/g,'').replace(',','.'));
          return field==='body' ? m[1].padStart(2,'0') : value*(unit==='ton'||unit==='m'?1000:1);
        });
        const distinct=[...new Set(values)];
        if (distinct.length===1) Object.assign(fields,{[field]:distinct[0]});
        else if (distinct.length>1) ambiguous.push(field);
      }
      const axleGaps=[...block.matchAll(/^\s*Axelavstånd\s+(\d)\s*[-–]\s*(\d)\s*[:=]?\s*(\d{3,5})\s*(?:mm)?\s*$/gimu)]
        .filter(m=>Number(m[2])===Number(m[1])+1).sort((a,b)=>Number(a[1])-Number(b[1]));
      if (axleGaps.length && axleGaps.every((m,j)=>Number(m[1])===j+1) && fields.axleCount===axleGaps.length+1) {
        fields.axleGapsMm=axleGaps.map(m=>Number(m[3]));
      }
      const axleWeights=[...block.matchAll(/^\s*(?:Tekniskt (?:tillåtet )?)?axeltryck\s+(?:axel\s+)?(\d{1,2})\s*[:=]?\s*(\d{1,2}[ .]\d{3}|\d{4,5})\s*(?:kg)?\s*$/gimu)]
        .sort((a,b)=>Number(a[1])-Number(b[1]));
      if (axleWeights.length && axleWeights.every((m,j)=>Number(m[1])===j+1) && fields.axleCount===axleWeights.length) {
        fields.axles=axleWeights.map(m=>({technicalKg:Number(m[2].replace(/[ .]/g,''))}));
      }
      const dates=[...new Set([...block.matchAll(/^\s*(?:Första registreringsdatum|Första registrering)\s*[:=]?\s*(\d{4}-\d{2}-\d{2})/gimu)].map(m=>m[1]))];
      if (dates.length===1) fields.firstRegistered=dates[0];
      else if (dates.length>1) ambiguous.push('firstRegistered');
      result.push({reg,page:page.num,matches:known.get(reg)??[],fields,ambiguous});
    }
  }
  return result;
}
