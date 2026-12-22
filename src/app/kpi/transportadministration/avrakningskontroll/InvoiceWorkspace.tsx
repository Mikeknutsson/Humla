"use client";
import {useState,useMemo,useEffect,useRef,useCallback} from "react";
import Link from "next/link";
import {settlementPath} from "@/lib/kpi/transport-paths";
import {createClient} from "@/lib/supabase/client";
import PdfRowButton from "../_settlement/pdf-row-button";
import styles from "./workspace.module.css";

type Line={booking:string;date:string;registration:string;amount:number;portal_amount:number|null;workify_amount:number|null;workify_orders:string[]|null;difference:number|null;status:string};
type Invoice={id:string;filename:string;received_at:string;payment_date:string|null;net_amount:number|null;bookings:number;cleared:number;deviations:number;status:string;error:string|null;registrations:string[]|null;booking_numbers:string[]|null;fingerprint:string;revision:number;review_state:string;changed_since_review:boolean;note:string|null;updated_at:string|null;lines:Line[]|null};
const statusLabel:Record<string,string>={complete:"Klar",review:"Avvikelse",waiting:"Inväntar underlag",pending:"Bearbetas"};
const lineLabel:Record<string,string>={complete:"Klar",review:"Beloppsavvikelse",portal_difference:"PDF ≠ portal",waiting:"Matchning saknas"};
const states:Record<string,string>={todo:"Ej påbörjad",in_progress:"Pågår",waiting_reply:"Inväntar svar",reviewed:"Hanterad"};
const fmt=new Intl.NumberFormat("sv-SE",{style:"currency",currency:"SEK"});
const money=(v:number|null)=>v==null?"–":fmt.format(v);
const date=(v:string|null)=>v?v.slice(0,10):"–";
const active=(r:Invoice)=>r.status!=="complete"&&r.review_state!=="reviewed";
const filters=[["review","Att granska"],["progress","Pågår"],["reply","Inväntar svar"],["waiting","Inväntar underlag"],["pending","Bearbetas"],["complete","Klara"],["handled","Hanterade"],["all","Alla"]] as const;
function belongs(r:Invoice,f:string){
 switch(f){
  case "review":return active(r)&&r.status==="review"&&r.review_state==="todo";
  case "progress":return active(r)&&r.review_state==="in_progress";
  case "reply":return active(r)&&r.review_state==="waiting_reply";
  case "waiting":return active(r)&&r.status==="waiting"&&r.review_state==="todo";
  case "pending":return active(r)&&r.status==="pending"&&r.review_state==="todo";
  case "complete":return r.status==="complete";
  case "handled":return r.status!=="complete"&&r.review_state==="reviewed";
  default:return true;
 }
}
export default function InvoiceWorkspace({initial,tenant,initialInvoice,initialBooking}:{initial:Invoice[];tenant:string;initialInvoice?:string;initialBooking?:string}){
 const [rows,setRows]=useState(initial);
 const [filter,setFilter]=useState(initialInvoice?"all":"review");
 const [query,setQuery]=useState("");
 const [page,setPage]=useState(0);
 const [selected,setSelected]=useState<Invoice|null>(null);
 const [loading,setLoading]=useState("");
 const [saving,setSaving]=useState(false);
 const [pdfBusy,setPdfBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [state,setState]=useState("todo");
 const [note,setNote]=useState("");
 const [onlyIssues,setOnlyIssues]=useState(true);
 const [lineQuery,setLineQuery]=useState(initialBooking??"");
 const [refreshing,setRefreshing]=useState(false);
 const detailRef=useRef<HTMLElement>(null);
 const listRef=useRef<HTMLElement>(null);
 useEffect(()=>{if(selected?.id)detailRef.current?.scrollIntoView({block:"start",behavior:"smooth"});},[selected?.id]);
 const counts=useMemo(()=>Object.fromEntries(filters.map(([f])=>[f,rows.filter(r=>belongs(r,f)).length])),[rows]);
 const found=useMemo(()=>rows.filter(r=>belongs(r,filter)&&[r.filename,r.payment_date,r.received_at,...(r.registrations??[]),...(r.booking_numbers??[])].join(" ").toLowerCase().includes(query.trim().toLowerCase())),[rows,filter,query]);
 const pageSize=25;
 const open=useCallback(async (id:string,booking="")=>{
  setLoading(id);setMessage("");setSelected(null);
  try{
   const {data,error}=await createClient().rpc("hub_stena_invoice_workspace",{p_tenant:tenant,p_invoice:id});
   if(error||!data?.[0])throw Error("Fakturan kunde inte hämtas.");
   const r=data[0] as Invoice;
   setSelected(r);setState(r.changed_since_review?"in_progress":r.review_state);setNote(r.changed_since_review?"":r.note??"");setOnlyIssues(!booking&&r.cleared!==r.bookings);setLineQuery(booking);
   setRows(prev=>prev.map(x=>x.id===r.id?{...r,lines:null}:x));
  }catch(e){setMessage(e instanceof Error?e.message:"Fakturan kunde inte hämtas.");}finally{setLoading("");}
 },[tenant]);
 const canOpenInitial=Boolean(initialInvoice&&initial.some(i=>i.id===initialInvoice));
 useEffect(()=>{
  if(!initialInvoice||!canOpenInitial)return;
  let cancelled=false;
  void Promise.resolve().then(()=>{if(!cancelled)void open(initialInvoice,initialBooking);});
  return()=>{cancelled=true;};
 },[initialInvoice,initialBooking,canOpenInitial,open]);
 async function refresh(){
  setRefreshing(true);setMessage("");
  try{
   const {data,error}=await createClient().rpc("hub_stena_invoice_workspace",{p_tenant:tenant});
   if(error||!Array.isArray(data))throw Error("Kunde inte uppdatera fakturorna.");
   setRows(data);setPage(0);
   if(selected)await open(selected.id,lineQuery);
  }catch(e){setMessage(e instanceof Error?e.message:"Kunde inte uppdatera fakturorna.");}finally{setRefreshing(false);}
 }
 async function download(r:Invoice){
  setPdfBusy(true);setMessage("");
  try{
   const {data:{session}}=await createClient().auth.getSession();
   if(!session)throw Error("Logga in igen.");
   const response=await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL+"/functions/v1/gmail-document-import",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token,apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!},body:JSON.stringify({action:"download",id:r.id})});
   const result=await response.json();
   if(!response.ok||!result.url)throw Error("PDF-filen kunde inte öppnas.");
   window.location.assign(result.url);
  }catch(e){setMessage(e instanceof Error?e.message:"PDF-filen kunde inte öppnas.");}finally{setPdfBusy(false);}
 }
 async function save(){
  if(!selected)return;
  setSaving(true);setMessage("");
  try{
   const {error}=await createClient().rpc("hub_save_stena_invoice_review",{p_tenant:tenant,p_invoice:selected.id,p_fingerprint:selected.fingerprint,p_revision:selected.revision,p_state:state,p_note:note.trim()});
   if(error)throw Error(error.code==="40001"?"Underlaget har ändrats. Öppna fakturan igen innan du sparar.":"Anteckningen kunde inte sparas.");
   await open(selected.id,lineQuery);
   setMessage("Uppföljningen är sparad.");
   setPage(0);
  }catch(e){setMessage(e instanceof Error?e.message:"Anteckningen kunde inte sparas.");}finally{setSaving(false);}
 }
 const searchLine=lineQuery.trim().toLowerCase();
 const shown=selected?.lines?.filter(l=>(!onlyIssues||l.status!=="complete")&&
  [l.booking,l.registration,l.date,...(l.workify_orders??[])].join(" ").toLowerCase().includes(searchLine))??[];
 return <>
  <section className={styles.invoiceStats} aria-label="Fakturastatus">
   {[["review","Att granska"],["waiting","Inväntar underlag"],["complete","Klara"],["pending","Bearbetas"]].map(([f,label])=><button type="button" className={styles.stat} data-tone={f} key={f} onClick={()=>{setFilter(f);setPage(0);setSelected(null);}}><span>{label}</span><strong>{counts[f]}</strong></button>)}
  </section>
  <section ref={listRef} className="panel weekly-panel">
   <div className={styles.invoiceToolbar}><h2>Självfakturor</h2><button className="secondary" type="button" onClick={()=>void refresh()} disabled={refreshing||saving||!!loading}>{refreshing?"Uppdaterar…":"Uppdatera"}</button></div>
   <div className={styles.invoiceFilters} aria-label="Filtrera fakturor">{filters.map(([f,label])=><button key={f} type="button" className="secondary" aria-pressed={f===filter} onClick={()=>{setFilter(f);setPage(0);setSelected(null);}}>{label} <small>{counts[f]}</small></button>)}</div>
   <div className={styles.invoiceToolbar}><input type="search" aria-label="Sök fakturor" placeholder="Sök fakturanummer, regnr, bokning eller datum" value={query} onChange={e=>{setQuery(e.target.value);if(e.target.value.trim())setFilter("all");setPage(0);}}/><span>{found.length} fakturor</span></div>
   {message&&!selected&&<p role="status">{message}</p>}
   {!found.length?<p>Inga fakturor i detta urval.</p>:<div className="table-wrap"><table className={"data-table "+styles.invoiceTable}><thead><tr><th>Faktura</th><th>Mottagen</th><th>Betaldatum enligt PDF</th><th>Netto exkl. moms</th><th>Avstämda</th><th>Kontrollstatus</th><th>Uppföljning</th><th></th></tr></thead><tbody>
    {found.slice(page*pageSize,(page+1)*pageSize).map(r=><tr key={r.id} data-selected={selected?.id===r.id}><td><button className="secondary" type="button" onClick={()=>void open(r.id)} disabled={!!loading||saving}>{loading===r.id?"Hämtar…":r.filename.replace(/\.pdf$/i,"")}</button></td><td>{date(r.received_at)}</td><td>{date(r.payment_date)}</td><td className={styles.numeric}>{money(r.net_amount)}</td><td>{r.bookings?r.cleared+" / "+r.bookings:"–"}</td><td><span className={styles.invoiceBadge} data-tone={r.status}>{statusLabel[r.status]??r.status}</span>{r.deviations>0&&<small> {r.deviations} diff.</small>}</td><td>{r.changed_since_review?"Underlag ändrat":r.review_state!=="todo"?states[r.review_state]:"–"}</td><td><button className="secondary" type="button" disabled={pdfBusy} onClick={()=>void download(r)}>PDF</button></td></tr>)}
   </tbody></table></div>}
   <nav className={styles.pagination}>{page>0&&<button type="button" className="secondary" onClick={()=>setPage(page-1)}>Föregående</button>}<span>{found.length? (page*pageSize+1)+"–"+Math.min((page+1)*pageSize,found.length)+" av "+found.length:""}</span>{(page+1)*pageSize<found.length&&<button type="button" className="secondary" onClick={()=>setPage(page+1)}>Nästa</button>}</nav>
  </section>
  {selected&&<section ref={detailRef} className="panel weekly-panel" aria-label="Fakturadetaljer">
   <div className={styles.invoiceToolbar}><h2>Faktura {selected.filename.replace(/\.pdf$/i,"")}</h2><div className={styles.invoiceFilters}><button className="secondary" type="button" disabled={pdfBusy} onClick={()=>void download(selected)}>{pdfBusy?"Hämtar…":"Öppna PDF"}</button><button className="secondary" type="button" onClick={()=>{setSelected(null);listRef.current?.scrollIntoView({block:"start",behavior:"smooth"});}}>Tillbaka till listan</button></div></div>
   <div className={styles.invoiceInfo}><span className={styles.invoiceBadge} data-tone={selected.status}>{statusLabel[selected.status]}</span><strong>{money(selected.net_amount)}</strong><span>Betaldatum: {date(selected.payment_date)}</span><span>{selected.cleared} av {selected.bookings} avstämda</span></div>
   {selected.error&&<p role="alert">{selected.error}</p>}
   {selected.changed_since_review&&<p role="alert">Underlaget har ändrats sedan senaste uppföljningen. Kontrollera på nytt.</p>}
   {selected.changed_since_review&&selected.note&&<p>Tidigare anteckning {selected.note}</p>}
   <div className={styles.invoiceToolbar}><label>Sök i fakturan<input type="search" value={lineQuery} onChange={e=>setLineQuery(e.target.value)} placeholder="Bokning, Workify-order eller regnummer"/></label>{lineQuery&&<button className="secondary" type="button" onClick={()=>setLineQuery("")}>Rensa sökning</button>}</div>
   <label className={styles.check}><input type="checkbox" checked={onlyIssues} onChange={e=>setOnlyIssues(e.target.checked)}/> Visa bara bokningar som inte är klara</label>
   {shown.length?<div className="table-wrap"><table className={"data-table "+styles.invoiceTable}><thead><tr><th>Datum</th><th>Bokning</th><th>Workify-order</th><th>Fordon</th><th>PDF</th><th>Stena portal</th><th>Workify</th><th>Workify − PDF</th><th>Kontroll</th></tr></thead><tbody>{shown.map((l,i)=><tr key={i}><td>{l.date}</td><td><Link href={settlementPath+"?"+new URLSearchParams({tab:"all",month:l.date.slice(0,7),q:l.booking})}>{l.booking}</Link></td><td>{l.workify_orders?.join(", ")||"–"}</td><td>{l.registration}</td><td>{money(l.amount)} <PdfRowButton partner="stena" reference={l.booking} day={l.date} registration={l.registration}
      invoice={selected.filename.match(/^(\d{5,16})\.pdf$/i)?.[1]}/></td><td>{money(l.portal_amount)}</td><td>{money(l.workify_amount)}</td><td className={styles.numeric} data-difference={l.difference!=null&&Math.abs(l.difference)>=200}>{money(l.difference)}</td><td><span className={styles.invoiceBadge} data-tone={l.status}>{lineLabel[l.status]}</span></td></tr>)}</tbody></table></div>:<p>{selected.bookings?"Inga bokningar i urvalet.":"Inga bokningar har kunnat läsas från PDF-filen ännu."}</p>}
   <form className={styles.invoiceReview} onSubmit={e=>{e.preventDefault();void save();}}>
    <h3>Uppföljning</h3><div className={styles.invoiceInfo}><label>Status<select value={state} onChange={e=>setState(e.target.value)}>{Object.entries(states).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label><span>Kontrollstatusen ändras inte manuellt.</span></div>
    <label>Anteckning<textarea value={note} onChange={e=>setNote(e.target.value)} maxLength={1000} required={state==="reviewed"} rows={3} placeholder="Vad behöver följas upp eller vad är åtgärdat?"/></label>
    <div className={styles.invoiceToolbar}><button type="submit" disabled={saving}>{saving?"Sparar…":"Spara uppföljning"}</button>{selected.updated_at&&<small>Senast sparat {date(selected.updated_at)}</small>}</div>
    {message&&<p role="status">{message}</p>}
   </form>
  </section>}
  <p className={styles.invoiceHint}>Klar = samtliga bokningar stämmer mot Stena och Workify med mindre än 200 kr i differens per bokning. Betaldatumet är inte en bekräftelse på att pengarna kommit in.</p>
 </>;
}
