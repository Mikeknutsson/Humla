import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';

export type PurchaseRow={line:number;sku:string;label:string;unit:string;quantity:number;unitCost:number};
export type PurchasePreview={rows:PurchaseRow[];supplier:string;reference:string};
type StockItem=Pick<PurchaseRow,'sku'|'label'|'unit'>;

const aliases={
 sku:['lagerartikelnummer','lagerartikel','artikelnummer','artikelnr','varunummer','artikelkod','artnr','sku','itemnumber','itemcode','productcode'],
 label:['artikelbenamning','benamning','artikelnamn','artikel','produktnamn','produkt','beskrivning','description','name'],
 unit:['enhet','mangdenhet','unit','uom'],
 quantity:['levereratantal','levantal','levererat','lev','levereradkvantitet','mottagetantal','mottagenkvantitet','antal','kvantitet','quantity','qty','bestalltantal'],
 unitCost:['nettoprisexklmoms','inkopsprisperenhetexklmoms','inkopsprisexklmoms','enhetsprisexklmoms','styckprisexklmoms','prisst','prisstyck','prisforemoms','aprisexklmoms','nettopris','inkopsprisperenhet','inkopspris','enhetspris','styckpris','apris','unitprice','unitcost'],
};
const normalize=(value:unknown)=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const asText=(value:unknown)=>String(value??'').trim();
const units:Record<string,string>={st:'st',styck:'st',stycken:'st',pcs:'st',ea:'st',l:'liter',liter:'liter',kg:'kg',kilogram:'kg',m:'m',meter:'m'};

function number(value:unknown){
 if(typeof value==='number')return value;
 const raw=asText(value).replace(/[ \u00a0\u202f]/g,'').replace(/(?:kr|sek)$/i,'').replace(/\.(?=\d{3}(?:[.,]|$))(?=.*[,])/g,'');
 return /^\d+(?:[.,]\d+)?$/.test(raw)?Number(raw.replace(',','.')):NaN;
}
const withinPrecision=(n:number,places:number)=>Math.abs(n-Number(n.toFixed(places)))<1e-10;

function locateHeader(cells:string[]){
  const header=cells.map(normalize);
  const index=(keys:string[])=>{
   for(const key of keys){
    const column=header.indexOf(key);
    if(column!==-1){
     if(header.lastIndexOf(key)!==column)throw new Error('Dubbla kolumnrubriker. Ge varje kolumn en unik rubrik.');
     return column;
    }
   }
   return -1;
  };
  const sku=index(aliases.sku),quantity=index(aliases.quantity),unitCost=index(aliases.unitCost);
  if(sku!==-1&&quantity!==-1&&unitCost!==-1)return {
   sku,quantity,unitCost,label:index(aliases.label),unit:index(aliases.unit),
   total:index(['radbeloppexklmoms','radbelopp','beloppexklmoms','belopp','radsumma']),
   discount:index(['rabatt','rabattprocent','rabattprocentenheter','discount']),
  };
 return null;
}


const footer=/^(?:delsumma|summa|totalt|moms|attbetala|nettobelopp|avrundning|valuta|betalningsvillkor|forfallodatum|bankgiro|plusgiro|orgnr|organisationsnummer|iban|sida\d*)/;
const nonStock=/^(?:frakt|fraktkostnad|leveransavgift|expeditionsavgift|emballageavgift|fakturaavgift)$/;
type Header=NonNullable<ReturnType<typeof locateHeader>>;

