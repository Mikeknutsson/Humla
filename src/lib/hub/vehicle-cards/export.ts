import {PDFDocument,StandardFonts,rgb,type PDFImage} from 'pdf-lib';
import * as XLSX from 'xlsx';
import {elleholmsLogoJpeg} from '@/lib/kpi/internal-economy-logo';
import {classes,fieldLabels,weightLabels,type ReportRequest,type ReportRow} from './model';

export type LinkedPdf={vehicle:string;filename:string;data:Uint8Array};
export type VehicleImage={vehicle:string;data:Uint8Array;type:'image/jpeg'|'image/png'};
export type ReportFile={name:string;mime:string;data:Uint8Array};
const pdfMime='application/pdf';
const excelMime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const formatKg=(n:number|null|undefined)=>typeof n==='number'?n.toLocaleString('sv-SE').replace(/\s/g,' ')+' kg':'–';
const latin=(s:string)=>s.normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff–—•€]/gu,'?');
const title='Elleholms Maskin AB';
const pngSignature=Uint8Array.of(137,80,78,71,13,10,26,10);
export function validImage(data:Uint8Array,type:VehicleImage['type']){
  return type==='image/png'?pngSignature.every((b,i)=>data[i]===b):data[0]===255&&data[1]===216&&data[2]===255;
}

export async function renderPdf(rows:ReportRow[],request:ReportRequest,day:string,number:string,attachments:LinkedPdf[],photos:VehicleImage[]) {
  const pdf=await PDFDocument.create();
  pdf.setTitle(request.issue?'Fordonskort':'Förhandsgranskning av fordonskort');
  pdf.setAuthor(title);
  const normal=await pdf.embedFont(StandardFonts.Helvetica);
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo=await pdf.embedJpg(elleholmsLogoJpeg);
  const ink=rgb(.10,.145,.16),brand=rgb(.77,.15,.13),muted=rgb(.28,.33,.36),pale=rgb(.955,.96,.966),white=rgb(1,1,1);
  const pictures=new Map<string,PDFImage>();
  for(const image of photos) pictures.set(image.vehicle,image.type==='image/png'?await pdf.embedPng(image.data):await pdf.embedJpg(image.data));

  for(const row of rows) {
    const page=pdf.addPage([595.28,841.89]);
    function write(value:string,x:number,y:number,n=10,heavy=false,color=ink,width=514) {
      const font=heavy?bold:normal;
      let text=latin(value||'–');
      if(font.widthOfTextAtSize(text,n)>width) {
        while(text.length&&font.widthOfTextAtSize(text+'…',n)>width)text=text.slice(0,-1);
        text+='…';
      }
      page.drawText(text,{x,y,size:n,font,color});
    }
    const rectangle=(y:number,h:number,color=pale)=>page.drawRectangle({x:39,y,width:517,height:h,color});
    page.drawRectangle({x:0,y:833,width:595.28,height:9,color:brand});
    const logoSize=logo.scaleToFit(144,48);
    page.drawImage(logo,{x:411+(144-logoSize.width),y:774,width:logoSize.width,height:logoSize.height});
    write(title,39,797,11,true);
    write('Fordonskort',39,761,33,true,ink,355);
    if(!request.issue)write('FÖRHANDSGRANSKNING',39,738,10,true,brand);
    rectangle(668,58);
    write('BESTÄLLARE',52,710,8,true,muted,160);
    write(request.customer,52,692,12,true,ink,163);
    write('PROJEKT / REFERENS',224,710,8,true,muted,192);
    write([request.project,request.reference].filter(Boolean).join(' / '),224,692,11,false,ink,207);
    write('UTFÄRDANDEDATUM',440,710,8,true,muted,105);
    write(day,440,692,11,false,ink,105);

    write(row.truck.reg+(row.trailer?' + '+row.trailer.reg:''),39,630,25,true);
    const image=pictures.get(row.truck.id);
    if(image) {
      const fit=image.scaleToFit(116,84);
      page.drawImage(image,{x:438+(116-fit.width)/2,y:523+(84-fit.height)/2,width:fit.width,height:fit.height});
    }
    const general=request.options.fields.filter(f=>['internal','make','model','type','year','euro','fuel'].includes(f));
    write('Lastbil',39,604,13,true,brand);
    if(row.trailer)write('Släpvagn',243,604,13,true,brand);
    general.forEach((f,i)=>{
      const y=585-i*13;
      const truck=row.truck.facts[f];
      if(truck?.state==='verified'||!request.issue)write(fieldLabels[f]+'  '+(truck?.state==='verified'?truck.value:'–'),39,y,9,false,ink,195);
      if(!['year','euro','fuel'].includes(f)&&row.trailer) {
        const trailer=row.trailer.facts[f];
        if(trailer?.state==='verified'||!request.issue)write(fieldLabels[f]+'  '+(trailer?.state==='verified'?trailer.value:'–'),243,y,9,false,ink,191);
      }
    });
    const controls=request.options.fields.filter(f=>['inspection','inspectionResult','protocolDate','brake','interlock'].includes(f));
    if(controls.length){
      write('Besiktningar och kontroller',39,475,14,true);
      rectangle(357,101);
      write('Lastbil',300,443,9,true);
      if(row.trailer)write('Släpvagn',426,443,9,true);
      controls.forEach((f,i)=>{
        const y=428-i*14;
        write(fieldLabels[f],52,y,9,false,muted,240);
        const truck=row.truck.facts[f];
        const trailer=row.trailer?.facts[f];
        write(truck?.state==='verified'?truck.value:'–',300,y,9,false,ink,120);
        if(row.trailer&&f!=='interlock')write(trailer?.state==='verified'?trailer.value:'–',426,y,9,false,ink,117);
      });
    }

    write('Vikter och lastförmåga',39,331,14,true);
    if(row.carrier)write('Lastbärare  '+row.carrier,39,314,9,false,muted);
    rectangle(280,24,ink);
    write('Uppgift',52,288,9,true,white);
    classes.forEach((key,i)=>write(key,343+i*96,288,10,true,white));
    weightLabels.forEach((label,i)=>{
      const y=263-i*22;
      if(i%2===0)rectangle(y-7,22);
      write(label,52,y,10,i>=4);
      classes.forEach((key,j)=>write(formatKg(row.weights[key].values?.[i]),343+j*96,y,10,i>=4));
    });
    write('Enhetsvärdena gäller lastfördelningen i detta ekipage. Följ vägens skyltade villkor.',39,129,8,false,muted);
    if(!request.issue&&row.problems.length)write('Uppgifter som saknas eller behöver verifieras visas med streck.',39,111,8,true,brand);
    page.drawLine({start:{x:39,y:71},end:{x:556,y:71},thickness:1,color:brand});
    write('Elleholms Maskin AB  |  Karlshamnsvägen 329, 294 93 Sölvesborg',39,55,9,true);
    write('0456-105 00  |  kontakt@elleholmsmaskin.se',39,42,8,false,muted);
    write('Dokument '+number+'  |  '+day,39,28,8,false,muted);
  }
  const eligible=new Set(rows.flatMap(r=>r.trailer?[r.truck.id,r.trailer.id]:[r.truck.id]));
  for(const attachment of attachments.filter(a=>eligible.has(a.vehicle))) {
    const source=await PDFDocument.load(attachment.data,{updateMetadata:false});
    if(!source.getPageCount()||source.getPageCount()>100)throw Error('En PDF-bilaga har ett ogiltigt sidantal.');
    for(const page of await pdf.copyPages(source,source.getPageIndices()))pdf.addPage(page);
  }
  return pdf.save();
}

