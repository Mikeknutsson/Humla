"use client";
import Link from "next/link";
import {settlementPath} from "@/lib/kpi/transport-paths";
import type {PeriodBuckets} from "./PeriodWorkspace";
import styles from "./workspace.module.css";

const currency=new Intl.NumberFormat("sv-SE",{style:"currency",currency:"SEK"});
const decimal=new Intl.NumberFormat("sv-SE",{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2});
function csvCell(value:string){
 const safe=/^[\s\uFEFF]*[=+\-@]|^[\t\r]/.test(value)?"'"+value:value;
 return '"'+safe.replaceAll('"','""')+'"';
}

export default function StenaExport({data,month}:{data:PeriodBuckets;month:string}){
 const rows=[...(data.groups?.remaining?.rows??[]),...(data.groups?.portal?.rows??[])].filter(row=>row.booking&&row.workify!==null&&row.workify>0&&
  row.status!=="workify_only"&&row.status!=="multiple_bookings"&&row.review_state!=="reviewed");
 const total=rows.reduce((sum,row)=>sum+(row.workify??0),0);
 function download(){
  const header=["Transportdatum","Bokningsnummer","Regnummer","Workify-order","Belopp exkl. moms (SEK)","Fråga"];
  const lines=rows.map(row=>[
   row.date,row.booking,row.registration??"",row.workify_orders?.join(", ")??"",
   decimal.format(row.workify??0),"Vi saknar verifierad avräknings-PDF för körningen. Kan ni skicka avräkningen eller bekräfta status?",
  ]);
  const csv=[header,...lines].map(row=>row.map(csvCell).join(";")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");
  link.href=url;
  link.download=`stena-korning-saknar-avrakning-${month}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <section className={styles.issuePanel} aria-labelledby="stena-export">
  <h2 id="stena-export">Underlag till Stena</h2>
  {!data.report_available?<p>Publicerat Workify-underlag krävs för export.</p>:<>
   <p><strong>{rows.length} bokningsrader · {currency.format(total)}</strong> enligt Workify för {month}.</p>
   <p>Listan tar med körningar som har bokningsnummer och saknar verifierad avräknings-PDF. Godkända och osäkert matchade rader ligger utanför listan. Bankinbetalningar verifieras separat.</p>
   <button type="button" className="secondary" disabled={!rows.length} onClick={download}>Ladda ner CSV till Stena</button>
   {!!rows.length&&<details>
    <summary>Förhandsvisa körningarna</summary>
    <div className="table-wrap"><table className="data-table">
     <thead><tr><th>Transportdatum</th><th>Bokning</th><th>Fordon</th><th>Workify-order</th><th>Belopp exkl. moms</th></tr></thead>
     <tbody>{rows.map((row,index)=><tr key={row.id??index}>
      <td>{row.date}</td><td><Link prefetch={false} href={settlementPath+"?"+new URLSearchParams(row.id?{tab:"all",month,focus:row.id}:{tab:"all",month,q:row.booking})}>{row.booking}</Link></td><td>{row.registration??"–"}</td>
      <td>{row.workify_orders?.join(", ")||"–"}</td><td>{currency.format(row.workify??0)}</td>
     </tr>)}</tbody>
    </table></div>
   </details>}
  </>}
 </section>;
}
