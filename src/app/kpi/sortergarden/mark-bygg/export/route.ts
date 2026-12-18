import * as XLSX from 'xlsx';
import {markByggReport,originLabel} from '@/lib/hub/mark-bygg';
export async function GET(request:Request) {
  const p=new URL(request.url).searchParams;
  const month=p.get('month')??'',type=p.get('type');
  if(type!=='invoice'&&type!=='environment') return new Response('Ogiltigt rapportval.',{status:400});
  const result=await markByggReport(month);
  if(!result.report) return new Response('Rapporten kunde inte hämtas.',{status:result.status});
  const r=result.report, workbook=XLSX.utils.book_new();
  const add=(name:string,rows:(string|number|null)[][],width:number[])=>{
    const sheet=XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols']=width.map(wch=>({wch}));
    XLSX.utils.book_append_sheet(workbook,sheet,name);
  };
  if(type==='invoice') {
    add('Summering',[['Mark & Bygg – fakturaunderlag'],['Månad',month],['Ton',r.tonnes],['Pris kr/ton',r.rate],['Belopp exkl. moms',r.amount],['Ordergrupper med mängdavvikelse (ej medräknade)',r.reviewCount]],[56,25]);
    add('Leveranser',[['Från','Till','Order','Källa','Flintab-transaktioner','Workify ton','Flintab ton','Fakturerbar ton','Kr/ton','Belopp exkl. moms','Mängdstatus'],
      ...r.rows.map(row=>[row.first_day,row.last_day,row.order_no,row.source,row.tickets,row.workify_tonnes,row.flintab_tonnes,row.payable_tonnes,r.rate,row.payable_tonnes===null?null:Math.round(row.payable_tonnes*r.rate*100)/100,row.quantity_issue??'OK'])
    ],[14,14,16,24,46,16,16,18,14,20,30]);
  } else {
    add('Summering',[['Miljöförbundet – Mark & Bygg'],['Månad',month],['Material','Fyllnadsmaterial / MB'],['Mängd ton (avstämd)',r.tonnes],['Mängdavvikelser, ej medräknade',r.reviewCount],['Ordergrupper med ej verifierat ursprung',r.originReviewCount],['Status',r.originReviewCount||r.reviewCount?'Arbetsunderlag – kontroll krävs':'Kontrollerat underlag']],[56,45]);
    add('Ursprung',[['Från','Till','Order','Flöde','Projekt','Kund','Verifierad ursprungsadress','Adressuppgift (ej verifierad)','Ton','Workify ton','Flintab ton','Källa','Flintab-transaktioner','Ursprungsstatus','Mängdstatus'],
      ...r.rows.map(row=>[row.first_day,row.last_day,row.order_no,row.flow,row.project,row.customer,row.verified_origin?row.origin:null,row.verified_origin?null:row.origin??row.address_candidate,row.payable_tonnes,row.workify_tonnes,row.flintab_tonnes,row.source,row.tickets,originLabel(row),row.quantity_issue??'OK'])
    ],[14,14,16,26,32,28,55,55,14,14,14,24,46,35,30]);
  }
  return new Response(Uint8Array.from(XLSX.write(workbook,{bookType:'xlsx',type:'buffer'})),{headers:{
    'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition':`attachment; filename="mark-bygg-${type==='invoice'?'fakturaunderlag':'miljounderlag'}-${month}.xlsx"`,
    'Cache-Control':'private, no-store',
  }});
}
