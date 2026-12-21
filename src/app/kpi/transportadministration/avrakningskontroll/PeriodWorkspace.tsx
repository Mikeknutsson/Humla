"use client";
import {useMemo,useState} from "react";
import Link from "next/link";
import {settlementPath as base} from "@/lib/kpi/transport-paths";
import {createClient} from "@/lib/supabase/client";
import styles from "./workspace.module.css";
import PeriodIssues from "./PeriodIssues";
import StenaExport from "./StenaExport";

type Booking={id:string|null;booking:string;date:string;registration:string|null;workify:number|null;workify_orders:string[]|null;settled:number|null;history:number|null;pdf_amount?:number|null;difference?:number|null;status:string;review_reason?:string|null;review_state?:string|null;changed_since_review?:boolean};
type Group={rows:Booking[];row_count:number;workify:number|null;settled:number|null};
type Invoice={id:string;filename:string;received_at:string;payment_date:string|null;net_amount:number|null;line_count:number;issue_count:number;pdf_amount:number|null;workify:number|null;shortfall:number|null;lines:Booking[]};
export type PeriodBuckets={report_available:boolean;period:string;workify_total:number|null;linked_workify:number|null;unallocated_workify:number|null;invoices:Invoice[];groups:Partial<Record<"remaining"|"portal"|"uncertain",Group>>;conflict_lines:number};
const currency=new Intl.NumberFormat("sv-SE",{style:"currency",currency:"SEK",maximumFractionDigits:2});
const money=(n:number|null|undefined)=>n==null?"–":currency.format(n);
const sum=(values:(number|null|undefined)[])=>values.some(v=>v!=null)?values.reduce<number>((s,v)=>s+(v??0),0):null;
const statusLabel:Record<string,string>={matched:"Avstämd",conflict:"Flera möjliga fakturor",missing:"Workify-match saknas",difference:"Beloppsavvikelse",portal_difference:"PDF ≠ portal",workify_only:"Workify-match saknas",multiple_bookings:"Flera bokningsnummer",open:"Inväntar avräkning",portal_only:"Workify-match saknas",missing_amount:"Belopp saknas"};
const orderKey=(r:Booking)=>r.workify_orders?.length?[...new Set(r.workify_orders)].sort().join(" / "):"";
const rowMatch=(r:Booking,q:string)=>[r.booking,r.date,r.registration,orderKey(r)].join(" ").toLowerCase().includes(q);
function orderGroups(rows:Booking[]){
 const result=new Map<string,Booking[]>();
 for(const row of rows){const key=orderKey(row)||"Utan kopplat ordernummer";const list=result.get(key)??[];list.push(row);result.set(key,list);}
 return [...result.entries()].sort(([a],[b])=>a.localeCompare(b,"sv",{numeric:true}));
}
function OrderRows({rows,kind,month}:{rows:Booking[];kind:"invoice"|"portal"|"remaining"|"uncertain";month:string}){
 const groups=orderGroups(rows);
 const evidence=(r:Booking)=>kind==="invoice"?r.pdf_amount:kind==="portal"?r.settled:r.history;
 const evidenceLabel=kind==="invoice"?"Avräkningsfaktura":kind==="portal"?"Avräknat portal":"Stena Historik";
 const diff=(r:Booking)=>r.workify!=null&&evidence(r)!=null?r.workify-evidence(r)!:null;
 return <div className={styles.orderList}>
  <div className={styles.orderHeader}><span>Workify-order</span><span>Bokningar</span><span>Workify</span><span>{evidenceLabel}</span><span>{kind==="remaining"||kind==="uncertain"?"Kontroll":"Differens"}</span></div>
  {groups.map(([order,group])=>{
   const differences=group.map(diff),unmatched=group.some(r=>r.workify==null||evidence(r)==null);
   const issues=kind==="invoice"?group.some(r=>r.status!=="matched"):group.some(r=>r.review_reason||r.status==="workify_only"||r.status==="multiple_bookings");
   return <details className={styles.orderRow} key={order}>
    <summary className={styles.orderHeader}><strong>{order}</strong><span>{group.length}</span><span>{money(sum(group.map(r=>r.workify)))}</span><span>{money(sum(group.map(evidence)))}</span><span data-issue={issues||unmatched}>{kind==="uncertain"?"Kontrollera":kind==="remaining"?(issues?"Kontrollera":"Inväntar"):unmatched?"Delvis matchat":money(sum(differences))}</span></summary>
    <div className="table-wrap"><table className="data-table"><thead><tr><th>Datum</th><th>Bokning</th><th>Fordon</th><th>Workify</th><th>{evidenceLabel}</th><th>Differens</th><th>Kontroll</th></tr></thead><tbody>
     {group.map((r,i)=><tr key={(r.id??"pdf")+":"+i}><td>{r.date}</td><td>{r.id||r.booking?<Link href={base+"?"+new URLSearchParams(r.id?{tab:"all",month,focus:r.id}:{tab:"all",month,q:r.booking})}>{r.booking||"Öppna Workify-rad"}</Link>:"–"}</td><td>{r.registration??"–"}</td><td>{money(r.workify)}</td><td>{money(evidence(r))}</td><td>{money(diff(r))}</td><td>{kind==="remaining"&&r.status==="matched"?"Inväntar":statusLabel[r.status]??r.status}</td></tr>)}
    </tbody></table></div>
   </details>;
  })}
  {!groups.length&&<p>Inga order i urvalet.</p>}
 </div>;
}
export default function PeriodWorkspace({data,month}:{data:PeriodBuckets;month:string}){
 const [query,setQuery]=useState("");
 const [onlyIssues,setOnlyIssues]=useState(false);
 const [busy,setBusy]=useState("");
 const [message,setMessage]=useState("");
 const q=query.trim().toLowerCase();
 const groups=data.groups??{};
 const remaining=groups.remaining;
 const portal=groups.portal;
 const uncertain=groups.uncertain;
 const periodInvoiceWorkify=data.linked_workify??0;
 const settledWorkify=periodInvoiceWorkify+(portal?.workify??0);
 const left=(remaining?.workify??0)+(uncertain?.workify??0);
 const underpaid=(data.invoices.reduce((s,i)=>s+(i.shortfall??0),0))+(portal?.rows.reduce((s,r)=>s+(r.workify!=null&&r.settled!=null&&r.workify-r.settled>=200?r.workify-r.settled:0),0)??0);
 const invoiceList=useMemo(()=>data.invoices.filter(i=>(!onlyIssues||i.issue_count>0)&&(!q||i.filename.toLowerCase().includes(q)||i.lines.some(r=>rowMatch(r,q)))),[data.invoices,q,onlyIssues]);
 const monthTitle=new Intl.DateTimeFormat("sv-SE",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(month+"-01"));
 async function download(id:string){
  setBusy(id);setMessage("");
  try{
   const {data:{session}}=await createClient().auth.getSession();
   if(!session)throw Error("Logga in igen.");
   const response=await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL+"/functions/v1/gmail-document-import",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token,apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!},body:JSON.stringify({action:"download",id})});
   const result=await response.json();if(!response.ok||!result.url)throw Error("PDF-filen kunde inte öppnas.");window.location.assign(result.url);
  }catch(e){setMessage(e instanceof Error?e.message:"PDF-filen kunde inte öppnas.");}finally{setBusy("");}
 }
 const filtered=(g:Group|undefined)=>g?.rows.filter(r=>!q||rowMatch(r,q))??[];
 const count=(g:Group|undefined)=>g?orderGroups(g.rows).length:0;
 return <div className={styles.periodWorkspace}>
  {!data.report_available&&<p role="alert">Workify-underlaget är inte publicerat. Perioden kan inte avstämmas.</p>}
  <section className={styles.periodSummary} aria-label="Periodens Workify-belopp">
   <div><span>Utfört enligt Workify</span><strong>{money(data.workify_total)}</strong><small>{monthTitle}</small></div>
   <div data-tone="complete"><span>Kopplat till avräkning</span><strong>{money(settledWorkify)}</strong><small>PDF {money(periodInvoiceWorkify)} · portal {money(portal?.workify??0)}</small></div>
   <div data-tone="waiting"><span>Kvar utan verifierad avräkning</span><strong>{money(left)}</strong><small>Enligt Workify · inklusive osäkra kopplingar</small></div>
  </section>
  {underpaid>0&&<div className={styles.shortfallBanner}><strong>{money(underpaid)}</strong> i verifierade beloppsavvikelser till vår nackdel på redan avräknade bokningar (från 200 kr per bokning).</div>}
  <div className={styles.bucketSearch}><input type="search" aria-label="Sök i periodens avräkningar och order" placeholder="Sök order, bokning, fordon eller faktura…" value={query} onChange={e=>setQuery(e.target.value)}/><Link className="secondary" href={base+"?"+new URLSearchParams({tab:"invoices",month})}>Alla inkomna PDF:er</Link></div>
  {message&&<p role="alert">{message}</p>}
  <StenaExport data={data} month={month}/>
  <PeriodIssues data={data} month={month} query={query}/>
  <section className={styles.bucketSection}>
   <h2>Kvar att avräkna <small> · {remaining?.row_count??0} bokningsrader</small></h2>
   <details className={styles.bucket} data-tone="waiting" open={q?true:undefined}>
    <summary><div><strong>Inget avräkningsunderlag ännu</strong><small>{count(remaining)} ordergrupper · {remaining?.row_count??0} rader</small></div><strong>{money(remaining?.workify??0)}</strong></summary>
    <OrderRows rows={filtered(remaining)} kind="remaining" month={month}/>
   </details>
   {!!uncertain?.row_count&&<details className={styles.bucket} data-tone="review" open={q?true:undefined}><summary><div><strong>Osäker fakturakoppling – kontrollera</strong><small>{uncertain.row_count} rader · inte fördelade till PDF</small></div><strong>{money(uncertain.workify)}</strong></summary><OrderRows rows={filtered(uncertain)} kind="uncertain" month={month}/></details>}
  </section>
  <section className={styles.bucketSection}>
   <div className={styles.invoiceToolbar}><h2>Inkomna avräkningsfakturor <small> · {data.invoices.length}</small></h2><label className={styles.check}><input type="checkbox" checked={onlyIssues} onChange={e=>setOnlyIssues(e.target.checked)}/> Bara med avvikelser</label></div>
   {invoiceList.map(i=>{
    const lines=q&&!i.filename.toLowerCase().includes(q)?i.lines.filter(r=>rowMatch(r,q)):i.lines;
    const orderCount=orderGroups(i.lines).length;
    return <details className={styles.bucket} key={i.id} data-tone={i.issue_count?"review":"complete"} open={q?true:undefined}>
     <summary><div><strong>Avräkning {i.filename.replace(/\.pdf$/i,"")}</strong><small>{orderCount} ordergrupper · {i.line_count} bokningar · mottagen {i.received_at.slice(0,10)}</small></div><span className={styles.bucketDate}>{i.payment_date?"Betaldatum "+i.payment_date:"Betaldatum saknas"}</span><span className={styles.invoiceBadge} data-tone={i.issue_count?"review":"complete"}>{i.issue_count?i.issue_count+" att kontrollera":"Periodrader stämmer"}</span><div className={styles.bucketAmount}><strong>{money(i.pdf_amount)}</strong><small>Periodens PDF-belopp</small></div></summary>
     <div className={styles.bucketActions}><span>Fakturans hela netto: <strong>{money(i.net_amount)}</strong></span><span>Workify i perioden: <strong>{money(i.workify)}</strong></span>{i.shortfall!=null&&i.shortfall>0&&<span className={styles.bucketIssue}>Avvikelse till vår nackdel: <strong>{money(i.shortfall)}</strong></span>}<button type="button" className="secondary" disabled={!!busy} onClick={()=>void download(i.id)}>{busy===i.id?"Hämtar…":"Öppna PDF"}</button><Link className="secondary" href={base+"?"+new URLSearchParams({tab:"invoices",month,invoice:i.id})}>Hantera avräkning</Link></div>
     <OrderRows rows={lines} kind="invoice" month={month}/>
    </details>;
   })}
   {!invoiceList.length&&<p>Inga avräkningsfakturor i urvalet.</p>}
  </section>
  {!!portal?.row_count&&<section className={styles.bucketSection}>
   <h2>Avräknat via Stena – PDF saknas</h2>
   <details className={styles.bucket} data-tone="neutral" open={q?true:undefined}><summary><div><strong>Avräknat i portalen, inväntar fakturakoppling</strong><small>{count(portal)} ordergrupper · {portal.row_count} bokningsrader</small></div><div className={styles.bucketAmount}><strong>{money(portal.settled)}</strong><small>Stenas avräkningsbelopp</small></div></summary><OrderRows rows={filtered(portal)} kind="portal" month={month}/></details>
  </section>}
  <p className={styles.invoiceHint}>Perioden avser transportdatum. Varje verifierad bokningsrad tillhör högst ett fakturablock. En Workify-order kan delas mellan olika avräkningar. Avräknat betyder inte bankverifierad betalning; endast tillhörighet till avräkningsunderlag visas.</p>
 </div>;
}
