import 'server-only';

import {withRegistryWeights,type RegistryObservations} from '../vehicle-weights/registry-overlay';
import {calculateBk1} from '../vehicle-weights/calculate';
import {carrierFits,hasNoSeparateCarrier,fieldLabels as technicalLabels,type Asset,type Workspace,type Technical} from '../vehicle-weights/model';
import type {vehicleWeightAccess} from '../vehicle-weights/data';
import {classes,dateFields,externalFields,fieldLabels,type AssetCard,type Attachment,type CarrierOption,type Fact,type Field,type Options,type ReportRequest,type ReportRow,type WeightCell} from './model';

export type Access = Extract<Awaited<ReturnType<typeof vehicleWeightAccess>>, {status:'ready'}>;
type RawCard = {id:string;reg:string;basicAt?:string;syncedAt?:string;registry:RegistryObservations;manual:Partial<Record<Field,Fact>>;documents:Attachment[]} & Partial<Record<Field,string>>;
type RawCatalog = {weights:Workspace; assets:RawCard[]; units:{truck:string;registrations:string[];area?:string}[]};
export type Catalog = {workspace:Workspace;assets:AssetCard[];carriers:CarrierOption[];areas:string[]};
const plain=(value:string)=>!/[\u0000-\u001f\u007f]/.test(value);
export const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export function stringValue(value:unknown,limit:number) {
  if(typeof value!=='string'||value.trim().length>limit||!plain(value.trim())) throw Error('Kontrollera textfälten.');
  return value.trim();
}
export const stockholmDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm'}).format(new Date());

export function optionsOf(value:unknown):Options {
  const b=value as Partial<Options>|null;
  if (!b||!Array.isArray(b.fields)||b.fields.some(f=>!externalFields.includes(f))||
      !['material','machine'].includes(b.transport??'')) throw Error('Kontrollera rapportens inställningar.');
  return {fields:externalFields.filter(f=>b.fields!.includes(f)),transport:b.transport!};
}

export function requestOf(value:unknown):ReportRequest {
  const b=value as ReportRequest|null;
  if (!b||!Array.isArray(b.selections)||b.selections.length<1||b.selections.length>100||
      b.selections.some(s=>!s||!uuid(s.truck)||(s.trailer&&!uuid(s.trailer))||
        [s.truckCarrier,s.trailerCarrier].some(id=>id!==undefined&&(typeof id!=='string'||id.length>80)))||
      new Set(b.selections.map(s=>s.truck)).size!==b.selections.length||
      !Array.isArray(b.documentIds)||b.documentIds.length>40||!b.documentIds.every(uuid)||
      !['combined','separate','excel'].includes(b.mode)||typeof b.issue!=='boolean') throw Error('Kontrollera fordonsurval och exportformat.');
  return {customer:stringValue(b.customer,140),project:stringValue(b.project,140),reference:stringValue(b.reference,140),
    selections:b.selections,options:optionsOf(b.options),documentIds:[...new Set(b.documentIds)],mode:b.mode,issue:b.issue};
}

export function correctionValue(field:Field,value:unknown,today:string) {
  const result=stringValue(value,140);
  if (!result) throw Error('Fyll i ett värde.');
  if (dateFields.includes(field)) {
    const d=new Date(result+'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(result)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==result||
        (!field.endsWith('Due')&&result>today)) throw Error('Ange ett giltigt datum.');
  }
  if(field==='year'&&(!/^\d{4}$/.test(result)||Number(result)<1900||Number(result)>Number(today.slice(0,4))+1)) throw Error('Kontrollera tillverkningsåret.');
  return result;
}

