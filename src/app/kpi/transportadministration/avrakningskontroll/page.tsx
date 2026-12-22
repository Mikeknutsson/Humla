import {Suspense} from "react";
import Link from "next/link";
import {isStenaAttachment, transportWorkspaceAccess} from '@/lib/hub/transport-workspace-access';
import {redirect} from "next/navigation";
import {KpiDetailShell} from "@/app/_components/kpi-detail-shell";
import {settlementPath as base} from "@/lib/kpi/transport-paths";
import {createClient} from "@/lib/supabase/server";
import {stenaPaymentDate} from "@/lib/hub/payment-evidence-model";
import MailAttachments from "./MailAttachments";
import InvoiceWorkspace from "./InvoiceWorkspace";
import PeriodWorkspace, {type PeriodBuckets} from "./PeriodWorkspace";
import ReviewEditor from "./ReviewEditor";
import WeeklyWorkify from "../_settlement/weekly-workify";
import {stenaWeeklyData} from "../_settlement/stena-weekly-data";
import {StenaImport} from "@/app/_components/stena-import";
import {reviewLabels} from "./review";
import styles from "./workspace.module.css";
import type {RowReview} from "./review";

export const dynamic = "force-dynamic";

const tabs = {weekly:"Vecka för vecka",period:"Periodöversikt",invoices:"Självfakturor",queue:"Workify-avvikelser", all:"Alla bokningar", imports:"Underlag & import"} as const;
type ImportFile = {entry_id:string;file_name:string;kind:string;status:string;imported_at:string;period_start:string|null;period_end:string|null;row_count:number;review_rows:number};
const dateTime = new Intl.DateTimeFormat("sv-SE",{dateStyle:"short",timeZone:"Europe/Stockholm"});
const amounts = new Intl.NumberFormat("sv-SE", {style: "currency", currency: "SEK"});
const money = (value: number | null) => value === null ? "–" : amounts.format(value);

const queueLabels = {
 history_difference: "Belopp lägre i Stena Historik",
 missing_history_amount: "Belopp saknas i Stena Historik",
 needs_match: "Behöver matchas mot avräkning",
 underpaid: "Portalbelopp lägre än Workify",
};

const statuses = {
 difference: "Beloppsavvikelse",
 matched: "Matchad i Stena portal",
 missing_amount: "Ofullständigt belopp",
 multiple_bookings: "Workify-rad gäller flera bokningar",
 open: "Inväntar avräkning",
 portal_only: "Saknar entydig Workify-match",
 workify_only: "Workify-rad utan entydig match",
};

type Comparison = RowReview & {
 id: string;
 booking: string;
 date: string;
 registration: string | null;
 workify: number | null;
 workify_orders?: string[];
 history: number | null;
 settled: number | null;
 history_file: string | null;
 settled_file: string | null;
 settlement_difference: number | null;
 workify_difference: number | null;
 status: keyof typeof statuses;
 shortfall?: number|null;
 history_shortfall?: number|null;
 awaiting_settlement?: boolean;
 review_reason?: keyof typeof queueLabels|null;
 match_method?: "booking" | "registration_date_amount" | null;
};

const coverageLabels = {
 matched_settled: "Workify matchat mot Stena portal",
 matched_history: "Workify matchat mot Historik, inväntar avräkning",
 workify_only: "Workify utan belopp i Stenas underlag",
 settled_only: "Portalrader utan Workify-match",
 history_other: "Övriga rader i Stena Historik",
};

type Report = {
 coverage?: Partial<Record<keyof typeof coverageLabels,{rows:number;workify:number|null;history:number|null;settled:number|null}>>;
 report_available: boolean;
 totals: {rows: number; review_rows: number; review_amount?: number|null; awaiting_rows?: number; awaiting_amount?: number|null; settled_only_rows?: number; settled_only_amount?: number|null; reviewed_rows: number; fallback_rows?: number; workify: number | null; history: number | null; settled: number | null};
 rows: Comparison[];
 filtered_count: number;
 settled_only_vehicles?: {registration:string|null;bookings:number;amount:number}[];
};

