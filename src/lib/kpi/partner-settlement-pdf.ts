import 'pdf-parse/worker';
import {PDFParse} from 'pdf-parse';

type Line={order:string;day:string;registration:string|null;gross:number;net:number;description:string;littera?:string};
const cents=(value:string)=>Math.round(Number(value.replace(/\s/g,'').replace(',','.'))*100);
const moneyPattern='-?\\d(?:[\\d ]*\\d)?,\\d{2}';
const totalPattern=new RegExp('^Totalt:\\s*('+moneyPattern+')\\s+('+moneyPattern+')$');
const provisionPattern=new RegExp('^Provision\\s+('+moneyPattern+')\\s+('+moneyPattern+')$');
const articlePattern=new RegExp('^(.+?)\\s+-?[\\d ]+,\\d{1,3}\\s+[^ ]+\\s+á\\s+('+moneyPattern+')\\s+(?:[\\d,]+%\\s+)?('+moneyPattern+')\\s+\\([^)]*\\)\\s+\\d+%\\s+('+moneyPattern+')$');
const startPattern=/^(\d{5,9})\s+.+?\b(20\d\d-\d\d-\d\d)\b/;
export async function readPartnerSettlementPdf(bytes:Uint8Array){
 const parser=new PDFParse({data:bytes});
 try{
  const {text}=await parser.getText();
  const lines=text.split(/\r?\n/).map(x=>x.replace(/\s+/g,' ').trim());
  const invoice=text.match(/Självfakturanummer:\s*(\d+)/iu)?.[1]??text.match(/Självfaktura (\d+)/iu)?.[1];
  if(!invoice)throw Error('Självfakturanummer saknas.');
  let registration:string|null=null;
  let section:Line[]=[];
  let pending:{order:string;day:string;read:boolean}|null=null;
  const output:Line[]=[];
  let grossTotal=0,netTotal=0;
  let verifiedInvoiceTotal:number|null=null;
  let sectionTotal:number|null=null;
  for(const line of lines){
   if(/^Resurs .+, Inkört$/u.test(line)){
    if(section.length)throw Error('En fordonsgrupp saknar delsumma.');
    registration=line.match(/\(([A-Z]{3}\s?\d{2}[A-Z0-9])\s*\), Inkört$/u)?.[1]?.replace(/\s/g,'')??null;
   }
   const start=line.match(startPattern);
   if(start){
    if(pending&&!pending.read)throw Error('Transportordern '+pending.order+' saknar belopp.');
    pending={order:start[1],day:start[2],read:false};
    continue;
   }
   if(pending&&!pending.read){
    const article=line.match(articlePattern);
    if(article){
     const gross=cents(article[3]);
     section.push({order:pending.order,day:pending.day,registration,gross,net:gross,description:article[1]});
     pending.read=true;
     continue;
    }
   }
   if(pending?.read&&line.startsWith('Littera ')&&section.length){section.at(-1)!.littera=line.slice(8);continue;}
   const sum=line.match(totalPattern);
   if(sum){
    const amount=cents(sum[1]);
    if(section.length){sectionTotal=amount;}
    else verifiedInvoiceTotal=amount;
    continue;
   }
   const provision=line.match(provisionPattern);
   if(provision&&section.length){
    const gross=section.reduce((s,r)=>s+r.gross,0), fee=cents(provision[1]);
    if(sectionTotal!==gross||gross===0&&fee!==0)throw Error('Radsumman stämmer inte mot originalets fordonsdelsumma.');
    let assigned=0;
    for(const [index,row] of section.entries()){
     const share=index===section.length-1?fee-assigned: gross?Math.round(fee*row.gross/gross):0;
     row.net+=share;assigned+=share;
    }
    grossTotal+=gross;netTotal+=gross+fee;output.push(...section);section=[];sectionTotal=null;pending=null;
   }
  }
  if(section.length||!output.length||pending&&!pending.read||netTotal!==verifiedInvoiceTotal)
   throw Error('Avräkningens rader stämmer inte mot nettot exklusive moms.');
  return {invoice,grossTotal,netTotal,lines:output};
 }finally{await parser.destroy();}
}
