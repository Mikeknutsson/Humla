import type {Transport} from '../vehicle-weights/model';

export const classes = ['BK1'] as const;
export const fieldLabels = {
  internal:'Internnummer', make:'Märke', model:'Modell', type:'Fordonstyp', year:'Tillverkningsår',
  euro:'Euroklass', fuel:'Drivmedel', vin:'Chassinummer', inspection:'Senaste kontrollbesiktning',
  inspectionResult:'Besiktningsresultat', inspectionDue:'Nästa kontrollbesiktning',
  protocolDate:'Besiktningsprotokollets utfärdandedatum', brake:'Senaste bromsprov',
  brakeDue:'Nästa bromsprov', interlock:'Senaste alkolåskalibrering', interlockDue:'Nästa alkolåskalibrering',
} as const;
export type Field = keyof typeof fieldLabels;
export const externalFields = ['internal','make','model','type','year','euro','fuel','inspection','inspectionResult','protocolDate','brake','interlock'] as const;
export type ExternalField = typeof externalFields[number];
export const dateFields: Field[] = ['inspection','inspectionDue','protocolDate','brake','brakeDue','interlock','interlockDue'];
export const attachmentTypes = {
  inspection_protocol:'Besiktningsprotokoll', brake_test:'Bromsprovsprotokoll',
  interlock_certificate:'Kalibreringsintyg för alkolås', registration_certificate:'Registreringsbevis',
  technical_vehicle_document:'Tekniskt fordonsunderlag', vehicle_certificate:'Övrigt fordonsintyg',
} as const;
export type AttachmentType = keyof typeof attachmentTypes;
export type Attachment = {id:string;name:string;type:AttachmentType;archive?:'vehicle_card';serviceDate?:string;dueDate?:string};
export type Fact = {value:string;source:string;at?:string;state:'verified'|'review'|'expired'};
export type AssetCard = {
  id:string; reg:string; kind:'truck'|'trailer'|'other'; area?:string; trailers:string[];
  ambiguous?:boolean; followUp?:string; drivingProhibited?:boolean; syncedAt?:string; facts:Partial<Record<Field,Fact>>;
  documents:Attachment[]; weights: {label:string;value:string;source?:string;at?:string}[];
};
export type CarrierOption = {id:string;name:string;kind?:'truck'|'trailer';transport?:Transport;assumed:boolean};
export type Selection = {truck:string;trailer?:string;truckCarrier?:string;trailerCarrier?:string};
export type Options = {fields:ExternalField[];transport:Transport};
export type ReportRequest = {
  customer:string; project:string; reference:string; selections:Selection[]; options:Options;
  documentIds:string[]; mode:'combined'|'separate'|'excel'; issue:boolean;
};
export type WeightCell = {
  status:'verified'|'review'|'missing'|'blocked'; reason:string; missing:string[];
  values?:[number,number,number|null,number|null,number,number];
};
export const weightLabels = ['Lastförmåga bil','Bruttovikt bil','Lastförmåga släp','Bruttovikt släp','Lastförmåga totalt','Bruttovikt totalt'] as const;
export type ReportRow = {truck:AssetCard; trailer?:AssetCard; weights:Record<typeof classes[number],WeightCell>; carrier:string; problems:string[]};
export const standard:Options = {fields:[...externalFields],transport:'material'};
export const presets = ['Asfalt','Bygg & Anläggning','Fasta uppdrag','Kranbilar','Standardfordonskort','Komplett fordonsdokumentation'] as const;
