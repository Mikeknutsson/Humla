import {degrees, PDFDocument, rgb, StandardFonts, type PDFPage} from 'pdf-lib';
import {elleholmsLogoJpeg} from '../../kpi/internal-economy-logo';
import {blankReport, formatKg, formatTonnes, pdfCompanyFooter, type WasteReport} from './report';

const portrait = [595.28, 841.89] as const;
const landscape = [841.89, 595.28] as const;
const ink = rgb(.12,.14,.15);
const muted = rgb(.33,.36,.38);
const pale = rgb(.95,.96,.96);
const stroke = rgb(.82,.84,.84);
const yellow = rgb(.98,.77,.12);
const margin = 36;

export async function renderWasteReport(report: WasteReport | null, archivedReceipts?: {bytes: Uint8Array; pages: number} | null, kind: 'waste' | 'gravel' = 'waste') {
  const gravel = kind === 'gravel';
  const documentName = gravel ? 'Leveransrapport grusmaterial' : 'Avfallsrapport';
  const doc = await PDFDocument.create();
  const [font, bold, logo] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold),
    doc.embedJpg('data:image/jpeg;base64,' + elleholmsLogoJpeg),
  ]);
  const fields = report?.fields ?? blankReport();
  const title = [fields.projectNumber, fields.projectName].filter(Boolean).join(' - ');
  doc.setTitle(title ? `${documentName} – ${title}` : documentName + ' - mall');
  doc.setAuthor('Elleholms Maskin AB');
  let page!: PDFPage;
  let top = 0;

  function text(value: string, x: number, y: number, size = 10, strong = false, color = ink) {
    if (value) page.drawText(value, {x,y:page.getHeight()-y-size,size,font:strong ? bold : font,color});
  }
  function line(x: number, y: number, width: number) {
    page.drawLine({start:{x,y:page.getHeight()-y},end:{x:x+width,y:page.getHeight()-y},thickness:.6,color:stroke});
  }
  function fill(x: number, y: number, width: number, height: number, color = pale) {
    page.drawRectangle({x,y:page.getHeight()-y-height,width,height,color});
  }
  function wrap(value: string, width: number, size: number, strong = false) {
    const face = strong ? bold : font;
    try { face.encodeText(value); } catch {
      throw new Error(`PDF-formatet stöder inte alla tecken i ”${value.slice(0,45)}”. Kontrollera fältet.`);
    }
    const rows: string[] = [];
    let row = '';
    for (let word of value.split(' ')) {
      const joined = row ? row + ' ' + word : word;
      if (face.widthOfTextAtSize(joined,size) <= width) {row = joined; continue;}
      if (row) rows.push(row);
      while (face.widthOfTextAtSize(word,size) > width) {
        let n = 1;
        while (n < word.length && face.widthOfTextAtSize(word.slice(0,n+1),size) <= width) n++;
        rows.push(word.slice(0,n));
        word = word.slice(n);
      }
      row = word;
    }
    if (row) rows.push(row);
    return rows;
  }
  function newPage(heading: string, subheading: string, wide = false) {
    page = doc.addPage(wide ? [...landscape] : [...portrait]);
    const mark = logo.scale(125/logo.width);
    page.drawImage(logo,{x:page.getWidth()-margin-mark.width,y:page.getHeight()-32-mark.height,width:mark.width,height:mark.height});
    const headingWidth = page.getWidth()-2*margin-mark.width-14;
    const headingSize = Math.min(25,25*headingWidth/bold.widthOfTextAtSize(heading,25));
    text(heading,margin,32,headingSize,true);
    const lines = wrap(subheading,page.getWidth()-2*margin,10);
    lines.forEach((value,i) => text(value,margin,64+i*12,10,false,muted));
    const extra = Math.max(0,lines.length-1)*12;
    fill(margin,85+extra,page.getWidth()-2*margin,3,yellow);
    top = 106+extra;
  }
  function paragraph(value: string, width: number, size = 9) {
    for (const row of wrap(value,width,size)) {
      text(row,margin,top,size); top += size+4;
    }
    top += 5;
  }
  function label(value: string) {
    text(value,margin,top,10,true); top += 18;
  }
  function metadata(entries: [string,string][]) {
    const column = (portrait[0]-2*margin-22)/2;
    for (let i=0;i<entries.length;i+=2) {
      let height = 35;
      entries.slice(i,i+2).forEach(([name,value],j) => {
        const x = margin+j*(column+22);
        text(name,x,top,8,true,muted);
        const lines = wrap(value,column,10);
        lines.forEach((v,k) => text(v,x,top+12+k*12));
        line(x,top+Math.max(28,15+lines.length*12),column);
        height = Math.max(height,22+lines.length*12);
      });
      top += height;
    }
  }
  function tableHeader(columns: string[], widths: number[]) {
    fill(margin,top,widths.reduce((sum,w)=>sum+w,0),23);
    let x = margin;
    columns.forEach((name,i) => {text(name,x+5,top+6,8,true); x+=widths[i];});
    top += 23;
  }
  function tableRow(cells: string[], widths: number[], pageEnd: number, next: () => void) {
    const rows = cells.map((cell,i)=>wrap(cell,widths[i]-10,8.5));
    const height = Math.max(23,rows.reduce((max,cell)=>Math.max(max,cell.length),0)*11+10);
    if (top + height > pageEnd) next();
    let x = margin;
    rows.forEach((cell,i) => {
      cell.forEach((value,j) => text(value,x+5,top+5+j*11,8.5));
      x += widths[i];
    });
    top += height;
    line(margin,top,x-margin);
  }

  const width = portrait[0]-2*margin;
  const summaryColumns = gravel ? ['Material','Levererad mängd kg','Levererad mängd ton']
    : ['Avfallsfraktion','EWC-kod','Netto kg','Mottagningsanläggning'];
  const summaryWidths = gravel ? [275,124,width-399] : [183,65,68,width-316];
  const detailColumns = gravel ? ['Bilaga','Datum','Material','Källa','Netto kg','Lastplats','Fordon','Underlag']
    : ['Bilaga','Datum','Fraktion','EWC-kod','Netto kg','Mottagningsanläggning','Fordon','Underlag'];
  const detailWidths = gravel ? [44,68,155,88,68,128,62,landscape[0]-2*margin-613]
    : [44,72,177,70,72,158,64,landscape[0]-2*margin-657];

  newPage(documentName.toLocaleUpperCase('sv-SE'),gravel ? 'Sammanställning av levererade mängder och leveransunderlag'
    : 'Sammanställning av avfallsmängder och mottagningsunderlag');
  const firstPage = page;
  metadata([
    ['Projekt',title],['Beställare',fields.customer],[gravel ? 'Leveransplats' : 'Arbetsplats',fields.address],['Upprättad av',fields.author],
    ['Rapportperiod',report ? `${report.from} - ${report.to}` : ''],['Rapportdatum / version',report ? `${fields.date} / ${fields.version}` : ''],
    ['Transportör',fields.carrier],['Organisationsnummer',fields.organisation],
  ]);
  top += 8;
  label('SYFTE OCH UNDERLAG');
  paragraph(gravel ? 'Rapporten sammanställer levererat grusmaterial för vald period. Vågsedlar och följesedlar bifogas när de finns. Fakturerade mängder redovisas med ett separat utdrag.'
    : 'Rapporten sammanställer avfallsmängder enligt projektets våg- och mottagningsunderlag. Mängder anges som nettovikt. Bifogade underlag återfinns sist i rapporten.',width);
  top += 4;
  label('SAMMANSTÄLLNING');
  tableHeader(summaryColumns,summaryWidths);
  let onCover = true;
  function summaryPage() {
    onCover = false;
    newPage('SAMMANSTÄLLNING','Fortsättning · ' + title);
    tableHeader(summaryColumns,summaryWidths);
  }
  const groups = report?.groups.map(group=>gravel ? [group.fraction,formatKg(group.grams),formatTonnes(group.grams)]
    : [group.fraction,group.code,formatKg(group.grams),group.receiver])
    ?? Array.from({length:6},()=>['','','','']);
  for (const cells of groups) tableRow(cells,summaryWidths,onCover ? 576 : 775,summaryPage);
  if (!onCover) {
    const followup = page;
    page = firstPage;
    text('Sammanställningen fortsätter på nästa sida.',margin,584,8,false,muted);
    page = followup;
  }
  if (!report) {
    top = 530;
    label('Kontrollnotering (valfritt)');
    line(margin,576,width);
    line(margin,603,width);
  }
  if (fields.note) {
    const notes = wrap(fields.note,width,8.5);
    if (notes.length > 3 || !onCover) {
      if (onCover || top + 44 + notes.length * 13 > 775) {
        newPage('AVSTÄMNING',title);
      } else top += 12;
    } else top = Math.max(594,top+6);
    label('Kontrollnotering');
    paragraph(fields.note,width,8.5);
  }
  page = firstPage;
  fill(margin,651,width,34);
  text('Total dokumenterad mängd',margin+9,660,10,true);
  text(report ? `${formatKg(report.total)} kg / ${formatTonnes(report.total)} ton` : '____________ kg / ____________ ton',margin+235,660,10,true);
  if (report?.hazardous) text(`Varav farligt avfall ${formatKg(report.hazardous)} kg (* = farligt avfall)`,margin,693,8.5);
  text('INTYGANDE',margin,715,9,true);
  text('Rapporten avser de underlag som ingår i redovisningen.',margin,730,8.5);
  line(margin,772,235);
  text('Underskrift',margin,777,7.5,false,muted);
  const authorLines = wrap(fields.author,235,10);
  authorLines.forEach((value,i) => text(value,margin+265,755-(authorLines.length-1-i)*12,10));
  line(margin+265,772,235);
  text('Namnförtydligande',margin+265,777,7.5,false,muted);

  function detailPage() {
    newPage(gravel ? 'LEVERANSUNDERLAG' : 'TRANSPORT- OCH MOTTAGNINGSUNDERLAG',title || 'Detaljerad redovisning',true);
    tableHeader(detailColumns,detailWidths);
  }
  detailPage();
  const records = report?.rows.map(r=>[
    [r.archivedAppendix,r.appendix].filter(Boolean).join(', ') || '–',r.date,r.fraction,r.code,formatKg(r.grams),r.receiver,r.registration,r.reference,
  ]) ?? Array.from({length:13},()=>['','','','','','','','']);
  for (const row of records) tableRow(row,detailWidths,527,detailPage);
  if (report?.rows.some(row=>!row.appendix && !row.archivedAppendix)) text('Streck i bilagekolumnen betyder att originalunderlaget inte bifogats i PDF:en.',margin,545,8,false,muted);

  async function drawAttachmentPage(source: PDFPage, archive = false) {
    const crop = source.getCropBox();
    // Rivningar pages already have their own header and footer. Keep the receipt
    // area at its original proportions and number the page in the new report.
    const inset = archive && source.getRotation().angle === 0 && crop.height >= 830 && crop.width >= 590;
    const embedded = await doc.embedPage(source,{
      left:crop.x+(inset ? 34 : 0),bottom:crop.y+(inset ? 45 : 0),
      right:crop.x+crop.width-(inset ? 34 : 0),top:crop.y+crop.height-(inset ? 151 : 0),
    });
    await embedded.embed();
    const angle = ((-source.getRotation().angle % 360)+360)%360;
    const sideways = angle === 90 || angle === 270;
    const availableHeight = portrait[1]-top-55;
    const scale = Math.min(width/(sideways?embedded.height:embedded.width), availableHeight/(sideways?embedded.width:embedded.height));
    const size = embedded.scale(scale);
    const x = margin + (width-(sideways?size.height:size.width))/2;
    const y = portrait[1]-top-(sideways?size.width:size.height);
    page.drawPage(embedded,{...size,x:x+(angle===90?size.height:angle===180?size.width:0),
      y:y+(angle===180?size.height:angle===270?size.width:0),rotate:degrees(angle)});
  }

  if (archivedReceipts) {
    try {
      const original = await PDFDocument.load(archivedReceipts.bytes);
      if (!original.getPageCount() || original.getPageCount() !== archivedReceipts.pages) throw new Error();
      for (const source of original.getPages()) {
        newPage('BILAGOR','Våg- och följesedlar');
        await drawAttachmentPage(source,true);
      }
    } catch {
      throw new Error('De arkiverade kvittona kunde inte läggas in i PDF:en.');
    }
  }

  const attached = new Set<number>();
  for (const row of report?.rows ?? []) {
    if (!row.attachment || !row.appendix || attached.has(row.appendix)) continue;
    attached.add(row.appendix);
    const file = row.attachment;
    const description = gravel ? `Bilaga ${row.appendix} · Våg- eller följesedel`
      : `Bilaga ${row.appendix} · ${row.date} · Underlag ${row.reference}`;
    function attachmentPage() {
      newPage('BILAGOR',description);
      if (gravel) {
        const references = report?.rows.filter(item => item.appendix === row.appendix).map(item => item.reference) ?? [];
        paragraph(references.join(' · '),width);
      } else paragraph(`${row.fraction} · ${formatKg(row.grams)} kg · ${row.receiver}`,width);
    }
    try {
      const bytes = await file.arrayBuffer();
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        const original = await PDFDocument.load(bytes);
        if (!original.getPageCount()) throw new Error();
        for (const source of original.getPages()) {
          attachmentPage();
          await drawAttachmentPage(source);
        }
      } else {
        const png = file.type === 'image/png' || /\.png$/i.test(file.name);
        if (!png && file.type !== 'image/jpeg' && !/\.jpe?g$/i.test(file.name)) throw new Error();
        const img = await (png ? doc.embedPng(bytes) : doc.embedJpg(bytes));
        attachmentPage();
        const size = img.scaleToFit(width,portrait[1]-top-55);
        page.drawImage(img,{...size,x:margin+(width-size.width)/2,y:portrait[1]-top-size.height});
      }
    } catch {
      throw new Error(`Bilaga ${row.appendix} (${file.name}) kunde inte öppnas. Använd en olåst PDF, JPG eller PNG.`);
    }
  }
  if (gravel) {
    const invoiceRows = report?.rows.filter(row => row.code === 'Fakturaunderlag') ?? [];
    const invoiceWidths = [73,215,74,width-362];
    function invoicePage() {
      newPage('FAKTURAUTDRAG',`Bilaga ${invoiceRows[0].appendix} · Levererade mängder`);
      paragraph(title,width);
      paragraph('Källa: fakturerade materialrader i Workify. Utdraget visar leveransuppgifter och mängder.',width);
      tableHeader(['Leveransdatum','Material','Mängd kg','Fakturareferens / order'],invoiceWidths);
    }
    if (invoiceRows.length) {
      invoicePage();
      for (const row of invoiceRows) {
        tableRow([row.date,row.fraction,formatKg(row.grams),row.reference],invoiceWidths,765,invoicePage);
      }
    }
  }
  if (!report) {
    newPage('BILAGOR','Våg- och följesedlar');
    paragraph('Lägg till originalunderlagen i bilagenummerordning. Varje bilagenummer ska gå att hitta på motsvarande rad i detaljredovisningen.',width);
  }
  const pages = doc.getPages();
  pages.forEach((current,i) => {
    page = current;
    const y = page.getHeight()-32;
    line(margin,y-5,page.getWidth()-2*margin);
    text(pdfCompanyFooter,margin,y,7.5,false,muted);
    text(`Sida ${i+1} (${pages.length})`,page.getWidth()-margin-71,y,7.5,false,muted);
  });
  return doc.save();
}
