'use client';
import {useState,useRef} from 'react';

type Sheet={name:string;headers:string[];rows:(string|number)[][];reference:string;amount:string};
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK'});
const display=(cents:number|undefined)=>cents===undefined?'–':money.format(cents/100);
function parseCents(value:string|number|undefined){
 if(typeof value==='number')return Number.isSafeInteger(Math.round(value*100))?Math.round(value*100):null;
 if(typeof value!=='string')return null;
 let text=value.trim().replace(/\s/g,'').replace(/(?:SEK|kr)$/i,'');
 if(text.includes(',')){
  if(!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(text))return null;
  text=text.replaceAll('.','').replace(',','.');
 }
 if(!/^-?\d+(?:\.\d{1,2})?$/.test(text))return null;
 const cents=Math.round(Number(text)*100);
 return Number.isSafeInteger(cents)?cents:null;
}
function totalByReference(sheet:Sheet){
 const totals=new Map<string,number>();
 const invalid:number[]=[];
 for(const [index,row] of sheet.rows.entries()){
  if(row.every(cell=>String(cell).trim()===""))continue;
  const key=String(row[Number(sheet.reference)]??'').trim();
  const amount=parseCents(row[Number(sheet.amount)]);
  const total=(totals.get(key)??0)+(amount??0);
  if(!key||amount===null||!Number.isSafeInteger(total))invalid.push(index+2);
  else totals.set(key,total);
 }
 return {totals,invalid};
}
function ready(s:Sheet|null):s is Sheet{return Boolean(s&&s.reference!==''&&s.amount!==''&&s.reference!==s.amount);}

function FileFields({label,sheet,onChange}:{label:string;sheet:Sheet|null;onChange:(s:Sheet|null)=>void}){
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const request=useRef(0);
 async function read(file:File|undefined){
  const n=++request.current;
  setMessage('');onChange(null);setBusy(Boolean(file));
  if(!file)return;
  try{
   if(file.size>4*1024*1024||! /\.(xlsx|xls|csv)$/i.test(file.name))throw Error('Välj en Excel- eller CSV-fil på högst 4 MB.');
   const xlsx=await import('xlsx');
   const workbook=xlsx.read(await file.arrayBuffer(),{type:'array',raw:true});
   const first=workbook.Sheets[workbook.SheetNames[0]];
   if(!first)throw Error('Filen saknar kalkylblad.');
   const [header,...rows]=xlsx.utils.sheet_to_json<(string|number)[]>(first,{header:1,raw:true,defval:'',blankrows:true});
   if(!header?.length||!rows.length||rows.length>50000)throw Error('Första kalkylbladet behöver en rubrikrad och högst 50 000 datarader.');
   if(n===request.current)onChange({name:file.name,headers:header.map((h,i)=>String(h).trim()||'Kolumn '+(i+1)),rows,reference:'',amount:''});
  }catch(e){if(n===request.current)setMessage(e instanceof Error?e.message:'Filen kunde inte läsas.');}
  finally{if(n===request.current)setBusy(false);}
 }
 return <fieldset><legend>{label}</legend>
  <label>Välj fil<input type="file" accept=".xlsx,.xls,.csv" onChange={e=>void read(e.target.files?.[0])}/></label>
  {busy&&<p role="status">Läser filen…</p>}{message&&<p role="alert">{message}</p>}
  {sheet&&<><p>{sheet.name}</p>
   <label>Gemensam referens<select value={sheet.reference} onChange={e=>onChange({...sheet,reference:e.target.value})}><option value="">Välj kolumn</option>{sheet.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>
   <label>Belopp exkl. moms i SEK<select value={sheet.amount} onChange={e=>onChange({...sheet,amount:e.target.value})}><option value="">Välj kolumn</option>{sheet.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>
  </>}
 </fieldset>;
}

export default function FileComparison({partner}:{partner:string}){
 const [own,setOwn]=useState<Sheet|null>(null);
 const [settled,setSettled]=useState<Sheet|null>(null);
 const [all,setAll]=useState(false);
 const [page,setPage]=useState(0);
 const compare=ready(own)&&ready(settled);
 const x=compare?totalByReference(own):null;
 const y=compare?totalByReference(settled):null;
 const invalid=(x?.invalid.length??0)+(y?.invalid.length??0);
 const rows=x&&y&&!invalid?[...new Set([...x.totals.keys(),...y.totals.keys()])].map(reference=>{
  const own=x.totals.get(reference),settled=y.totals.get(reference);
  const difference=own!==undefined&&settled!==undefined?own-settled:undefined;
  const status=own===undefined?'Saknas i eget underlag':settled===undefined?'Saknas i avräkningen':difference===0?'Stämmer':'Beloppsavvikelse';
  return {reference,own,settled,difference,status};
 }):[];
 const visible=all?rows:rows.filter(r=>r.status!=='Stämmer');
 return <section className="panel">
  <h2>Avstämning av eget underlag mot {partner}</h2>
  <p>Välj filer för samma period och gemensam order- eller leveransreferens. Första kalkylbladet läses lokalt i webbläsaren. Flera rader med samma referens summeras.</p>
  <div className="metrics-grid">
   <FileFields label="Eget underlag" sheet={own} onChange={s=>{setOwn(s);setPage(0);}}/>
   <FileFields label="Avräkning" sheet={settled} onChange={s=>{setSettled(s);setPage(0);}}/>
  </div>
  {invalid>0&&<div role="alert"><p>{invalid} rader saknar referens eller giltigt belopp. Rätta dem innan beloppen jämförs.</p>
   {!!x?.invalid.length&&<p>Eget underlag, rad {x.invalid.slice(0,20).join(', ')}{x.invalid.length>20?' …':''}</p>}
   {!!y?.invalid.length&&<p>Avräkningen, rad {y.invalid.slice(0,20).join(', ')}{y.invalid.length>20?' …':''}</p>}
  </div>}
  {compare&&!invalid&&<>
   <h3>Resultat</h3><p>{rows.filter(r=>r.status!=='Stämmer').length} av {rows.length} referenser behöver kontrolleras.</p>
   <label><input type="checkbox" checked={all} onChange={e=>{setAll(e.target.checked);setPage(0);}}/> Visa även referenser som stämmer</label>
   <div className="table-wrap"><table className="data-table"><thead><tr><th>Referens</th><th>Eget underlag</th><th>Avräkning</th><th>Differens</th><th>Status</th></tr></thead>
    <tbody>{visible.slice(page*50,(page+1)*50).map(r=><tr key={r.reference}><th scope="row">{r.reference}</th><td>{display(r.own)}</td><td>{display(r.settled)}</td><td>{display(r.difference)}</td><td>{r.status}</td></tr>)}</tbody>
   </table></div>
   {page>0&&<button type="button" className="secondary" onClick={()=>setPage(page-1)}>Föregående</button>}
   {(page+1)*50<visible.length&&<button type="button" className="secondary" onClick={()=>setPage(page+1)}>Nästa</button>}
  </>}
 </section>;
}
