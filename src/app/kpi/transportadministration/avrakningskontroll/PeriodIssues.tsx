"use client";
import {useMemo,useState} from "react";
import Link from "next/link";
import {settlementPath} from "@/lib/kpi/transport-paths";
import type {PeriodBuckets} from "./PeriodWorkspace";
import styles from "./workspace.module.css";

const categories={
 shortfall:"Workify högre än avräkningen",
 amount:"Övriga beloppsavvikelser",
 match:"Matchning eller underlag saknas",
 conflict:"Osäker fakturakoppling",
} as const;
type Category=keyof typeof categories;
type Issue={key:string;category:Category;date:string;booking:string;registration:string|null;orders:string[];workify:number|null;compared:number|null;difference:number|null;source:string;invoice?:string;bookingId?:string;reviewed:boolean};
const currency=new Intl.NumberFormat("sv-SE",{style:"currency",currency:"SEK"});
const money=(value:number|null)=>value===null?"–":currency.format(value);
const pageSize=20;

function periodIssues(data:PeriodBuckets):Issue[]{
 const issues:Issue[]=[];
 for(const invoice of data.invoices){
  for(const [index,row] of invoice.lines.entries()){
   if(row.status==="matched")continue;
   const difference=row.difference??null;
   const category=row.status==="conflict"?"conflict":row.status==="missing"?"match":
    row.status==="difference"&&difference!==null&&difference>=200?"shortfall":"amount";
   issues.push({key:invoice.id+":"+index,category,date:row.date,booking:row.booking,registration:row.registration,
    orders:row.workify_orders??[],workify:row.workify,compared:row.pdf_amount??null,difference,
    source:invoice.filename,invoice:invoice.id,reviewed:false});
  }
 }
 for(const kind of ["portal","remaining","uncertain"] as const){
  for(const [index,row] of (data.groups?.[kind]?.rows??[]).entries()){
   if(kind!=="uncertain"&&!row.review_reason)continue;
   const compared=kind==="portal"?row.settled:kind==="remaining"?row.history:null;
   const difference=row.workify!==null&&compared!==null?row.workify-compared:null;
   const category=kind==="uncertain"?"conflict":row.review_reason==="underpaid"?"shortfall":
    row.review_reason==="history_difference"?"amount":"match";
   issues.push({key:kind+":"+index,category,date:row.date,booking:row.booking,registration:row.registration,
    orders:row.workify_orders??[],workify:row.workify,compared,difference,
    bookingId:row.id??undefined,source:kind==="portal"?"Stena portal":kind==="remaining"?"Stena Historik":"Fakturakoppling",reviewed:row.review_state==="reviewed"&&row.changed_since_review===false});
  }
 }
 const priority:Category[]=["shortfall","amount","conflict","match"];
 return issues.sort((a,b)=>priority.indexOf(a.category)-priority.indexOf(b.category)
  ||Math.abs(b.difference??0)-Math.abs(a.difference??0)||a.date.localeCompare(b.date)||a.booking?.localeCompare(b.booking??"")||0);
}