function parseArticleRows(pages:string[][][],items:StockItem[]):PurchaseRow[]{
 const inventory=new Map(items.map(item=>[item.sku,item]));
 const result:PurchaseRow[]=[];
 let line=0, foundHeader=false,header:Header|null=null;
 for(const page of pages){
  if(page.some(cells=>locateHeader(cells)!==null))header=null;
  for(const cells of page){
   line++;
   const heading=locateHeader(cells);
   if(heading){header=heading;foundHeader=true;continue;}
   if(!header||cells.every(cell=>!cell))continue;
   if(footer.test(normalize(cells[0]))){header=null;continue;}
   const sku=asText(cells[header.sku]).toUpperCase();
   const rawLabel=asText(cells[header.label]);
   if(nonStock.test(normalize(rawLabel||cells[0])))continue;
   if(!sku&&!asText(cells[header.quantity])&&!asText(cells[header.unitCost]))continue;
   if(!/^[A-Z0-9][A-Z0-9_.-]{0,39}$/.test(sku))throw new Error('En artikelrad saknar läsbart artikelnummer.');
   const existing=inventory.get(sku);
   const label=existing?.label??rawLabel;
   const unitText=normalize(cells[header.unit]);
   const unit=unitText?(Object.hasOwn(units,unitText)?units[unitText]:undefined):existing?.unit;
   if(!label||label.length>100)throw new Error('Artikeln '+sku+' saknar användbar benämning.');
   if(!unit)throw new Error('Enheten för artikel '+sku+' kunde inte läsas.');
   if(existing&&existing.unit!==unit)throw new Error('Artikeln '+sku+' har en annan enhet på PDF:en än i lagret.');
   const quantity=number(cells[header.quantity]);
   let unitCost=number(cells[header.unitCost]);
   if(!Number.isFinite(quantity)||quantity<=0||quantity>1000000||!withinPrecision(quantity,3))throw new Error('Antalet för artikel '+sku+' kunde inte läsas.');
   if(!Number.isFinite(unitCost)||unitCost<0||unitCost>1000000||!withinPrecision(unitCost,4))throw new Error('Inköpspriset per enhet för artikel '+sku+' kunde inte läsas.');
   const total=number(cells[header.total]);
   const rawDiscount=asText(cells[header.discount]);
   const discount=rawDiscount?number(rawDiscount.replace('%','')):0;
   const difference=Math.abs(total-quantity*unitCost);
   if(Number.isFinite(total)&&difference>0.011&&discount>0&&discount<=100&&
    Math.abs(total-quantity*unitCost*(1-discount/100))<=0.011){
    unitCost=Number((total/quantity).toFixed(4));
   }
   if((!Number.isFinite(total)&&rawDiscount&&discount!==0)||
    (Number.isFinite(total)&&Math.abs(total-quantity*unitCost)>0.011)){
    throw new Error('Beloppet för artikel '+sku+' stämmer inte med antal och pris per enhet. Kontrollera rabatt och nettopris på PDF:en.');
   }
   inventory.set(sku,{sku,label,unit});
   result.push({line,sku,label,unit,quantity,unitCost});
  }
 }
 if(!foundHeader)throw new Error('Hittade inga kolumner för artikelnummer, antal och inköpspris per enhet. Använd en PDF som visar alla tre.');
 if(!result.length||result.length>200)throw new Error('PDF:en behöver innehålla mellan 1 och 200 läsbara artikelrader.');
 return result;
}