export async function readCatalog(access:Access,day:string):Promise<Catalog> {
  const [{data,error},archive]=await Promise.all([
    access.db.rpc('hub_vehicle_card_catalog',{p_tenant:access.tenantId,p_day:day}),
    access.db.from('hub_vehicle_card_documents').select('id,object_id,filename,document_type,service_date,next_due,source_name,source_page').eq('tenant_id',access.tenantId).order('service_date',{ascending:false,nullsFirst:false}),
  ]);
  if(error||!data||archive.error||!archive.data) throw Error('Fordonsregistret kunde inte läsas.');
  const raw=data as RawCatalog;
  raw.weights=withRegistryWeights(raw.weights,Object.fromEntries(raw.assets.map(a=>[a.id,a.registry])));
  const assetsByReg=new Map<string,RawCard[]>();
  for (const card of raw.assets) assetsByReg.set(card.reg,[...(assetsByReg.get(card.reg)??[]),card]);
  const weightsById=new Map(raw.weights.assets.map(a=>[a.id,a]));
  // The card catalog includes active cars without a weight profile. The shared engine still
  // requires a scoped and verified technical setup before it can return any publishable weights.
  const cards:AssetCard[]=raw.assets.map<AssetCard>(a=>{
    const details=raw.weights.config.vehicles[a.id];
    const registered=a.registry.registeredKg;
    const kg=registered&&!registered.review&&typeof registered.value==='number'?registered.value:
      details?.evidence.registeredKg?.verifiedOn?details.technical.registeredKg:undefined;
    // Registration weight distinguishes heavy trucks from light vans and pickups that also say Lastbil.
    const heavy=a.type==='Lastbil'&&kg!==undefined&&kg>3500;
    const kind=heavy?'truck':a.type==='Släpvagn'?'trailer':'other';
    const units=raw.units.filter(u=>u.truck===a.reg&&Array.isArray(u.registrations));
    const matches=units.flatMap(u=>u.registrations.filter(r=>r!==a.reg));
    const trailers=[...new Set(matches.flatMap(r=>(assetsByReg.get(r)??[]).filter(x=>x.type==='Släpvagn').map(x=>x.id)))];
    const ambiguous=units.length>1||trailers.length>1||matches.some(r=>(assetsByReg.get(r)??[]).length!==1);
    const facts:AssetCard['facts']={};
    for (const field of Object.keys(fieldLabels) as Field[]) {
      const observed=a.registry[field];
      const manual=a.manual[field];
      const basic=['internal','make','model','type','vin'].includes(field)?a[field]:undefined;
      const chosen=manual?{...manual,source:'Manuellt verifierad · '+manual.source}:
        observed&&['string','number'].includes(typeof observed.value)?{...observed,value:String(observed.value)}:
        basic?{value:basic,source:'Fordonskontroll · fordonsregister',at:a.basicAt}:null;
      if (chosen) facts[field]={...chosen,state:field.endsWith('Due')&&chosen.value<day?'expired':('review' in chosen&&chosen.review?'review':'verified')};
    }
    const local=archive.data.filter(d=>d.object_id===a.id);
    const latest=local.find(d=>d.document_type==='interlock_certificate'&&d.service_date);
    if(latest?.service_date&&(!facts.interlock||facts.interlock.value<latest.service_date||facts.interlock.value===latest.service_date&&facts.interlock.state==='review')){
      const source='Kalibreringsintyg · '+latest.filename;
      facts.interlock={value:latest.service_date,source,state:'verified'};
      if(latest.next_due)facts.interlockDue={value:latest.next_due,source,state:latest.next_due<day?'expired':'verified'};
      else delete facts.interlockDue;
    }else if(latest?.next_due&&facts.interlock?.value===latest.service_date&&facts.interlockDue?.value!==latest.next_due){
      facts.interlockDue={value:latest.next_due,source:'Kalibreringsintyg · '+latest.filename,state:latest.next_due<day?'expired':'verified'};
    }
    const weights:AssetCard['weights']=[];
    for(const [key,label] of [['firstTraffic','Första datum i trafik'],['firstRegistrationInspection','Första registreringsbesiktning']] as const){
      const fact=a.registry[key];if(fact)weights.push({label,value:String(fact.value),source:fact.source,at:fact.at});
    }
    for(const key of Object.keys(technicalLabels) as (keyof Technical)[]) {
      const evidence=details?.evidence[key];
      const recorded=details?.technical[key];
      const observed=a.registry[key];
      const v=evidence?.verifiedOn&&recorded!==undefined?recorded:observed?.value??recorded;
      if(v===undefined||key==='profiles')continue;
      const value=typeof v==='boolean'?(v?'Ja':'Nej'):Array.isArray(v)?v.map(x=>typeof x==='object'&&'technicalKg' in x?String(x.technicalKg)+' kg':String(x)).join(', '):String(v);
      weights.push({label:technicalLabels[key],value,source:evidence?.verifiedOn?evidence.reference:observed?.source,at:evidence?.verifiedOn??observed?.at});
    }
    if (!weightsById.has(a.id)&&kind!=='other') {
      const entry:Asset={id:a.id,reg:a.reg,internal:a.internal??'',kind,status:'active',make:a.make??'',model:a.model??'',vin:'',description:'',suggested:false};
      raw.weights.assets.push(entry);
    }
    return {id:a.id,reg:a.reg,kind,followUp:a.registry.inspectionFollowUp?.value as string|undefined,drivingProhibited:a.registry.drivingProhibited?.value===true,area:units[0]?.area??undefined,trailers,ambiguous,syncedAt:a.syncedAt??a.basicAt??undefined,facts,documents:[...local.map(d=>({id:d.id,name:d.filename,type:d.document_type as Attachment['type'],archive:'vehicle_card' as const,serviceDate:d.service_date??undefined,dueDate:d.next_due??undefined})),...a.documents],weights};
  });
  const carriers=raw.weights.config.carriers.map<CarrierOption>(c=>({id:c.id,name:c.name,
    kind:carrierFits(c,'truck')?(carrierFits(c,'trailer')?undefined:'truck'):'trailer',transport:c.transport,assumed:c.assumed}));
  return {workspace:raw.weights,assets:cards.filter(a=>a.kind!=='other'),carriers,areas:[...new Set(cards.filter(a=>a.kind==='truck').map(a=>a.area).filter((a):a is string=>Boolean(a)))].sort((a,b)=>a.localeCompare(b,'sv'))};
}

