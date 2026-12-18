export type FillSite = {
 id:string; tenant_id:string; name:string; case_number:string; decision_date:string; valid_until:string;
 volume_limit_m3:number; previous_volume_m3:number|null; volume_basis_reference:string;
 start_confirmed_on:string|null; start_reference:string; sampling_reference:string;
 conditions:{number:string;text:string}[]; routine:string;
};
export type FillProject={id:string;label:string};
export type FillStage={id:string;name:string;area_m2:number;stripped_on:string|null;started_on:string;completed_on:string|null;notified_on:string|null;covered_during_season:boolean;map_reference:string;notes:string};
export type FillAnalysis={id:string;project_id:string|null;origin:string;sample_date:string;report_ref:string;material:string;lot:string;lab:string;accredited:boolean;sampler:string;method:string;parameters:string;result:'unreviewed'|'km'|'over_km'|'other';consultation_on:string|null;consultation_ref:string;notes:string;filename:string;storage_path:string};
export type FillDelivery={id:string;stage_id:string|null;analysis_id:string|null;project_id:string|null;delivered_on:string;origin:string;material:string;tonnes:number|null;volume_m3:number|null;volume_basis:string;source_ref:string;visual_check:boolean;contamination_indicated:boolean;disposition:string;reclassification:string;notes:string};
export const materialLabels:Record<string,string>={schakt:'Schaktmassor',betong:'Betong',tegel:'Tegel',annat:'Annat / otillåtet'};
export const dispositionLabels:Record<string,string>={received:'Mottagen',placed:'Utfylld',held:'Stoppad',rejected:'Avvisad',historical:'Historisk / ej verifierad'};
export const analysisLabels:Record<string,string>={unreviewed:'Ej bedömd',km:'Bedömd inom KM',over_km:'Över KM',other:'Övrig / ej tillräcklig'};
export function quarterDates(year:number,quarter:number) {
 const mm=(n:number)=>String(n).padStart(2,'0');
 const first=quarter*3-2,last=quarter*3;
 const endDay=quarter===1||quarter===4?31:30;
 return {from:year+'-'+mm(first)+'-01',to:year+'-'+mm(last)+'-'+endDay,due:year+'-'+mm(last)+'-'+(quarter===4?'31':'30')};
}
export function quarterRows(rows:FillDelivery[],year:number,quarter:number) {
 const {from,to}=quarterDates(year,quarter);
 return rows.filter(r=>r.delivered_on>=from&&r.delivered_on<=to);
}
export function fillTotals(rows:FillDelivery[]) {
 const received=rows.filter(r=>['received','placed','historical'].includes(r.disposition));
 const sum=(rs:FillDelivery[],key:'tonnes'|'volume_m3')=>rs.reduce((total,row)=>total+Number(row[key]??0),0);
 return {tonnes:sum(received,'tonnes'),volume:sum(received,'volume_m3'),placed:sum(rows.filter(r=>r.disposition==='placed'),'volume_m3'),
  historical:sum(rows.filter(r=>r.disposition==='historical'),'volume_m3'),missingVolume:received.filter(r=>r.volume_m3===null).length,
  missingAnalysis:received.filter(r=>!r.analysis_id).length,unverified:received.filter(r=>r.disposition==='historical'||!r.visual_check).length,
  held:rows.filter(r=>r.disposition==='held').length,rejected:rows.filter(r=>r.disposition==='rejected').length};
}
export function analysisReady(a:FillAnalysis) {
 return a.result==='km'&&a.accredited&&Boolean(a.sampler&&a.method&&a.parameters&&a.consultation_on&&a.consultation_ref);
}
export const numberFormat=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:3});
