import * as XLSX from 'xlsx';

export type PurchaseRow={line:number;sku:string;label:string;unit:string;quantity:number;unitCost:number};
type StockItem=Pick<PurchaseRow,'sku'|'label'|'unit'>;

const aliases={
 sku:['lagerartikelnummer','lagerartikel','artikelnummer','artikelnr','artikelkod','artnr','sku','itemnumber','itemcode','productcode'],
 label:['artikelbenamning','benamning','artikelnamn','artikel','produktnamn','produkt','beskrivning','description','name'],
 unit:['enhet','mangdenhet','unit','uom'],
 quantity:['levereratantal','levereradkvantitet','mottagetantal','mottagenkvantitet','antal','kvantitet','quantity','qty','bestalltantal'],
 unitCost:['nettoprisexklmoms','inkopsprisperenhetexklmoms','inkopsprisexklmoms','enhetsprisexklmoms','styckprisexklmoms','aprisexklmoms','nettopris','inkopsprisperenhet','inkopspris','enhetspris','styckpris','apris','unitprice','unitcost'],
};
const normalize=(value:unknown)=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const asText=(value:unknown)=>String(value??'').trim();
const units:Record<string,string>={st:'st',styck:'st',stycken:'st',pcs:'st',ea:'st',l:'liter',liter:'liter',kg:'kg',kilogram:'kg',m:'m',meter:'m'};

function number(value:unknown){
 if(typeof value==='number')return value;
 const raw=asText(value).replace(/[ \u00a0\u202f]/g,'').replace(/(?:kr|sek)$/i,'');
 return /^\d+(?:[.,]\d+)?$/.test(raw)?Number(raw.replace(',','.')):NaN;
}
const withinPrecision=(n:number,places:number)=>Math.abs(n-Number(n.toFixed(places)))<1e-10;

function locateHeader(rows:unknown[][]){
 for(let row=0;row<Math.min(rows.length,20);row++){
  const header=rows[row].map(normalize);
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
  if(sku!==-1&&quantity!==-1&&unitCost!==-1)return {row,sku,quantity,unitCost,label:index(aliases.label),unit:index(aliases.unit)};
 }
 return null;
}

export function parseWorkshopPurchase(fileName:string,bytes:Uint8Array,items:StockItem[]):PurchaseRow[]{
 const isCsv=/\.csv$/i.test(fileName);
 if(!isCsv&&!/\.xlsx$/i.test(fileName))throw new Error('Välj en Excel-fil (.xlsx) eller CSV-fil (.csv).');
 const input=isCsv?new TextDecoder('utf-8',{fatal:true}).decode(bytes):bytes;
 const workbook=XLSX.read(input,{type:isCsv?'string':'array',raw:true,sheetRows:252,cellFormula:false,cellHTML:false});
 const candidates=workbook.SheetNames.flatMap(name=>{
  const sheet=workbook.Sheets[name];
  if(!sheet?.['!ref'])return [];
  const extent=XLSX.utils.decode_range(sheet['!ref']);
  const range={s:{r:0,c:0},e:{r:Math.min(251,extent.e.r),c:Math.min(63,extent.e.c)}};
  const rows=XLSX.utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:null,blankrows:true,range});
  const header=locateHeader(rows);
  return header?[{sheet,rows,header}]:[];
 });
 if(candidates.length!==1)throw new Error(candidates.length?'Lämna bara ett arbetsblad med artikelrader.':'Kolumner för artikelnummer, antal och inköpspris saknas.');
 const {sheet,rows,header}=candidates[0];
 if(sheet['!fullref']&&XLSX.utils.decode_range(sheet['!fullref']).e.r>=252)throw new Error('Filen har för många rader. Importera högst 200 artikelrader åt gången.');

 const inventory=new Map(items.map(item=>[item.sku,item]));
 const result:PurchaseRow[]=[];
 for(let index=header.row+1;index<rows.length;index++){
  const row=rows[index];
  if(row.every(value=>asText(value)===''))continue;
  const line=index+1;
  const formattedSku=sheet[XLSX.utils.encode_cell({r:index,c:header.sku})]?.w;
  const sku=(typeof row[header.sku]==='number'&&typeof formattedSku==='string'&&/^\d+$/.test(formattedSku)
   ?formattedSku:asText(row[header.sku])).toUpperCase();
  const rawLabel=asText(row[header.label]);
  if(!sku&&/^(delsumma|summa|totalt|moms|attbetala)$/i.test(normalize(rawLabel||row.find(value=>asText(value)!==''))))continue;
  if(!/^[A-Z0-9][A-Z0-9_.-]{0,39}$/.test(sku))throw new Error('Rad '+line+' har en ogiltig eller saknad artikelkod.');
  const existing=inventory.get(sku);
  const label=existing?.label??rawLabel;
  const unitText=normalize(row[header.unit]);
  const unit=unitText?(Object.hasOwn(units,unitText)?units[unitText]:undefined):existing?.unit;
  if(!label||label.length>100)throw new Error('Rad '+line+' behöver en artikelbenämning på högst 100 tecken.');
  if(!unit)throw new Error('Rad '+line+' behöver en enhet. Använd st, liter, kg eller m.');
  if(existing&&existing.unit!==unit)throw new Error('Rad '+line+' har en annan enhet än lagerartikeln '+sku+'.');
  const quantity=number(row[header.quantity]),unitCost=number(row[header.unitCost]);
  if(!Number.isFinite(quantity)||quantity<=0||quantity>1000000||!withinPrecision(quantity,3))throw new Error('Rad '+line+' behöver ett positivt antal med högst tre decimaler.');
  if(!Number.isFinite(unitCost)||unitCost<0||unitCost>1000000||!withinPrecision(unitCost,4))throw new Error('Rad '+line+' behöver ett inköpspris per enhet exklusive moms med högst fyra decimaler.');
  inventory.set(sku,{sku,label,unit});
  result.push({line,sku,label,unit,quantity,unitCost});
 }
 if(!result.length||result.length>200)throw new Error('Importen behöver innehålla mellan 1 och 200 artikelrader.');
 return result;
}
