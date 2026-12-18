import * as XLSX from 'xlsx';
import {yardAccess} from '@/lib/hub/sortergard-server';
import {fillWorkspace} from '@/lib/hub/fill-report-server';
import {analysisLabels,dispositionLabels,fillTotals,materialLabels,quarterDates,quarterRows} from '@/lib/hub/fill-report';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 const access=await yardAccess();if(!access)return new Response('Behörighet saknas.',{status:403});
 const p=new URL(request.url).searchParams,id=p.get('site')??'',year=Number(p.get('year')),quarter=Number(p.get('quarter'));
 if(!/^[a-f0-9-]{36}$/i.test(id)||!Number.isInteger(year)||year<2017||year>2100||![1,2,3,4].includes(quarter))return new Response('Ogiltigt rapportval.',{status:400});
 const data=await fillWorkspace(access,id).catch(()=>null);
 if(!data?.site||data.site.id!==id)return new Response('Rapporten kunde inte hämtas.',{status:404});
 const {site,projects,analyses,stages,deliveries}=data,rows=quarterRows(deliveries,year,quarter),totals=fillTotals(rows),all=fillTotals(deliveries),period=quarterDates(year,quarter);
 const project=(id:string|null)=>projects.find(x=>x.id===id)?.label??'';
 const book=XLSX.utils.book_new();
 const sheet=(name:string,rows:(string|number|boolean|null)[][])=>{const s=XLSX.utils.aoa_to_sheet(rows);s['!cols']=(rows[0]??[]).map((_,i)=>({wch:Math.min(70,Math.max(14,...rows.slice(0,200).map(r=>String(r[i]??'').length+2)))}));XLSX.utils.book_append_sheet(book,s,name);};
 sheet('Sammanställning',[
 ['Arbetsunderlag – kontrollera och bifoga originalanalyser/kartor innan inlämning.',''],
 ['Plats',site.name],['Ärendenummer',site.case_number],['Period',period.from+' – '+period.to],['Rapportdatum senast',period.due],
 ['Mottaget ton (inkl. historiskt registrerat)',totals.tonnes],['Mottaget m³ (inkl. historiskt registrerat)',totals.volume],
 ['Registrerat utfyllt m³',totals.placed],['Historiskt m³',totals.historical],['Lass utan volym',totals.missingVolume],['Ej verifierade lass',totals.unverified],
 ['Lass utan analyskoppling (ej automatiskt provtagningskrav)',totals.missingAnalysis],['Stoppade',totals.held],['Avvisade',totals.rejected],
 ['Maxvolym m³',site.volume_limit_m3],['Bekräftad tidigare volym m³',site.previous_volume_m3],['Registrerat utfyllt totalt m³',all.placed],
 ['Återstående m³',site.previous_volume_m3===null?'Ej verifierat':site.volume_limit_m3-site.previous_volume_m3-all.placed],['Volymbas',site.volume_basis_reference],
 ['Bekräftat startdatum',site.start_confirmed_on],['Startreferens',site.start_reference],
 ]);
 sheet('Lass',[['Datum','Ursprung','Projekt','Referens','Material','Ton','m³','Volymunderlag','Status','Kontroll utförd','Indikation förorening','Analysreferens','Etapp','Omklassning','Anteckning'],...rows.map(r=>[r.delivered_on,r.origin,project(r.project_id),r.source_ref,materialLabels[r.material],r.tonnes,r.volume_m3,r.volume_basis,dispositionLabels[r.disposition],r.visual_check,r.contamination_indicated,analyses.find(a=>a.id===r.analysis_id)?.report_ref??'',stages.find(s=>s.id===r.stage_id)?.name??'',r.reclassification,r.notes])]);
 const linked=new Set(rows.map(r=>r.analysis_id).filter(Boolean));
 sheet('Analysunderlag',[['Rapportnummer','Provdatum','Ursprung','Projekt','Material','Massparti','Laboratorium','Ackrediterat','Provtagare','Metod','Parametrar/motivering','Bedömning','Samråd','Samrådsreferens','PDF-fil','Anteckningar'],
 ...analyses.filter(a=>linked.has(a.id)||(a.sample_date>=period.from&&a.sample_date<=period.to)).map(a=>[a.report_ref,a.sample_date,a.origin,project(a.project_id),a.material,a.lot,a.lab,a.accredited,a.sampler,a.method,a.parameters,analysisLabels[a.result],a.consultation_on,a.consultation_ref,a.filename,a.notes])]);
 sheet('Etapper och kartunderlag',[['Etapp','Avbanad m²','Avbanad datum','Start','Miljöförbundet informerat','Färdigställd','Täckning','Kartunderlag','Anteckningar'],...stages.filter(s=>s.started_on<=period.to&&(!s.completed_on||s.completed_on>=period.from)).map(s=>[s.name,s.area_m2,s.stripped_on,s.started_on,s.notified_on,s.completed_on,s.covered_during_season,s.map_reference,s.notes])]);
 const bytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'});
 return new Response(Uint8Array.from(bytes),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="utfyllnad-'+year+'-Q'+quarter+'.xlsx"','Cache-Control':'private, no-store'}});
}