export default async function Page({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
 const params = await searchParams;
 const currentMonth = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit",
 }).format(new Date());
 const month = typeof params.month === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(params.month)
  ? params.month : currentMonth;
 const search = typeof params.q === "string" ? params.q.trim().slice(0,100) : "";
 const requestedPage = Number(typeof params.page === "string" ? params.page : "0");
 const page = Number.isInteger(requestedPage) && requestedPage >= 0 && requestedPage <= 1000 ? requestedPage : 0;
 const tab = params.tab === "weekly" || params.tab === "period" || params.tab === "all" || params.tab === "imports" || params.tab === "queue" || params.tab === "invoices" ? params.tab : params.review === "0" ? "all" : params.review === "1" ? "queue" : "weekly";
 const isInvoice = tab === "invoices";
 const isPeriod = tab === "period";
 const isWeekly = tab === "weekly";
 const initialInvoice=typeof params.invoice==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.invoice)?params.invoice:undefined;
 const focus=tab==="all"&&typeof params.focus==="string"?params.focus.slice(0,200):undefined;
 const initialBooking=typeof params.booking==="string"?params.booking.trim().slice(0,100):"";
 const review = tab === "queue";
 const isImport = tab === "imports";

 const db = await createClient();
 const {data: {user}} = await db.auth.getUser();
 if (!user) redirect("/kpi/login");
 const {data: member} = await db.from("hub_tenant_members").select("tenant_id,role")
  .eq("user_id", user.id).eq("status", "active").maybeSingle();
 if (!member) return <section className="section"><h1>Avräkningskontroll</h1><p>Aktiv arbetsyta saknas.</p></section>;

 const [{data: allowed, error: permissionError}, transportOnly] = await Promise.all([
  db.rpc("hub_can_manage_transport", {p_tenant_id: member.tenant_id}),
  transportWorkspaceAccess(db, member.tenant_id),
 ]);
 if (!allowed) return <section className="section"><h1>Avräkningskontroll</h1>
  <p>{permissionError ? "Behörigheten kunde inte kontrolleras." : "Behörighet saknas för avräkningskontrollen."}</p></section>;

 const [summary, imports, mail] = await Promise.all([
  isImport || isInvoice || isPeriod || isWeekly ? null : db.rpc("hub_stena_settlement_workspace_search", {
   p_tenant: member.tenant_id, p_month: month + "-01", p_page: page, p_only_review: review, p_search: search, p_exact_id: focus,
  }),
  isImport ? db.rpc("hub_kpi_import_history",{t:member.tenant_id,p_kind:"stena",p_page:0}) : null,
  isImport && (member.role === "owner" || transportOnly) ? db.from("hub_gmail_attachments").select("id,filename,sender,subject,received_at,document_id")
   .eq("tenant_id", member.tenant_id).eq("status", "stored")
   .or("filename.ilike.%.pdf,filename.ilike.%.xlsx,filename.ilike.%.xls")
   .order("received_at", {ascending: false}).order("id").limit(500) : null,
 ]);
 const report = summary?.data as Report | null;
 const importFiles = (imports?.data?.imports ?? []) as ImportFile[];
 const pageUrl = (index: number) => base + "?" + new URLSearchParams({
  month, page: String(index), tab, q:search,
 });

 return <KpiDetailShell query="" title="Avräkningskontroll"
  breadcrumb="Humla Dashboard / Transportadministration">
  <div className="content">
   <section className="overview-hero">
    <div><h2>Stena Recycling AB</h2><p>{isWeekly ? "Avcheckning per leveransvecka" : isPeriod ? "Avräkningsfakturor och kvarvarande order per leveransmånad" : isInvoice ? "Självfakturor från mejlen · Belopp exklusive moms" : <>Beräknat betalningsdatum <strong>{stenaPaymentDate(month + "-01")}</strong> · Belopp exklusive moms</>}</p></div>
   </section>
   <nav className={styles.tabs} aria-label="Avräkningskontroll">
    {Object.entries(tabs).map(([key,label]) => <Link key={key} prefetch={false} aria-current={tab===key?"page":undefined}
     className="secondary" href={base+"?"+new URLSearchParams({month,tab:key})}>{label}{key==="queue"&&report ? ` (${report.totals.review_rows})` : ""}</Link>)}
   </nav>
   {!isImport && !isInvoice && <section className={`period-bar ${styles.filters}`} aria-label="Leveransperiod">
    <form method="get" action={base} className="period-form">
     <input type="hidden" name="tab" value={tab}/>
     <label>Leveransmånad<input type="month" name="month" min="2000-01" max="2099-12" defaultValue={month} required/></label>
     {!isPeriod&&!isWeekly&&<label>Sök bokning, fordon eller Workify-order<input type="search" name="q" defaultValue={search} maxLength={100} placeholder="Sök hela månaden"/></label>}
     <button type="submit">Visa</button>
    </form>
    {!transportOnly && <Link className="secondary" href="/kpi/betalningsprognos">Betalningsprognos</Link>}
   </section>}
   {isWeekly && <Suspense key={'weekly-'+month} fallback={<p role="status">Hämtar veckokontrollen…</p>}>
    <StenaWeeklyPanel db={db} tenant={member.tenant_id} month={month}/>
   </Suspense>}
   {isPeriod && <Suspense key={'period-'+month} fallback={<p role="status">Hämtar periodöversikten…</p>}>
    <StenaPeriodPanel db={db} tenant={member.tenant_id} month={month}/>
   </Suspense>}
   {isInvoice && <Suspense fallback={<p role="status">Hämtar självfakturorna…</p>}>
    <StenaInvoicePanel db={db} tenant={member.tenant_id} initialInvoice={initialInvoice} initialBooking={initialBooking}/>
   </Suspense>}
   {summary?.error && <p role="alert">Underlaget kunde inte hämtas. Försök igen.</p>}
   {report && <>
    {report.report_available ? <p>Workify följer den senast publicerade KPI-beräkningen. Nya Excelunderlag visas så snart de har importerats.</p> :
     <p>En publicerad KPI-beräkning behövs för att visa Workify-beloppen.</p>}
    <section className="metrics-grid" aria-label="Belopp och kontrollrader">
     <article className="metric-card"><span>Workify</span><strong>{money(report.totals.workify)}</strong></article>
     <article className="metric-card"><span>Stena Historik</span><strong>{money(report.totals.history)}</strong></article>
     <article className="metric-card"><span>Stena portal</span><strong>{money(report.totals.settled)}</strong></article>
     <article className="metric-card"><span>Att följa upp</span><strong>{report.totals.review_rows}</strong>{report.totals.review_amount!=null&&<small>{money(report.totals.review_amount)} avräknad beloppsskillnad</small>}</article>
    </section>
    {report.coverage&&<details className="panel weekly-panel">
     <summary><strong>Så hänger beloppen ihop</strong></summary>
     <p>Kolumnerna har olika täckning. Första raden jämför bara transporter med belopp i både Workify och avräkningen.</p>
     <div className="table-wrap"><table className="data-table">
      <thead><tr><th>Underlag</th><th>Rader</th><th>Workify</th><th>Historik</th><th>Stena portal</th></tr></thead>
      <tbody>{(Object.keys(coverageLabels) as (keyof typeof coverageLabels)[]).map(key=>{
       const group=report.coverage?.[key];
       return group&&<tr key={key}><td>{coverageLabels[key]}</td><td>{group.rows}</td><td>{money(group.workify)}</td><td>{money(group.history)}</td><td>{money(group.settled)}</td></tr>;
      })}</tbody>
     </table></div>
    </details>}
   </>}
  {report && <section className="panel weekly-panel">
   <h2>{review ? "Workify att följa upp" : "Alla bokningar"} {search && <small> · {report.filtered_count} träffar</small>}</h2>
   {focus&&<p><Link className="secondary" prefetch={false} href={base+"?"+new URLSearchParams({month,tab:"all"})}>Visa alla bokningar i perioden</Link></p>}
   {review&&<p>Beloppsskillnader från 200 kr visas först. Därefter kommer Workify-rader som behöver matchas eller saknar belopp i Historik.</p>}
   {report.rows.length ? <div className={styles.rows}>{report.rows.map(row => <details key={row.id} open={focus===row.id||Boolean(search&&report.rows.length===1)||undefined} className={styles.row} data-status={row.awaiting_settlement ? "open" : row.review_reason??row.status}>
    <summary>
     <strong>{row.registration || "Regnummer saknas"}</strong><time dateTime={row.date}>{row.date}</time>
     <span>{row.booking || "Bokningsnummer saknas"}</span>{!!row.workify_orders?.length&&<span>Workify {row.workify_orders.join(", ")}</span>}<span className={styles.status}>{row.awaiting_settlement ? "Finns i Historik · inväntar avräkningsunderlag" : row.review_reason ? queueLabels[row.review_reason] : statuses[row.status]}</span>
     <span>{row.changed_since_review ? "Underlag ändrat" : row.revision>0 ? reviewLabels[row.review_state] : ""}</span>
     <strong className={styles.amount}>{review
      ? row.review_reason==="underpaid" ? `${money(row.shortfall??null)} avräknad skillnad`
       : row.review_reason==="history_difference" ? `${money(row.history_shortfall??null)} skillnad mot Historik`
       : `${money(row.workify)} i Workify`
      : row.workify_difference==null ? money(row.settled??row.history??row.workify) : `${money(row.workify_difference)} diff`}</strong>
    </summary>
    <div className={styles.details}>
     <dl className={styles.values}>
      <div><dt>Workify</dt><dd>{money(row.workify)}</dd></div>
      {row.workify!==null&&<div><dt>Ordernummer i Workify</dt><dd>{row.workify_orders?.join(", ")||"Saknas i underlaget"}</dd></div>}
      <div><dt>Stena Historik</dt><dd>{money(row.history)}{row.history_file&&<small>{row.history_file}</small>}</dd></div>
      <div><dt>Stena portal</dt><dd>{money(row.settled)}{row.settled_file&&<small>{row.settled_file}</small>}</dd></div>
      <div><dt>Portalbelopp minus Historik</dt><dd>{money(row.settlement_difference)}</dd></div>
      <div><dt>Workify minus valt Stenabelopp</dt><dd>{money(row.workify_difference)}</dd></div>
      {row.match_method&&<div><dt>Matchning</dt><dd>{row.match_method==="booking"?"Bokningsnummer":"Regnummer, dag och belopp"}</dd></div>}
     </dl>
     {row.fingerprint&&<ReviewEditor key={row.revision + row.fingerprint} row={row} month={month} page={page} review={review} embedded/>}
    </div>
   </details>)}</div> : <p>{report.filtered_count && page>0 ? "Sidan är tom. Gå till föregående sida." : search ? "Inga bokningar matchar sökningen." : review ? "Inga öppna avvikelser för perioden." : "Inga bokningar för perioden."}</p>}
   <nav className={styles.pagination} aria-label="Kontrollrader">
    {page > 0 && <Link className="secondary" href={pageUrl(page - 1)}>← Föregående</Link>}
    <span>{report.rows.length ? `${page*80+1}–${page*80+report.rows.length} av ${report.filtered_count}` : null}</span>
    {(page + 1) * 80 < report.filtered_count && page < 1000 && <Link className="secondary" href={pageUrl(page + 1)}>Nästa →</Link>}
   </nav>
  </section>}
  {report?.report_available && !!report.totals.awaiting_rows && <details className="panel weekly-panel">
   <summary><strong>Inväntar avräkningsunderlag</strong> · {report.totals.awaiting_rows} rader · {money(report.totals.awaiting_amount??null)} i Workify</summary>
   <p>Transporterna finns i Stena Historik och skillnaden understiger 200 kr eller är till vår fördel. När avräkningen kommer kontrolleras beloppet. Raderna går att öppna under <Link href={base+"?"+new URLSearchParams({month,tab:"all"})}>Alla bokningar</Link>.</p>
  </details>}
  {report?.report_available && !!report.totals.settled_only_rows && <details className="panel weekly-panel">
   <summary><strong>Portalrader utan Workify-match</strong> · {report.totals.settled_only_rows} bokningar · {money(report.totals.settled_only_amount??null)}</summary>
   <div className="table-wrap"><table className="data-table">
    <thead><tr><th>Regnummer</th><th>Bokningar</th><th>Stena portal</th></tr></thead>
    <tbody>{report.settled_only_vehicles?.map(vehicle=><tr key={vehicle.registration??"missing"}>
     <td>{vehicle.registration||"Regnummer saknas"}</td><td>{vehicle.bookings}</td><td>{money(vehicle.amount)}</td>
    </tr>)}</tbody>
   </table></div>
  </details>}
  {isImport && <>
   <StenaImport refreshOnImport/>
   <section className="panel weekly-panel">
    <h2>Importerade Stena-filer</h2>
    {imports?.error ? <p role="alert">Importhistoriken kunde inte hämtas.</p> : !importFiles.length ? <p>Inga Stena-filer har importerats.</p> :
    <div className="table-wrap"><table className="data-table">
     <thead><tr><th>Fil</th><th>Importtyp</th><th>Importerad</th><th>Transportdatum</th><th>Rader</th><th>Kontroll</th></tr></thead>
     <tbody>{importFiles.map(file=><tr key={file.entry_id}>
      <td>{file.file_name}</td><td>{file.kind==="stena_settled"?"Avräknade transporter":"Historik"}</td>
      <td>{dateTime.format(new Date(file.imported_at))}</td><td>{file.period_start ?? "–"} – {file.period_end ?? "–"}</td><td>{file.row_count}</td>
      <td>{file.status==="incomplete"?"Ofullständig":file.kind==="stena_history"&&/^avräknade/i.test(file.file_name)?"Kontrollera importtyp":file.review_rows ? `${file.review_rows} saknar belopp` : "Klar"}</td>
     </tr>)}</tbody>
    </table></div>}
    {!transportOnly && <Link className="secondary" href="/kpi/importhistorik">Öppna fullständig importhistorik</Link>}
   </section>
   {mail && (mail.error ? <p role="alert">Mejlbilagorna kunde inte hämtas.</p> : <MailAttachments files={(mail.data ?? []).filter(file => !transportOnly || isStenaAttachment(file))} restricted={transportOnly}/>)}
   {member.role === "owner" && <p><Link href="/integrationer/dokument-ovrigt/gmail">Öppna dokumentinkorgen</Link></p>}
  </>}
  </div>
 </KpiDetailShell>;
}