export function renderExcel(rows:ReportRow[],request:ReportRequest,day:string,number:string,attachments:LinkedPdf[]) {
  const fields=request.options.fields.filter(f=>f!=='inspection'&&f!=='inspectionResult');
  const headers=['Registreringsnummer',...fields.map(f=>f==='internal'?'Bilnummer':fieldLabels[f]),...classes.flatMap(k=>weightLabels.map(w=>w+' '+k+' (kg)')),'Registreringsnummer på släpvagn'];
  const workbook=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([
    [title,'Fordonsunderlag'],['Beställare',request.customer],['Projekt',request.project],['Referens',request.reference],
    ['Utfärdandedatum',day],['Dokumentnummer',number],[],headers,
    ...rows.map(r=>[r.truck.reg,...fields.map(f=>r.truck.facts[f]?.state==='verified'?r.truck.facts[f]!.value:null),
      ...classes.flatMap(k=>r.weights[k].values??weightLabels.map(()=>null)),r.trailer?.reg??null]),
  ]);
  sheet['!cols']=headers.map(h=>({wch:Math.max(18,h.length+3)}));
  sheet['!autofilter']={ref:XLSX.utils.encode_range({s:{r:7,c:0},e:{r:7+rows.length,c:headers.length-1}})};
  XLSX.utils.book_append_sheet(workbook,sheet,'Fordonsunderlag');
  if(attachments.length) XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
    ['Registreringsnummer','Bilaga'],...attachments.map(a=>[rows.flatMap(r=>[r.truck,r.trailer]).find(v=>v?.id===a.vehicle)?.reg??'',a.filename]),
  ]),'Bilagor');
  return new Uint8Array(XLSX.write(workbook,{bookType:'xlsx',type:'buffer'}));
}

export async function buildFiles(rows:ReportRow[],request:ReportRequest,day:string,number:string,attachments:LinkedPdf[],photos:VehicleImage[]):Promise<ReportFile[]> {
  const name=request.issue?'Fordonskort-'+number:'Fordonskort-forhandsgranskning';
  if(request.mode==='combined')return [{name:name+'.pdf',mime:pdfMime,data:await renderPdf(rows,request,day,number,attachments,photos)}];
  if(request.mode==='separate'){
    const files:ReportFile[]=[];
    for(const row of rows) files.push({name:name+'-'+row.truck.reg+'.pdf',mime:pdfMime,data:await renderPdf([row],request,day,number,attachments,photos)});
    return files;
  }
  const excel={name:'Fordonsunderlag-'+number+'.xlsx',mime:excelMime,data:renderExcel(rows,request,day,number,attachments)};
  if(!attachments.length)return [excel];
  return [excel,{name:name+'.pdf',mime:pdfMime,data:await renderPdf(rows,request,day,number,attachments,photos)}];
}
