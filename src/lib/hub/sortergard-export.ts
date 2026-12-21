import * as XLSX from 'xlsx';
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {yardProperty,decisionRef,allowedWasteCodes,codeLabel,methods,complianceStats,quarterDue,type Compliance} from './sortergard-compliance';
import {reportAddress,statusLabels,yardMaterials,yardNumber,yardTotals,type Weighing} from './sortergard-report';

export function yardExcel(rows:Weighing[],year:number,version?:number,c:Compliance|null=null) {
  const workbook=XLSX.utils.book_new();
  const data=XLSX.utils.aoa_to_sheet([
    ['Transaktionsnummer','Datum','Lastbärare / Reg.nr','Avsändare','Mottagare','Ursprungs-/leveransadress','Artikel','Vikt i ton','Vikt i kg','Lagerplats','Leveranstyp','Adressstatus','Datakälla'],
    ...rows.map(row=>[row.trans_id,row.day,row.reg,row.sender,row.recipient,reportAddress(row),row.material,row.tonnes,Number(row.tonnes)*1000,row.stock,row.kind,statusLabels[row.status],row.source]),
  ]);
  data['!cols']=[18,14,20,25,25,52,32,14,14,20,18,18,22].map(wch=>({wch}));
  data['!autofilter']={ref:data['!ref']!};
  XLSX.utils.book_append_sheet(workbook,data,'Vägningar');
  const materials=yardMaterials(rows);
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
    ['Lagerplats','Artikel','Inleverans (ton)','Utleverans (ton)','Externleverans (ton)','Vägningar','Ej verifierade'],
    ...materials.map(r=>[r.stock,r.material,r.in,r.out,r.external,r.count,r.unverified]),
  ]),'Material');
  const totals=yardTotals(rows);
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
    ['Sortergården – '+yardProperty],['Rapportår',year],['Version',version??'Aktuell arbetsversion'],
    ['Status','Arbetsunderlag – kontroll före inlämning'],
    ['Inleverans (ton)',totals.in],['Utleverans (ton)',totals.out],['Externleverans (ton)',totals.external],
    ['Verifierade',totals.verified],['Sannolika',totals.likely],['Anläggningsadress (reserv)',totals.fallback],['Saknas',totals.missing],['Obehandlade',totals.pending],
  ]),'Rapportstatus');
  const s=complianceStats(rows,c);
  const append=(name:string,lines:(string|number|null|undefined)[][])=>{
    const sheet=XLSX.utils.aoa_to_sheet(lines);sheet['!cols']=(lines[0]??[]).map(h=>({wch:Math.max(14,Math.min(50,String(h??'').length+8))}));XLSX.utils.book_append_sheet(workbook,sheet,name);
  };
  append('Mottagning', [['TransId','Datum','Artikel','Avsändare','Senaste hanterare','Ursprung','Adressstatus','Vikt kg','Klassificering','Avfallskod','Underlag','Godkännande'], ...s.incoming.map(r=>{
    const v=s.byId.get(r.id);return [r.trans_id,r.day,r.material,r.sender,v?.last_handler,r.origin,statusLabels[r.status],Number(r.tonnes)*1000,v?.classification==='waste'?'Avfall':v?.classification==='non_waste'?'Inte avfall':'Ej klassificerad',v?.waste_code?codeLabel(v.waste_code):'',v?.evidence,v?.approval_ref];
  })]);
  append('Behandling',[['Datum','Avfallskod','Metod','Vikt kg','Upphört vara avfall kg','Plats','Underlag','Godkännande','Status','Makuleringsorsak'],...(c?.treatments??[]).map(t=>[t.treated_on,codeLabel(t.waste_code),methods[t.method]+' '+t.other_method,Number(t.weight_kg),t.ceased_kg===null?null:Number(t.ceased_kg),t.location,t.evidence,t.approval_ref,t.voided_at?'Makulerad':'Registrerad',t.void_reason])]);
  append('Kvartal',[['Kvartal','Sorterat kg','Krossat kg','Poster','Sammanställs senast'],...s.quarter.map(q=>[q.quarter,q.sorting,q.crushing,q.count,quarterDue(year,q.quarter)])]);
  append('Beslutsvillkor',[['Villkor','Värde'],['Beslut',decisionRef],['Årsrapport senast',year+1+'-03-31'],['Sorteringsgräns kg',15000000],['Krossningsgräns kg',10000000],['Anmäld maximal lagrad mängd kg',5000000],['Journalfört sorterat kg',s.sorting],['Journalfört krossat kg',s.crushing],['Ej klassificerade inleveranser',s.missing.length],['Avfall med ej verifierat ursprung',s.uncertainOrigin],['Koder utanför bilaga',s.outside.length],['Status',c?.legacy?'Äldre version utan låst beslutsunderlag':'Arbetsunderlag – fullständighet och lagerbalans kontrolleras separat'],['Tillåtna avfallskoder','Fraktion'],...Object.entries(allowedWasteCodes).map(([k,v])=>[codeLabel(k),v])]);
  return Uint8Array.from(XLSX.write(workbook,{bookType:'xlsx',type:'buffer'}));
}

