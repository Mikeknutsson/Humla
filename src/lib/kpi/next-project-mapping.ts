const centers: Record<string,string> = {
  '10':'Entreprenad och maskinuthyrning',
  '20':'Sortergården',
  '30':'Transport',
  '40':'Verkstad',
  '50':'Fastigheter',
  '60':'Skåne',
  '90':'Övrigt',
};
const normalize = (value:string) => value.trim().toLocaleLowerCase('sv').replace(/\s+/g,' ');
const aliases:Record<string,string> = Object.fromEntries(Object.entries(centers).map(([code,name])=>[normalize(name),code]));
Object.assign(aliases,{'entreprenad':'10','sortergård':'20','verkstaden':'40'});
function codeFor(value:string):string {
  const clean=normalize(value);
  if(!clean)return '';
  if(Object.hasOwn(centers,clean))return clean;
  const combined=clean.match(/^(\d+)\s*(?:[-–:]\s*|\s+)(.+)$/);
  if(combined)return Object.hasOwn(centers,combined[1])&&aliases[combined[2]]===combined[1]?combined[1]:'';
  return Object.hasOwn(aliases,clean)?aliases[clean]:'';
}
export function resolveNextProjectCostCenter(numberOrLabel:string,name:string){
  const values=[numberOrLabel,name].map(v=>v.trim()).filter(Boolean);
  const codes=values.map(codeFor);
  const source=values.join(' / ');
  const code=codes[0]&&codes.every(v=>v===codes[0])?codes[0]:'';
  return {code,name:code?centers[code]:'',source,status:code?'mapped' as const:source?'unmapped' as const:'missing' as const};
}
export function isNextProjectOverview(headers:string[]){
  const labels=new Set(headers.map(value=>normalize(String(value))));
  return ['projektnr','projektnummer'].some(h=>labels.has(h))&&labels.has('projektnamn')
   && !['artikel','artikelnr','artikelnummer','arbetsordernr','arbetsordernummer','bokf datum','konto','utfört datum','artikeldatum'].some(h=>labels.has(h))
   && (['projektstatus','projektkategori','verksamhetsgrupper','verksamhetsgrupp'].some(h=>labels.has(h))
       || (!['belopp','antal','datum','summa','kvantitet'].some(h=>labels.has(h))
           && ['projektledare','kostnadsställe','kostnadsställe nummer','kostnadsställenummer','kostnadsställe namn'].some(h=>labels.has(h))));
}