type SettlementPageClient = Awaited<ReturnType<typeof createClient>>;

async function StenaWeeklyPanel({db,tenant,month}:{db:SettlementPageClient;tenant:string;month:string}) {
 const data=await stenaWeeklyData(db,tenant,month);
 return <WeeklyWorkify partner="stena" data={data}/>;
}

async function StenaPeriodPanel({db,tenant,month}:{db:SettlementPageClient;tenant:string;month:string}) {
 const result=await db.rpc('hub_stena_period_buckets',{p_tenant:tenant,p_month:month+'-01'});
 if(result.error||!result.data)return <p role="alert">Periodöversikten kunde inte hämtas. Ladda om sidan.</p>;
 return <PeriodWorkspace data={result.data as PeriodBuckets} month={month}/>;
}

async function StenaInvoicePanel({db,tenant,initialInvoice,initialBooking}:{db:SettlementPageClient;tenant:string;initialInvoice?:string;initialBooking:string}) {
 const result=await db.rpc('hub_stena_invoice_workspace',{p_tenant:tenant});
 if(result.error)return <p role="alert">Självfakturorna kunde inte hämtas. Ladda om sidan.</p>;
 return <InvoiceWorkspace initial={result.data??[]} tenant={tenant} initialInvoice={initialInvoice} initialBooking={initialBooking}/>;
}