export default function PeriodIssues({data,month,query}:{data:PeriodBuckets;month:string;query:string}){
 const issues=useMemo(()=>periodIssues(data),[data]);
 const [category,setCategory]=useState<Category|"all">("all");
 const [showReviewed,setShowReviewed]=useState(false);
 const [pagination,setPagination]=useState({key:"",page:0});
 const [copied,setCopied]=useState<string|null>(null);
 const q=query.trim().toLowerCase();
 const selection=[q,category,showReviewed].join("|");
 const page=pagination.key===selection?pagination.page:0;
 const candidates=issues.filter(r=>(showReviewed||!r.reviewed)&&(!q||[r.booking,r.date,r.registration,r.source,...r.orders].join(" ").toLowerCase().includes(q)));
 const rows=candidates.filter(r=>category==="all"||r.category===category);
 async function copy(order:string){
  try{await navigator.clipboard.writeText(order);setCopied(order);}
  catch{setCopied("");}
 }
 return <section className={styles.issuePanel} aria-labelledby="stena-issues">
  <h2 id="stena-issues">Avvikelser och matchningar att kontrollera</h2>
  <div className={styles.invoiceFilters} role="group" aria-label="Filtrera kontrollpunkter">
   <button className="secondary" type="button" aria-pressed={category==="all"} onClick={()=>setCategory("all")}>Alla <small>{candidates.length}</small></button>
   {(Object.entries(categories) as [Category,string][]).map(([key,label])=><button key={key} className="secondary" type="button" data-control-tone={key} aria-pressed={category===key} onClick={()=>setCategory(key)}>
    {label} <small>{candidates.filter(r=>r.category===key).length}</small>
   </button>)}
  </div>
  <label className={styles.check}><input type="checkbox" checked={showReviewed} onChange={e=>setShowReviewed(e.target.checked)}/> Visa även tidigare hanterade bokningar</label>
  <p className={styles.invoiceHint}>PDF-rader visar kontrollutfallet för fakturaunderlaget. Fakturans arbetsstatus och anteckning finns under Självfakturor.</p>
  {!rows.length?<p>Inga kontrollpunkter i urvalet.</p>:<div className="table-wrap">
   <table className={"data-table "+styles.invoiceTable}><thead><tr><th>Kontroll</th><th>Bokning / fordon</th><th>Workify-order</th><th>Workify</th><th>Underlag</th><th>Differens</th><th></th></tr></thead>
    <tbody>{rows.slice(page*pageSize,(page+1)*pageSize).map(r=>{
     const lookup=r.booking||r.orders[0];
     const href=settlementPath+"?"+new URLSearchParams(r.invoice?{month,tab:"invoices",invoice:r.invoice,booking:r.booking??""}:r.bookingId?{month,tab:"all",focus:r.bookingId}:{month,tab:"all",q:lookup??""});
     return <tr key={r.key}>
      <td><span className={styles.invoiceBadge} data-tone={r.category==="shortfall"?"shortfall":r.category==="match"?"waiting":r.category==="conflict"?"conflict":"review"}>{categories[r.category]}</span>{r.reviewed&&<small> Hanterad</small>}</td>
      <td>{r.booking||"–"} · {r.registration||"–"}<small className={styles.issueSource}>{r.date}</small></td>
      <td>{r.orders.length?r.orders.map(o=><button className={styles.copyOrder} key={o} type="button" onClick={()=>void copy(o)} aria-label={"Kopiera Workify-order "+o}>{o}</button>):"–"}</td>
      <td className={styles.numeric}>{money(r.workify)}</td>
      <td>{money(r.compared)}<small className={styles.issueSource}>{r.source}</small></td>
      <td className={styles.numeric} data-difference={r.difference!==null&&Math.abs(r.difference)>=200} data-shortfall={r.category==="shortfall"}>{money(r.difference)}</td>
      <td>{(r.invoice||r.bookingId||lookup)&&<Link className="secondary" href={href} prefetch={false}>{r.invoice?"Öppna faktura":"Öppna bokning"}</Link>}</td>
     </tr>;
    })}</tbody>
   </table>
  </div>}
  {copied!==null&&<p role="status">{copied?"Workify-order "+copied+" kopierad.":"Ordernumret kunde inte kopieras."}</p>}
  {rows.length>pageSize&&<nav className={styles.pagination} aria-label="Sidor med kontrollpunkter">
   {page>0&&<button type="button" className="secondary" onClick={()=>setPagination({key:selection,page:page-1})}>Föregående</button>}
   <span>{page*pageSize+1}–{Math.min((page+1)*pageSize,rows.length)} av {rows.length}</span>
   {(page+1)*pageSize<rows.length&&<button type="button" className="secondary" onClick={()=>setPagination({key:selection,page:page+1})}>Nästa</button>}
  </nav>}
 </section>;
}