export function reportRows(catalog:Catalog,request:ReportRequest,day:string):ReportRow[] {
  return request.selections.map(s=>{
    const truck=catalog.assets.find(a=>a.id===s.truck&&a.kind==='truck');
    const trailer=s.trailer?catalog.assets.find(a=>a.id===s.trailer&&a.kind==='trailer'):undefined;
    if (!truck||(s.trailer&&!trailer)||(!trailer&&s.trailerCarrier)) throw Error('Ett valt fordon är inte tillgängligt.');
    const problems:string[]=[];
    const selectedCarriers=[s.truckCarrier,s.trailerCarrier].flatMap((id,index)=>{
      const kind=index?'trailer':'truck';
      const asset=index?trailer:truck;
      const c=catalog.carriers.find(c=>c.id===id&&(!c.kind||c.kind===kind)&&(!c.transport||c.transport===request.options.transport));
      if (id&&(!c||!asset||hasNoSeparateCarrier(catalog.workspace.config.vehicles[asset.id]))) throw Error('Vald lastbärare passar inte fordonet.');
      return c?[c]:[];
    });
    const result=calculateBk1(catalog.workspace,{...s,date:day,transport:request.options.transport,specialBk4:false});
    const weight=(key:typeof classes[number]):WeightCell=>{
      const w=result?.[key],a=result?.units[0],b=result?.units[1];
      if (!w) return {status:'missing',reason:'Viktunderlag saknas.',missing:[]};
      if (w.status!=='verified'||!w.loadingKg||w.payloadKg===null||w.grossKg===null||a?.tareKg===undefined||a.carrierAddedKg===undefined||a.equipmentKg===undefined||
          (b&&(b.tareKg===undefined||b.carrierAddedKg===undefined||b.equipmentKg===undefined))) {
        return {status:w.status==='blocked'?'blocked':w.status==='missing'?'missing':'review',reason:w.factor,missing:w.missing};
      }
      const [x,y]=w.loadingKg;
      const truckGross=a.tareKg+a.carrierAddedKg+a.equipmentKg+x;
      return {status:'verified',reason:w.factor,missing:[],values:[x,truckGross,b?y:null,b?w.grossKg-truckGross:null,w.payloadKg,w.grossKg]};
    };
    const weights={BK1:weight('BK1')};
    for(const key of classes) if(weights[key].status!=='verified') problems.push(key+' · '+weights[key].reason);
    if(selectedCarriers.some(c=>c.assumed))problems.push('Lastbärarens uppgivna vikt behöver verifieras.');
    for(const a of trailer?[truck,trailer]:[truck]) {
      if(a.drivingProhibited) problems.push(a.reg+' · Registeruppgifterna visar körförbud.');
      if(a.facts.inspectionResult?.value==='Krav på efterkontroll') problems.push(a.reg+' · Efterkontroll krävs'+(a.followUp?' senast '+a.followUp:'')+'.');
      const chosen=a===truck?request.options.fields:request.options.fields.filter(f=>!['year','fuel','euro','interlock'].includes(f));
      for(const field of chosen) if(a.facts[field]?.state!=='verified') problems.push(a.reg+' · '+fieldLabels[field]+' saknas eller behöver verifieras.');
      for(const [due,label,applies] of [
        ['inspectionDue','Kontrollbesiktningen',chosen.includes('inspection')],
        ['brakeDue','Bromsprovet',chosen.includes('brake')],
        ['interlockDue','Alkolåskalibreringen',chosen.includes('interlock')],
      ] as const) {
        if(applies&&a.facts[due]?.state==='expired')problems.push(a.reg+' · '+label+' har gått ut.');
      }
    }
    return {truck,trailer,weights,carrier:selectedCarriers.map(c=>c.name).join(' / '),problems};
  });
}