export async function yardPdf(rows:Weighing[],year:number,version?:number,c:Compliance|null=null) {
  const pdf=await PDFDocument.create();
  const normal=await pdf.embedFont(StandardFonts.Helvetica);
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink=rgb(.10,.16,.13);
  const green=rgb(.08,.31,.22);
  const totals=yardTotals(rows);
  const status='Arbetsunderlag – kontroll av mottagning och behandling krävs';
  const format=(n:number)=>yardNumber.format(n).replace(/\s/g,' ');
  let page=pdf.addPage([842,595]);
  let y=550;
  function fit(value:string,width:number,size:number,strong:boolean) {
    const text=value.replace(/[\u2013\u2014]/g,'-').replace(/[^\u0020-\u007e\u00a0-\u00ff]/g,' ');
    const font=strong?bold:normal;
    if(font.widthOfTextAtSize(text,size)<=width) return text;
    let cut=text;
    while(cut&&font.widthOfTextAtSize(cut+'...',size)>width) cut=cut.slice(0,-1);
    return cut+'...';
  }
  function text(value:string,x:number,width:number,size=10,strong=false) {
    page.drawText(fit(value,width,size,strong),{x,y,size,font:strong?bold:normal,color:strong?green:ink});
  }
  function heading(isContinuation=false) {
    if(isContinuation) {page=pdf.addPage([842,595]);y=550;}
    text(`Årsrapport Miljöförbundet ${year}`,36,750,21,true);y-=23;
    text(`Elleholms Maskin AB · Sortergården · ${yardProperty} · ${version?'Version '+version:'Aktuell arbetsversion'}`,36,750);y-=19;
    text(status,36,750,10,true);y-=25;
  }
  heading();
  text(`Vägningar ${format(rows.length)} · In ${format(totals.in)} ton · Ut ${format(totals.out)} ton · Externt ${format(totals.external)} ton`,36,760);
  y-=18;
  text(`Verifierade ${totals.verified} · Sannolika ${totals.likely} · Anläggningsadress (reserv) ${totals.fallback} · Saknas ${totals.missing} · Obehandlade ${totals.pending}`,36,760);
  y-=18;
  const s=complianceStats(rows,c);
  text(`Journalfört sorterat ${format(s.sorting)} kg / 15 000 000 kg · Krossat ${format(s.crushing)} kg / 10 000 000 kg`,36,760);y-=18;
  text(`Inleveranser utan klassificering: ${s.missing.length} · Avfall utan verifierat ursprung: ${s.uncertainOrigin} · Koder utanför bilaga: ${s.outside.length}`,36,760);y-=18;
  text(c?.legacy?'Äldre version utan låst beslutsunderlag.':'Excelunderlaget innehåller mottagnings- och behandlingsjournal samt kvartal.',36,760);y-=25;
  const xs=[36,156,419,499,579,660,727];
  const widths=[112,255,72,72,72,59,79];
  function header() {
    ['Lagerplats','Material','In (ton)','Ut (ton)','Externt (ton)','Vägningar','Ej verifierade'].forEach((s,i)=>text(s,xs[i],widths[i],10,true));
    y-=17;
  }
  header();
  for (const r of yardMaterials(rows)) {
    if(y<46) {heading(true);header();}
    [r.stock,r.material,...[r.in,r.out,r.external,r.count,r.unverified].map(format)].forEach((s,i)=>text(s,xs[i],widths[i],9));
    page.drawLine({start:{x:36,y:y-5},end:{x:804,y:y-5},color:rgb(.83,.87,.84),thickness:.5});
    y-=16;
  }
  const pages=pdf.getPages();
  pages.forEach((p,i)=>p.drawText(`${i+1} / ${pages.length}`,{x:766,y:24,size:9,font:normal,color:ink}));
  return pdf.save();
}
