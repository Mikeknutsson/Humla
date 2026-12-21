import * as XLSX from 'xlsx';
import {PDFDocument,StandardFonts} from 'pdf-lib';
import {monthlyRows,monthlyReportMetrics,monthlyValue,monthlyComparisonSections,monthlySortergardRevenue,monthlyUnitComparisons,metricStatus,type MonthlyTransportReport} from './monthly-report';
export function monthlyExcel(report:MonthlyTransportReport){
 const book=XLSX.utils.book_new();
 const metadata=[{Fält:'Rapport',Värde:`${report.tenant} · ${report.title}`},{Fält:'Vald period',Värde:`${report.period.from} – ${report.period.to}`},{Fält:'YTD',Värde:`${report.period.ytd_from} – ${report.period.to}`},{Fält:'Urval',Värde:JSON.stringify(report.scope)},{Fält:'Underlag synkat',Värde:report.synced_at},{Fält:'Underlagsversion',Värde:report.generation},{Fält:'Definition',Värde:report.invoicing_rule}];
 metadata.push({Fält:'Enhetslista',Värde:'Mappade ekonomiska enheter och Övrigt enligt KPI-urvalet.'},{Fält:'Jämförelseperiod',Värde:report.previous?`${report.previous.period.from} – ${report.previous.period.to}, YTD från ${report.previous.period.ytd_from}`:'Underlag saknas'},{Fält:'Bränslemodell',Värde:report.month.fuel_sources?.basis??'Saknas'},{Fält:'Piusi synkat',Värde:report.month.fuel_sources?.source_state.last_connector_success??'Saknas'},{Fält:'Piusi preliminära priser',Värde:String(report.month.fuel_sources?.provisional_rows??0)});
 metadata.push({Fält:'Personalmodell och bokföring',Värde:report.month.accounting_basis?.personnel_comparison?.basis??'Underlag för personaljämförelse saknas'});
 const comparisonRows=monthlyComparisonSections(report).flatMap(section=>section.rows.map(row=>({Avsnitt:section.title,Nyckeltal:row.label,'Vald period':row.values[0]??null,YTD:row.values[1]??null,'Period fg. år':row.values[2]??null,'YTD fg. år':row.values[3]??null,Enhet:row.unit})));
 const unitComparisons=monthlyUnitComparisons(report).flatMap(u=>u.rows.map(row=>({Enhet:u.label,Nyckeltal:row.label,'Vald period':row.values[0]??null,YTD:row.values[1]??null,'Period fg. år':row.values[2]??null,'YTD fg. år':row.values[3]??null,Måttenhet:row.unit})));
 const vehicleRows=(period:MonthlyTransportReport['month'])=>period.vehicles.map(v=>({Enhet:v.label,'Fakturerad omsättning':v.invoiced_revenue,'Registrerade intäkter':v.recorded_revenue,Kostnad:v.cost,Bränsle:v.fuel,Typ:v.hired?'Inhyrdas samlingsenhet':'Fordonsenhet','Hub-nyckel':v.key}));
 const fuelRows=(period:MonthlyTransportReport['month'])=>(period.fuel_sources?.transactions??[]).map(t=>({Datum:t.dt,Källa:t.source,Fordon:t.vehicle,Produkt:t.product,Liter:t.liters,Kostnad:t.amount,Prisstatus:t.price_status,Källreferens:t.id}));
 const timeRows=(period:MonthlyTransportReport['month'])=>Object.entries(period.time??{}).filter(([key])=>key!=='drivers'&&key!=='vehicles').map(([Mått,Timmar])=>({Mått,Timmar}));
 const unitRows=(period:MonthlyTransportReport['month'])=>(period.economic_units??[]).map(u=>({Kostnadsenhet:u.label,Omsättning:u.revenue,Kostnad:u.cost,Bränsle:u.fuel,'Arbetad tid':u.worked_hours,'Rapporterad fordonstid':u.occupied_hours,'Hub-nyckel':u.key}));
 const indicators=[{Indikator:'Registrerade intäkter',Månad:report.month.recorded_revenue,YTD:report.ytd.recorded_revenue,Enhet:'kr'},{Indikator:'Intäkter utanför rapportens faktureringsregel',Månad:report.month.uninvoiced_revenue,YTD:report.ytd.uninvoiced_revenue,Enhet:'kr'},{Indikator:'Totalt bränsle, ej enbart diesel',Månad:report.month.fuel,YTD:report.ytd.fuel,Enhet:'kr'},{Indikator:'Bränsle / fakturerad omsättning',Månad:report.month.fuel_share,YTD:report.ytd.fuel_share,Enhet:'%'},{Indikator:'Personalschablon TransPA',Månad:report.month.estimated_payroll,YTD:report.ytd.estimated_payroll,Enhet:'kr'},{Indikator:'Aktiva egna fordonsenheter',Månad:report.month.active_vehicle_count,YTD:report.ytd.active_vehicle_count,Enhet:'st'},{Indikator:'Arbetad fordonstid / kapacitet – fordon med timmar',Månad:report.indicators.reported_vehicle_utilization,YTD:null,Enhet:'%'}];
 for(const [name,rows] of Object.entries({'Nyckeltal':monthlyRows(report),'Jämförelse':comparisonRows,'Enhetsjämförelse':unitComparisons,'Rapportunderlag':metadata,'Stena perioder':(report.month.accounting_basis?.stena_timing??[]).map(s=>({Körmånad:s.delivery_month,Intäkt:s.amount,Rader:s.rows,'Antaget fakturadatum':s.invoice_date_assumed,'Antagen betalningsdag':s.payment_date_assumed,'Rader med faktiskt fakturadatum':s.actual_invoice_date_rows,Definition:report.month.accounting_basis?.stena_rule})),'Kontrolltal bokföring':([['Vald period',report.month],['YTD',report.ytd]] as const).flatMap(([period,p])=>Object.entries(p.accounting_basis?.reference_metrics??{}).map(([key,m])=>({Period:period,Mått:key,Belopp:m.value,'Källrad':m.row,Källa:p.accounting_basis?.reference_file,'Intäktsdifferens':key==='revenue'?p.accounting_basis?.revenue_difference:null,'Resultatdifferens':key==='result'?p.accounting_basis?.difference:null}))),'Bokföringsavstämning':([['Vald period',report.month],['YTD',report.ytd]] as const).flatMap(([period,p])=>(p.accounting_basis?.sources??[]).map(s=>({Period:period,Källa:s.source,Typ:s.kind,Rader:s.rows,Belopp:s.amount,'Fortnox avstämt':p.accounting_basis?.fortnox_verified?'Ja':'Nej – underlag saknas'}))),'Fordonsenheter månad':vehicleRows(report.month),'Fordonsenheter YTD':vehicleRows(report.ytd),'Indikatorer':indicators,'Bränsle månad':fuelRows(report.month),'Bränsle YTD':fuelRows(report.ytd),'NEXT tid och Rep':(report.month.next_time?.workshop_cost_references??[]).map(r=>({Projekt:r.project,Månad:r.month_start,Verkstadstimmar:r.hours,'Befintlig Rep-debitering':r.posted_repair_debit,'Preliminär Rep-schablon':r.estimated_repair_cost,'Kostnadsrader':r.cost_rows})),'TransPA månad':timeRows(report.month),'TransPA YTD':timeRows(report.ytd),'Kostnadsenheter månad':unitRows(report.month),'Kostnadsenheter YTD':unitRows(report.ytd)})){
 const sheet=XLSX.utils.json_to_sheet(rows);sheet['!cols']=[{wch:42},{wch:24},{wch:24},{wch:18},{wch:35},{wch:35},{wch:110}];XLSX.utils.book_append_sheet(book,sheet,name);
 }
 const sortergardRevenue=monthlySortergardRevenue(report);
 if(sortergardRevenue.length){
  const labels=['Vald period','Hittills i år','Samma period i fjol','Hittills i fjol'];
  const header=['Intäkt',...labels.flatMap(label=>[label+' (kr)',label+' (andel)'])];
  const values=sortergardRevenue.map(row=>[row.label,...row.values.flatMap((amount,index)=>{
   const share=row.shares?.[index];
   return [amount??null,share==null?null:share/100];
  })]);
  const sheet=XLSX.utils.aoa_to_sheet([header,...values]);
  sheet['!cols']=[{wch:28},...header.slice(1).map(()=>({wch:27}))];
  for(let row=1;row<=values.length;row++){
   for(let column=2;column<header.length;column+=2){
    const cell=sheet[XLSX.utils.encode_cell({r:row,c:column})];
    if(cell)cell.z='0.0%';
   }
  }
  XLSX.utils.book_append_sheet(book,sheet,'Sortergårdens intäkter');
 }
 return XLSX.write(book,{type:'buffer',bookType:'xlsx'}) as Buffer;
}
export async function monthlyPdf(report:MonthlyTransportReport){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 let page=doc.addPage([595,842]),y=795;
 const clean=(s:string)=>s.replace(/[^\x20-\x7e\xa0-\xff]/g,'-');
 function draw(s:string,heading=false){if(y<45){page=doc.addPage([595,842]);y=795;}page.drawText(clean(s),{x:38,y,font:heading?bold:font,size:heading?13:9});y-=heading?23:14;}
 function line(s:string,heading=false){let row='';for(const word of clean(s).split(/\s+/)){const next=row?row+' '+word:word;if(font.widthOfTextAtSize(next,heading?13:9)>515){draw(row,heading);row=word;}else row=next;}if(row)draw(row,heading);}
 line(`${report.tenant} - ${report.title}`,true);line(`Månad: ${report.period.from} - ${report.period.to}`);line(`YTD: ${report.period.ytd_from} - ${report.period.to}`);line(`Urval: ${JSON.stringify(report.scope)}`);line(report.invoicing_rule);line(`Underlag synkat: ${report.synced_at}`);
 for(const m of monthlyReportMetrics(report)){y-=8;line(m.label,true);line(`Månad: ${monthlyValue(m.value,m.unit)} | YTD: ${monthlyValue(report.ytd.metrics.find(v=>v.key===m.key)?.value,m.unit)}`);line(`${metricStatus[m.status]} | YTD: ${metricStatus[report.ytd.metrics.find(v=>v.key===m.key)?.status??'missing']}`);line(m.basis);}
 for(const section of monthlyComparisonSections(report).filter(s=>s.key==='personnel')){line(section.title,true);for(const row of section.rows)line(`${row.label}: Vald period ${monthlyValue(row.values[0],row.unit)} | YTD ${monthlyValue(row.values[1],row.unit)}`);if(section.note)line(section.note);}
 line('Separata indikatorer',true);line(`Totalt bränsle: ${monthlyValue(report.month.fuel,'kr')} | Bränsleandel: ${monthlyValue(report.month.fuel_share,'%')}`);line(`Rapporterad fordonstid / kapacitet: ${monthlyValue(report.indicators.reported_vehicle_utilization,'%')}. ${report.indicators.definition}`);
 line('Piusi + NEXT',true);line(report.month.fuel_sources?.basis??'');line(`Piusi ${monthlyValue(report.month.fuel_sources?.piusi_cost,'kr')} | NEXT ${monthlyValue(report.month.fuel_sources?.next_cost,'kr')} | Egen tank 5360 avstämning ${monthlyValue(report.month.fuel_sources?.next_tank_purchase_excluded,'kr')}`);line(`Piusi synkat: ${report.month.fuel_sources?.source_state.last_connector_success??'saknas'}. Preliminära prisrader: ${report.month.fuel_sources?.provisional_rows??0}`);
 line('Timmar - TransPA + NEXT',true);for(const [key,label] of [['reported_vehicle_hours','Rapporterad fordonstid'],['available_vehicle_hours','Fordonskapacitet'],['worked_hours','Arbetad tid'],['revenue_linked_driver_hours','Intäktskopplad chaufförstid']] as const)line(`${label}: Månad ${monthlyValue(report.month.time?.[key],'h')} | YTD ${monthlyValue(report.ytd.time?.[key],'h')}`);
 line('Mappade ekonomiska enheter - samma som i KPI',true);line('Totalsummorna omfattar även belopp som ännu saknar mappning.');for(const v of report.month.economic_units??[])line(`${v.label} | Fakturerat ${monthlyValue(v.revenue,'kr')} | Kostnad ${monthlyValue(v.cost,'kr')}`);
 for(const [i,p] of doc.getPages().entries())p.drawText(`Humla Dashboard | ${report.period.from} | Sida ${i+1}/${doc.getPageCount()}`,{x:38,y:20,font,size:8});
 return doc.save();
}
