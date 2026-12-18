import type {Weighing} from './sortergard-report';
export const yardProperty='Pukavik 4:3';
export const decisionRef='MÖ-2022-8 / 2021-2557-25 (2022-02-02); 505-1049-2022 (2023-06-22)';
export const allowedWasteCodes:Record<string,string>={
 '170101':'Betong','170102':'Tegel','170103':'Klinker och keramik','170107':'Icke-farlig blandning av betong, tegel, klinker och keramik',
 '170201':'Trä','170202':'Glas','170203':'Plast','170302':'Icke-farliga bitumenblandningar',
 '170401':'Koppar, brons och mässing','170402':'Aluminium','170403':'Bly','170404':'Zink','170405':'Järn och stål','170406':'Tenn','170407':'Blandade metaller',
 '170504':'Icke-farlig jord och sten','191209':'Mineraler','191212':'Annat icke-farligt avfall från mekanisk behandling',
};
export const methods:Record<string,string>={crushing:'Krossning / shredding',manual_sorting:'Manuell sortering',mechanical_sorting:'Maskinell sortering / siktning',other:'Annan metod'};
export type ReceptionEvidence={event_id:string;classification:'waste'|'non_waste';waste_code:string|null;last_handler:string;evidence:string;approval_ref:string;recorded_at:string};
export type TreatmentEntry={id:string;treated_on:string;waste_code:string;method:string;other_method:string;weight_kg:number;ceased_kg:number|null;location:string;evidence:string;approval_ref:string;voided_at:string|null;void_reason:string|null};
export type Compliance={receptions:ReceptionEvidence[];treatments:TreatmentEntry[];legacy?:boolean};
export const codeLabel=(code:string|null)=>code?code.replace(/^(\d\d)(\d\d)(\d\d)$/,'$1 $2 $3'):'—';
export function suggestWasteCode(row:Weighing) {
 const m=(row.material??'').toLocaleLowerCase('sv-SE');
 if(/stam|grot|stubbar|trädgårdsavfall|\bris\b|grenar/.test(m))return '17 02 01 endast för rent trä från dokumenterat bygg-/anläggningsarbete. Kontrollera ursprung; park- och trädgårdsavfall bedöms separat.';
 if(/returträ/.test(m))return '17 02 01 om icke-farligt trä från bygg-/rivning.';
 if(/asfalt/.test(m))return '17 03 02 om stenkolstjära/farliga ämnen uteslutits.';
 if(/betong/.test(m)&&!/bland|tegel/.test(m))return '17 01 01 om betongfraktionen verifierats.';
 if(/tegel/.test(m)&&!/bland|betong/.test(m))return '17 01 02 om tegelfraktionen verifierats.';
 if(/schakt|lera|jord|sten/.test(m))return '17 05 04 om jord och sten från anläggningsarbete, utan farliga föroreningar, verifierats.';
 return 'Klassificera från dokumenterat ursprung och innehåll.';
}
export function quarterDue(year:number,q:number) {
 const next=q===4?year+1:year,month=q===4?1:q*3+1;
 return new Date(Date.UTC(next,month,0)).toISOString().slice(0,10);
}
export function complianceStats(rows:Weighing[],c:Compliance|null) {
 const byId=new Map((c?.receptions??[]).map(r=>[r.event_id,r]));
 const incoming=rows.filter(r=>r.kind==='Inleverans');
 const missing=incoming.filter(r=>!byId.has(r.id));
 const waste=incoming.filter(r=>byId.get(r.id)?.classification==='waste');
 const outside=waste.filter(r=>!Object.prototype.hasOwnProperty.call(allowedWasteCodes,byId.get(r.id)?.waste_code??''));
 const treatments=(c?.treatments??[]).filter(t=>!t.voided_at);
 const sums=(ts:TreatmentEntry[])=>ts.reduce((a,t)=>a+Number(t.weight_kg),0);
 const sorting=sums(treatments.filter(t=>t.method==='manual_sorting'||t.method==='mechanical_sorting'));
 const crushing=sums(treatments.filter(t=>t.method==='crushing'));
 const quarter=Array.from({length:4},(_,i)=>{
 const entries=treatments.filter(t=>Math.ceil(Number(t.treated_on.slice(5,7))/3)===i+1);
 return {quarter:i+1,sorting:sums(entries.filter(t=>t.method==='manual_sorting'||t.method==='mechanical_sorting')),crushing:sums(entries.filter(t=>t.method==='crushing')),count:entries.length};
 });
 return {byId,incoming,missing,waste,outside,treatments,sorting,crushing,quarter,uncertainOrigin:waste.filter(r=>r.status!=='verified'||!r.origin.trim()).length};
}
