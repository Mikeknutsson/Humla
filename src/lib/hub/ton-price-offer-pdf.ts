import {PDFDocument, StandardFonts, rgb, type PDFPage} from 'pdf-lib';
import {elleholmsLogoJpeg} from '@/lib/kpi/internal-economy-logo';
import {quarryVehicles} from './ton-price';
import {offerMoney, type OfferDetails, type OfferLine, type OfferSection} from './ton-price-offer';
import type {DeliveryPlanLine} from './ton-price-delivery-plan';

const ink = rgb(.08,.11,.10);
const muted = rgb(.31,.37,.35);
const line = rgb(.82,.85,.84);
const green = rgb(.09,.29,.22);
const lightGreen = rgb(.95,.97,.96);
const white = rgb(1,1,1);
const clean = (text: string) => text.replace(/[\u2010-\u2015\u2212]/g,'-').replace(/[^\u0020-\u007e\u00a0-\u00ff]/g,' ').trim();
const left = 44;
const right = 551;

export type OfferSignature = {name: string; phone: string; signature_png: string};

export async function tonPriceOfferPdf(delivery: string, date: string, details: OfferDetails, lines: OfferLine[], plan?: DeliveryPlanLine[], priceDate?: string, source?: {date: string; id: string}, sections?: OfferSection[], offerVehicle?: string, signature?: OfferSignature) {
  const render = (compact: boolean) => renderTonPriceOfferPdf(
    compact,delivery,date,details,lines,plan,priceDate,source,sections,offerVehicle,signature);
  const standard = await render(false);
  if (!plan && standard.getPageCount() > 1) {
    const compact = await render(true);
    if (compact.getPageCount() < standard.getPageCount()) return compact.save();
  }
  return standard.save();
}

