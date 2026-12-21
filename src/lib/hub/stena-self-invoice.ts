import {stenaPdfPayoutDate} from './stena-payout-pdf';
type Line={booking:string;date:string;registration:string;transportId:string;amount:number};
const amountPattern=String.raw`-?(?:\d{1,3}(?:[ \u00a0]\d{3})+|\d+)[.,]\d{2}`;
const money=(s:string)=>Math.round(Number(s.replace(/[ \u00a0]/g,'').replace(',','.'))*100);
export function parseStenaSelfInvoice(text:string,invoice:string){
 const normalized=text.replace(/\r/g,'').replace(/\u00a0/g,' ');
 if(!/Självfaktura/i.test(normalized)||!/Stena Recycling AB/i.test(normalized)||!new RegExp('\\b'+invoice+'\\b').test(normalized))throw Error('Dokumentidentiteten kunde inte verifieras.');
 const paymentDate=stenaPdfPayoutDate(normalized);
 if(!paymentDate)throw Error('Entydigt utbetalningsdatum saknas.');
 const lines:Line[]=[];
 let pending:{date:string;registration:string;transportId:string;amount:number}|undefined;
 let headerRegistration='';
 for(const raw of normalized.split('\n')){
  const row=raw.trim();
  if(/^[A-Z]{3}\d{2}[A-Z0-9]$/i.test(row))headerRegistration=row.toUpperCase();
  const head=row.match(/^(\d{2}-\d{2}-\d{2})\s+([A-ZÅÄÖ0-9_-]+)\s+\d{4}\s+/i);
  if(head){
   if(pending)throw Error('Transportrad utan beställningsnummer.');
   const end=row.match(new RegExp('('+amountPattern+')\\s*$'));
   if(!end)throw Error('Transportrad utan entydigt belopp.');
   const transportId=head[2].toUpperCase();
   const registration=/^[A-Z]{3}\d{2}[A-Z0-9]$/.test(transportId)?transportId:headerRegistration;
   if(!registration)throw Error('Verifierbart dragfordon saknas i faktura.');
   pending={date:'20'+head[1],registration,transportId,amount:money(end[1])};
  }
  const ref=row.match(/Trpbestnr\s*:\s*(\d{8})(?!\d)/i);
  if(ref){
   if(!pending)throw Error('Beställningsnummer utan transportrad.');
   lines.push({...pending,booking:ref[1]});pending=undefined;
  }
 }
 if(pending||!lines.length)throw Error('Alla transportrader kunde inte läsas.');
 const totals=normalized.match(new RegExp('Nettobelopp[^\\n]*\\n\\s*('+amountPattern+')','i'));
 if(!totals)throw Error('Nettobeloppet kunde inte läsas.');
 const net=money(totals[1]);
 if(lines.reduce((sum,row)=>sum+row.amount,0)!==net)throw Error('Radsumman avviker från självfakturans nettobelopp.');
 return {paymentDate,netAmount:net/100,lines:lines.map(row=>({...row,amount:row.amount/100}))};
}