function readDocumentDetails(text:string):Pick<PurchasePreview,'supplier'|'reference'>{
 const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).slice(0,35);
 const supplierLabel=/^(?:leverantör(?:snamn)?|säljare|supplier)\s*(?::|\t)\s*(.{1,65})$/i;
 const candidates=lines.flatMap(line=>{
  const hit=line.match(supplierLabel)?.[1]?.trim();
  return hit?[hit]:[];
 });
 const companyNames=lines.filter(line=>/^[\p{L}\d][\p{L}\d .&-]{1,61}\s(?:AB|Aktiebolag|AS|Oy|Ltd)$/iu.test(line)&&
  !/elleholms maskin/i.test(line)&&!/^(?:kund|mottagare|köpare)\b/i.test(line));
 const supplier=candidates[0]??(new Set(companyNames).size===1?companyNames[0]:'');
 const referenceLabels=[
  /^(?:följesedels?\s*(?:nr\.?|nummer)|leveranssedels?\s*(?:nr\.?|nummer)|delivery note(?: no\.?)?)(?:\s*[:#]\s*|\s+)/i,
  /^(?:faktura\s*(?:nr\.?|nummer)|invoice\s*(?:number|no\.?))(?:\s*[:#]\s*|\s+)/i,
 ];
 let reference='';
 for(const label of referenceLabels){
  for(const line of lines){
   if(!label.test(line))continue;
   const value=line.replace(label,'').trim().match(/^([A-Z0-9][A-Z0-9._/-]{0,74})(?:\s|$)/i)?.[1];
   if(value&&/\d/.test(value)){reference=value;break;}
  }
  if(reference)break;
 }
 return {supplier,reference};
}


type PdfCell={text:string;x:number;width:number;y:number};

function readLines(items:PdfCell[]){
 const lines:PdfCell[][]=[];
 for(const item of items.sort((a,b)=>b.y-a.y||a.x-b.x)){
  const line=lines.at(-1);
  if(line&&Math.abs(line[0].y-item.y)<=2)line.push(item);
  else lines.push([item]);
 }
 return lines.map(line=>{
  const cells:PdfCell[]=[];
  for(const item of line.sort((a,b)=>a.x-b.x)){
   const last=cells.at(-1);
   if(last&&item.x-(last.x+last.width)<=4){
    last.text+=' '+item.text;
    last.width=Math.max(last.width,item.x+item.width-last.x);
   }else cells.push({...item});
  }
  return cells;
 });
}

function columnsForRow(row:PdfCell[],anchors:PdfCell[]){
 const boundaries=anchors.slice(1).map((cell,index)=>
  (anchors[index].x+anchors[index].width/2+cell.x+cell.width/2)/2);
 const cells=anchors.map(()=>'');
 for(const item of row){
  const center=item.x+Math.min(item.width/2,24);
  const position=boundaries.findIndex(boundary=>center<boundary);
  const index=position===-1?cells.length-1:position;
  cells[index]=[cells[index],item.text].filter(Boolean).join(' ');
 }
 return cells;
}

export async function parseWorkshopPurchase(bytes:Uint8Array,items:StockItem[]):Promise<PurchasePreview>{
 if(new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-')throw new Error('Välj en giltig PDF-fil.');
 const task=getDocument({data:bytes,isEvalSupported:false,useSystemFonts:true});
 try{
  const doc=await task.promise;
  if(doc.numPages>15)throw new Error('Importen stöder dokument på högst 15 sidor.');
  const pages:PdfCell[][][]=[];
  for(let pageNumber=1;pageNumber<=doc.numPages;pageNumber++){
   const page=await doc.getPage(pageNumber);
   const content=await page.getTextContent();
   const cells=content.items.flatMap(item=>'str' in item&&item.str.trim()?[{
    text:item.str.trim(),x:item.transform[4],width:item.width,y:item.transform[5],
   }]:[]);
   pages.push(readLines(cells));
   page.cleanup();
  }
  const text=pages.flatMap(page=>page.map(row=>row.map(cell=>cell.text).join('\t'))).join('\n');
  if(!text.trim())throw new Error('PDF:en saknar läsbar text. Använd originalfilen från leverantören.');
  if(/\b(?:EUR|USD|GBP|NOK|DKK)\b/i.test(text))throw new Error('Importen stöder inköpspriser i SEK.');
  let anchors:PdfCell[]|null=null;
  const grids=pages.map(page=>{
   if(page.some(row=>locateHeader(row.map(cell=>cell.text))!==null))anchors=null;
   return page.map(row=>{
    const values=row.map(cell=>cell.text);
    if(locateHeader(values)){anchors=row;return values;}
    if(footer.test(normalize(values[0]))){anchors=null;return values;}
    return anchors?columnsForRow(row,anchors):values;
   });
  });
  return {...readDocumentDetails(text),rows:parseArticleRows(grids,items)};
 }finally{await task.destroy();}
}