async function renderTonPriceOfferPdf(compact: boolean, delivery: string, date: string, details: OfferDetails, lines: OfferLine[], plan?: DeliveryPlanLine[], priceDate?: string, source?: {date: string; id: string}, sections?: OfferSection[], offerVehicle?: string, signature?: OfferSignature) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedJpg('data:image/jpeg;base64,' + elleholmsLogoJpeg);
  let page: PDFPage;
  let y = 0;

  function text(value: string, x: number, offset: number, size = 10, strong = false, color = ink) {
    page.drawText(clean(value), {x,y:offset,size,font:strong ? bold : font,color});
  }

  function wrapped(value: string, width: number, size = 10) {
    const rows: string[] = [];
    let row = '';
    for (const word of clean(value).split(/\s+/)) {
      if (row && font.widthOfTextAtSize(row + ' ' + word, size) > width) {
        rows.push(row);
        row = '';
      }
      if (row) row += ' ';
      for (const letter of word) {
        if (font.widthOfTextAtSize(row + letter, size) > width) {
          rows.push(row);
          row = '';
        }
        row += letter;
      }
    }
    if (row) rows.push(row);
    return rows;
  }

  function number(value: string, edge: number, offset: number, strong = false, color = ink) {
    const safe = clean(value);
    text(safe, edge - (strong ? bold : font).widthOfTextAtSize(safe,10), offset,10,strong,color);
  }

  function newPage() {
    page = pdf.addPage([595,842]);
    const logoSize = logo.scaleToFit(158,42);
    page.drawImage(logo,{x:left,y:755,width:logoSize.width,height:logoSize.height});
    const title = source ? (plan ? 'Leveransplan - tillägg' : 'Offertkomplettering') : plan ? 'Leveransplan' : 'Offert';
    text(title,right-bold.widthOfTextAtSize(title,22),778,22,true,green);
    number(date,right,758,false,muted);
    page.drawRectangle({x:left,y:736,width:right-left,height:3,color:rgb(1,.82,.05)});
    y = 714;
  }

  const priceEdge = right-9;
  const tableHeadingHeight = compact ? 23 : 28;
  const lineHeight = compact ? 12 : 14;
  const fieldGap = compact ? 3 : 5;
  const textSize = compact ? 9.5 : 10;
  const contentBottom = compact ? 57 : 64;
  function heading(tip = false) {
    page.drawRectangle({x:left,y:y-(compact ? 8 : 10),width:right-left,height:tableHeadingHeight,color:green});
    text('Fraktion',left+8,y,10,true,white);
    number(tip ? 'Pris för bortkörning (kr/ton)' : 'Levererat pris (kr/ton)',priceEdge,y,true,white);
    y -= tableHeadingHeight;
  }

  function field(label: string, value: string, indent = 0) {
    if (!value.trim()) return;
    const rows = wrapped(value,right-left-126-indent,textSize);
    if (y - rows.length*lineHeight < contentBottom-6) newPage();
    text(label,left+indent,y,9,true,muted);
    rows.forEach((row,index) => text(row,left+126+indent,y-index*lineHeight,textSize));
    y -= Math.max(1,rows.length)*lineHeight+fieldGap;
  }

  newPage();
  if (source) field(plan ? 'Till leveransplan' : 'Till offert', source.date + ' / ' + source.id.slice(0,8));
  if (plan) {
    field('Dokument', 'Internt underlag för transportledning');
    field('Prisdatum', priceDate ?? date);
    field('Kund', details.customer);
    field('Projekt', details.project);
    for (const row of plan) {
      const title = wrapped(row.material,right-left-16,11);
      const krPerTon = (price: number) => offerMoney.format(price)+' kr/ton';
      const adjustment = row.materialPrice - row.purchase;
      const fields = [
        ['Start från Pukavik',row.start ?? ''],
        ['Hämta från',row.pickup],
        [row.tippingDestination ? 'Tippa på' : 'Leverera till',row.delivery],
        ['Ekipage och runda',row.route],
        ['Returlast',row.returnLoad],
        ['Prisgrund',row.pricingSource ?? ''],
        [row.tip ? 'Tippavgift' : 'Materialinköp',krPerTon(row.purchase)],
        [row.tip ? 'Justering av tippavgift' : 'Skillnad mot inköpspris',adjustment ? krPerTon(adjustment) : ''],
        [row.tip ? 'Tippavgift i offerten' : 'Materialdel i offerten',krPerTon(row.materialPrice)],
        ['Transport',krPerTon(row.freight)],
        ['Tillägg enkelbil',row.truckSupplement === null ? 'Pris beräknas separat' : krPerTon(row.truckSupplement)],
        ['Pris i offerten',krPerTon(row.unitPrice)],
      ];
      const height = fields.reduce((sum,[,value]) => sum + (value.trim() ? wrapped(value,right-left-134).length*14+5 : 0),title.length*14+15);
      if (y - height < 58) newPage();
      y -= 7;
      page!.drawRectangle({x:left,y:y-title.length*14+7,width:right-left,height:title.length*14+9,color:green});
      title.forEach((value,index) => text(value,left+8,y-index*14,11,true,white));
      y -= title.length*14+8;
      for (const [label,value] of fields) field(label,value,8);
    }
  } else {
    field('Kund',details.customer);
    field('Projekt',details.project);
    field('Giltig till',details.validity);
    if (offerVehicle) field('Ekipage',offerVehicle);

    const jobs = sections?.length ? sections : [{
      kind:lines.length > 0 && lines.every(item => item.isTip) ? 'tip' as const : 'purchase' as const,
      address:delivery,lines,
    }];
    const soilConditionSection = jobs.some(job => job.lines.some(item => /\bschak(?:t|mass)/i.test(item.material)))
      ? Math.max(0,jobs.findIndex(job => job.kind === 'purchase')) : -1;
    for (const [index,job] of jobs.entries()) {
      const tip = job.kind === 'tip';
      const title = tip ? 'Bortkörning och tippning' : 'Leverans av material';
      const withTrailer = offerVehicle ? offerVehicle === quarryVehicles.trailer : job.lines.every(item => !item.quotedVehicle);
      const conditions: string[] = [];
      if (!tip && withTrailer) conditions.push(
        'Priset förutsätter transport med bil + släp enligt ekipagets',
        'fulla lastförmåga och fri passage in genom grindar/vakt.',
      );
      if (index === soilConditionSection) conditions.push('Schaktmassor ska vara provtagna och fria från föroreningar och invasiva arter.');
      const noteLineHeight = compact ? 12 : 15;
      const notePadding = compact ? 14 : 22;
      const conditionRows = conditions.flatMap(condition => wrapped(condition,right-left-28,textSize));
      const conditionHeight = conditionRows.length ? conditionRows.length*noteLineHeight+notePadding : 0;
      const materialRows = (item: OfferLine) => wrapped(
        item.quotedVehicle ? item.material+' · '+item.quotedVehicle : item.material,priceEdge-left-150,textSize);
      const rowHeight = (rows: string[]) => rows.length*lineHeight+(compact ? 5 : 10);
      const addressHeight = job.address.trim() ? wrapped(job.address,right-left-126,textSize).length*lineHeight+fieldGap : 0;
      const sectionSpacing = compact ? {start:9,afterCondition:16,afterTitle:21,beforeTable:13}
        : {start:14,afterCondition:20,afterTitle:26,beforeTable:18};
      function sectionHeading(notes: string[] = []) {
        y -= sectionSpacing.start;
        if (notes.length) {
          page.drawRectangle({x:left,y:y-conditionHeight,width:right-left,height:conditionHeight,color:lightGreen});
          page.drawRectangle({x:left,y:y-conditionHeight,width:2,height:conditionHeight,color:green});
          notes.forEach((row,index) => text(row,left+14,y-(compact ? 15 : 20)-index*noteLineHeight,textSize,false,muted));
          y -= conditionHeight+sectionSpacing.afterCondition;
        }
        text(title,left,y,compact ? 13 : 15,true,green);
        y -= sectionSpacing.afterTitle;
        field(tip ? 'Hämtningsplats' : 'Leveransplats',job.address);
        y -= sectionSpacing.beforeTable;
        heading(tip);
      }
      const sectionHeight = sectionSpacing.start+sectionSpacing.afterTitle+addressHeight+
        sectionSpacing.beforeTable+tableHeadingHeight+(conditionHeight ? conditionHeight+sectionSpacing.afterCondition : 0);
      const firstRowHeight = job.lines.length ? rowHeight(materialRows(job.lines[0])) : 0;
      if (y-sectionHeight-firstRowHeight < contentBottom) newPage();
      sectionHeading(conditionRows);
      for (const item of job.lines) {
        const rows = materialRows(item);
        const height = rowHeight(rows);
        if (y-height < contentBottom) {newPage();sectionHeading();}
        rows.forEach((row,index) => text(row,left+8,y-index*lineHeight,textSize));
        number(offerMoney.format(item.unitPrice),priceEdge,y,true);
        page!.drawLine({start:{x:left,y:y-height+lineHeight-4},end:{x:right,y:y-height+lineHeight-4},color:line,thickness:.6});
        y -= height;
      }

      y -= compact ? 10 : 14;
    }

    const paragraphs = details.terms.trim().split(/\r?\n/);
    if (details.terms.trim() && y < (compact ? 76 : 100)) newPage();
    for (const paragraph of paragraphs) {
      if (!paragraph.trim()) {
        y -= compact ? 4 : 7;
        continue;
      }
      for (const row of wrapped(paragraph,right-left,textSize)) {
        if (y < contentBottom) newPage();
        text(row,left,y,textSize,row === 'Förutsättningar:');
        y -= lineHeight;
      }
    }
    if (signature) {
      const signatureImage = await pdf.embedPng(signature.signature_png);
      const imageSize = signatureImage.scaleToFit(138,compact ? 36 : 48);
      const nameRows = wrapped(signature.name,right-left);
      const phoneY = compact ? 60 : 70;
      const nameY = phoneY+16+(nameRows.length-1)*14;
      const imageY = nameY+10;
      const ruleY = imageY+imageSize.height+10;
      if (y < ruleY+12) newPage();
      page!.drawLine({start:{x:left,y:ruleY},end:{x:right,y:ruleY},color:line,thickness:.6});
      page!.drawImage(signatureImage,{x:left,y:imageY,...imageSize});
      nameRows.forEach((value,index) => text(value,left,nameY-index*14,10,true));
      text(`Telnr: ${signature.phone}`,left,phoneY,10);
    }
  }

  const pages = pdf.getPages();
  pages.forEach((item,index) => {
    page = item;
    text(plan ? 'Elleholms Maskin AB  |  Internt  |  Priser i SEK exkl. moms' : 'Elleholms Maskin AB  |  Priser i SEK exkl. moms',left,36,9,false,muted);
    number(`${index+1} / ${pages.length}`,right,36,false,muted);
  });
  pdf.setTitle(plan ? 'Leveransplan - internt underlag' : 'Offert - material och transport');
  pdf.setAuthor('Elleholms Maskin AB');
  return pdf;
}
