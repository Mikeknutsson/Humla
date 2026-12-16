'use client';
import {internalPrintBlock,internalPrintBlocks} from '@/lib/kpi/internal-print-blocks';
import {useEffect,useState} from 'react';
import dynamic from 'next/dynamic';
import type {InternalCenterSummary,InternalSummaryRow} from '@/lib/kpi/internal-center-summary';
import type {InternalEconomyReport} from '@/lib/kpi/internal-economy-pdf';
import type {InternalRow} from '@/lib/kpi/internal-transfers';
import {InternalMaterialRefunds} from './internal-material-refunds';
const PurchaseEvidence=dynamic(()=>import('./internal-purchase-evidence').then(m=>m.InternalPurchaseEvidence),{loading:()=> <p>Laddar inköpsunderlag…</p>});
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK'});
const statusLabel={new:'Nytt underlag',review:'Behöver granskas',changed:'Ändrat efter export',exported:'Exporterat',posted:'Omfört'};
function EvidenceRows({rows,conflict=false}:{rows:Array<InternalRow&Partial<InternalSummaryRow>>;conflict?:boolean}){
 const [page,setPage]=useState(0);
 return <><div className="table-wrap"><table><thead><tr><th>Datum</th><th>Order</th><th>Littra</th><th>Kostnads-KST</th><th>Intäkts-KST</th><th>Belopp</th><th>Rapportgrund</th><th>Exportstatus</th><th>Anmärkning</th></tr></thead><tbody>{rows.slice(page*100,(page+1)*100).map(r=><tr key={r.row_id}><td>{r.occurred_on}</td><td>{r.order}</td><td>{([r.littra,r.project].map(v=>String(v??'').trim()).find(v=>v&&!/^(?:saknar projekt(?:namn)?|projekt(?:namn)? saknas|saknas|okänt projekt|[-–—]+)$/i.test(v))||'—')}</td><td>{r.receiver_center||'Saknas'}</td><td>{r.source_center||'Saknas'}</td><td>{r.amount===null?'Belopp saknas':money.format(r.amount)}</td><td>{conflict?'Motstridigt':r.report_basis==='confirmed'?'Bekräftat':'Preliminärt'}{(r.report_copies??1)>1&&<small>{r.report_copies} importkopior · räknas en gång</small>}</td><td>{statusLabel[r.status]}</td><td>{r.review_reason||'—'}</td></tr>)}</tbody></table></div><div className="actions"><button disabled={page===0} onClick={()=>setPage(n=>n-1)}>Föregående</button><span>Sida {page+1} / {Math.max(1,Math.ceil(rows.length/100))}</span><button disabled={(page+1)*100>=rows.length} onClick={()=>setPage(n=>n+1)}>Nästa</button></div></>;
}
type RevisionOrder={order_number:string;exported_rows:number;posted_rows:number;exported_gross:number;posted_gross:number;current_gross:number;current_rows:number;gross_difference_vs_exported:number;gross_difference_vs_posted:number;reason:string;previous_rows:Array<{date:string;article:string;gross:number;export_id:string;booking_reference:string|null;source_center:string;receiver_center:string}>;current_details:InternalRow[]};
type RevisionReport={revision:{rows:RevisionOrder[];count:number};economy:Pick<InternalEconomyReport,'centers'|'totals'|'generation'>&{pairs:Array<InternalEconomyReport['centers'][number]&{from_center:string}>}};
function RevisionReconciliation({query}:{query:string}){
 const [result,setResult]=useState<RevisionReport|null>(null),[error,setError]=useState(''),[selected,setSelected]=useState<string|null>(null);
 useEffect(()=>{const c=new AbortController();const params=new URLSearchParams(query);params.set('view','revision');
 fetch('/api/kpi/internal-transfers?'+params,{cache:'no-store',signal:c.signal}).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error);if(!c.signal.aborted)setResult(data);}).catch(e=>{if(!c.signal.aborted)setError(String(e.message??e));});return()=>c.abort();},[query]);
 const params=new URLSearchParams(query);params.set('view','revision');params.set('download','revision');
 if(error)return <p role="alert">{error}</p>;
 if(!result)return <p role="status">Hämtar revisions- och prisunderlag…</p>;
 const detail=result.revision.rows.find(r=>r.order_number===selected);
 return <><h4>Debitering och prisjustering – aktuellt periodunderlag</h4><div className="table-wrap"><table><thead><tr><th>Från → till KST</th><th>Debiterat</th><th>Transport</th><th>Material (självkostnad)</th><th>Tipp</th><th>Prisjustering</th><th>Att överföra</th></tr></thead><tbody>{result.economy.pairs.map(c=><tr key={c.from_center+"-"+c.center}><td>{c.from_center} → {c.center}</td><td>{c.debit_amount==null?'Saknas':money.format(c.debit_amount)}</td><td>{money.format(c.transport)}</td><td>{c.material==null?'Saknas':money.format(c.material)}</td><td>{money.format(c.tipp_deponi)}</td><td>{c.discount_amount==null?'Saknas':money.format(c.discount_amount)}</td><td>{c.total==null?<>{money.format(c.priced_amount)}<small>{c.missing_rows} rader utan pris – ej slutligt</small></>:money.format(c.total)}</td></tr>)}</tbody></table></div>
 <h4>Tidigare export och bokföringshistorik</h4><p>Order där en tidigare exporterad rad ersatts visas här. Beloppen i historiken är brutto, inte verifierad självkostnad. Differenser är granskningsunderlag och får inte bokföras automatiskt.</p>
 {!result.revision.count?<p>Inga tidigare exporter berörs i vald period.</p>:<><div className="table-wrap"><table><thead><tr><th>Order</th><th>Senast debiterat</th><th>Tidigare exporterat</th><th>Registrerat bokfört</th><th>Bruttodifferens mot export</th><th>Status</th></tr></thead><tbody>{result.revision.rows.map(r=><tr key={r.order_number}><td><button onClick={()=>setSelected(v=>v===r.order_number?null:r.order_number)}>{r.order_number}</button></td><td>{money.format(r.current_gross)}</td><td>{money.format(r.exported_gross)}</td><td>{r.posted_rows?money.format(r.posted_gross):'Ej registrerat'}</td><td>{money.format(r.gross_difference_vs_exported)}</td><td>Granska före ny omföring</td></tr>)}</tbody></table></div>{detail&&<section><h5>Order {detail.order_number} – tidigare exporter</h5><div className="table-wrap"><table><thead><tr><th>Datum</th><th>Artikel</th><th>Brutto</th><th>KST från → till</th><th>Bokföringsreferens</th></tr></thead><tbody>{detail.previous_rows.map((r,i)=><tr key={i}><td>{r.date}</td><td>{r.article}</td><td>{money.format(r.gross)}</td><td>{r.receiver_center} → {r.source_center}</td><td>{r.booking_reference??'Ej registrerad'}</td></tr>)}</tbody></table></div><h5>Senaste orderversion</h5><EvidenceRows key={detail.order_number} rows={detail.current_details}/></section>}</>}
 <a className="secondary" href={'/api/kpi/internal-transfers?'+params}>Hämta fullständigt revisionsunderlag</a></>;
}
export function InternalTransfers({query}:{query:string;canManage:boolean}){
 const [loaded,setLoaded]=useState<{query:string;report:InternalCenterSummary}|null>(null),[issue,setIssue]=useState<{query:string;message:string}|null>(null),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0),[expanded,setExpanded]=useState<string|null>(null);
 const [purchaseOpen,setPurchaseOpen]=useState(false),[revisionOpen,setRevisionOpen]=useState(false);
 const original=new URLSearchParams(query),params=new URLSearchParams({view:'summary'});
 for(const key of ['from','to','months'])if(original.has(key))params.set(key,original.get(key)!);
 const reportQuery=params.toString();
 const report=loaded?.query===reportQuery?loaded.report:null,error=issue?.query===reportQuery?issue.message:'';
 function setError(message:string){setIssue(message?{query:reportQuery,message}:null);}
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/kpi/internal-transfers?'+reportQuery,{cache:'no-store',signal:controller.signal}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||'Underlaget kunde inte läsas');if(!controller.signal.aborted){setLoaded({query:reportQuery,report:d});setIssue(null);setExpanded(null);}}).catch(e=>{if(!controller.signal.aborted)setIssue({query:reportQuery,message:e instanceof Error?e.message:'Underlaget kunde inte läsas'});});
  return()=>controller.abort();
 },[reportQuery,refresh]);
 async function download(){setBusy(true);setError('');try{
  const p=new URLSearchParams(reportQuery);p.set('download','summary');
  const r=await fetch('/api/kpi/internal-transfers?'+p,{cache:'no-store'});if(!r.ok){const d=await r.json();throw Error(d.error||'Exporten misslyckades');}
  const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=url;a.download='humla-interna-kst-'+p.get('from')+'-'+p.get('to')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch(e){setError(e instanceof Error?e.message:'Exporten misslyckades');}finally{setBusy(false);}}
 async function downloadEconomy(center:string){setBusy(true);setError('');try{
  const p=new URLSearchParams(reportQuery);p.set('download','economy_pdf');p.set('to_center',center);
  const response=await fetch('/api/kpi/internal-transfers?'+p,{cache:'no-store'});
  if(!response.ok){const data=await response.json();throw Error(data.error||'PDF kunde inte skapas');}
  const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=url;a.download=`Internoverforing-${center}-${p.get('from')}-${p.get('to')}.pdf`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch(e){setError(e instanceof Error?e.message:'PDF kunde inte skapas');}finally{setBusy(false);}}
 const selected=report?.transfers.find(t=>`${t.fromCenter}-${t.toCenter}`===expanded);
 const extraRows=expanded==='unassigned'?report?.unassignedItems:expanded==='other'?report?.otherItems:undefined;
 function printHref(block:string){
  const params=new URLSearchParams(reportQuery);
  params.set('download','print_pdf');
  params.set('block',block);
  return '/api/kpi/internal-transfers?'+params;
 }
 const toggle=(key:string)=>setExpanded(v=>v===key?null:key);
 return <section className="panel">
  <div className="panel-head"><div><span className="section-kicker">Överföringar mellan kostnadsställen</span><h2>Interna körningar</h2></div><button className="secondary" disabled={busy||(!report&&!error)} onClick={()=>setRefresh(n=>n+1)}>Uppdatera underlag</button></div>
  <p>Kostnaden visas på projektets kostnadsställe och internintäkten på utförande kostnadsställe. Periodbeloppen omfattar alla orderstatusar.</p>
  <p>Workify-underlag för Elleholms Maskin AB samt intern verkstadsdebitering enligt Utf intäkt i NEXT Resursuppföljning från september 2026. STENA är extern kund. Kompatibla kopior av samma källrad räknas en gång. Motstridiga uppgifter och belopp utan KST-koppling visas i avstämningen. Rapporten utför ingen bokföring.</p>
  {error&&<p role="alert">{error}</p>}{!report&&!error&&<p role="status">Hämtar interna körningar…</p>}
  {report&&<>
   <section aria-label="Underlag till ekonomi"><h3>PDF för internöverföring till ekonomi</h3><p>Material till självkostnadspris, utom matjord som debiteras fullt. Transport till fullt debiteringspris. För T0-150 inklusive transport överförs debiterat belopp efter avdrag för verifierat materialinköp. Tipp/deponi enligt befintlig prisregel. Period-PDF är inte en differensbokning för tidigare exporterade order. Filen visar projekt, orderrader och belopp att överföra. Uppskattade priser markeras. Beloppen skiljer sig därför från periodens ursprungliga internintäkter nedan.</p><div className="actions">{report.transfers.filter(t=>t.fromCenter==='10'&&['20','30'].includes(t.toCenter)).map(t=><button className="primary" key={t.toCenter}disabled={busy||!t.rows.length}onClick={()=>void downloadEconomy(t.toCenter)}>{busy?'Skapar fil…':`PDF till ekonomi - ${t.toName} (${t.toCenter})`}</button>)}</div></section>
   <section aria-label="Utskrift av internöverföringar">
    <h3>Skriv ut internöverföringar</h3>
    <p>PDF för vald period. Första sidan visar en nettoöverföring per par av kostnadsställen. Vid kvittning visas bruttobeloppen på sida 2. Därefter följer projekt och orderrader.</p>
    <div className="actions" style={{flexWrap:'wrap',justifyContent:'flex-start',gap:8}}>
     {report.transfers.some(pair=>pair.rows.length&&internalPrintBlock(pair.fromCenter,pair.toCenter))&&
      <a className="primary" href={printHref('all')} target="_blank" rel="noopener">Skriv ut hela överföringslistan</a>}
     {internalPrintBlocks.map(block=>report.transfers.some(pair=>pair.rows.length&&internalPrintBlock(pair.fromCenter,pair.toCenter)===block.id)
      ? <a key={block.id} className="secondary" href={printHref(block.id)} target="_blank" rel="noopener">{block.title}</a>
      : <button key={block.id} className="secondary" disabled>{block.title}</button>)}
    </div>
   </section>
   {!report.sourceRows&&<p>Inga interna orderrader hittades i perioden.</p>}
   {report.preliminaryTotal!==0&&<p role="status">Periodbeloppen är preliminära till den del som inte är bekräftad för omföring. Granskningsrader är synliga och ingår där KST och belopp kan bestämmas.</p>}
   <div className="table-wrap"><table><thead><tr><th>Överföring</th><th>Från KST – kostnad</th><th>Till KST – intäkt</th><th>Periodbelopp</th><th>Bekräftat för omföring</th><th>Preliminärt</th></tr></thead><tbody>{report.transfers.map(t=><tr key={`${t.fromCenter}-${t.toCenter}`}><td>{t.fromName} → {t.toName}</td><td>{t.fromCenter}</td><td>{t.toCenter}</td><td><button aria-expanded={expanded===`${t.fromCenter}-${t.toCenter}`} onClick={()=>toggle(`${t.fromCenter}-${t.toCenter}`)}><strong>{money.format(t.amount)}</strong></button><small>{t.rows.length} unika rader · visa underlag</small></td><td>{money.format(t.confirmedAmount)}</td><td>{money.format(t.preliminaryAmount)}</td></tr>)}</tbody><tfoot><tr><th colSpan={3}>Sammanlagt</th><td><strong>{money.format(report.total)}</strong></td><td>{money.format(report.confirmedTotal)}</td><td>{money.format(report.preliminaryTotal)}</td></tr></tfoot></table></div>
   {selected&&<section aria-label="Överföringens underlag"><h3>Underlag: {selected.fromName} → {selected.toName}</h3><p>{selected.rows.length} unika rader · {money.format(selected.amount)}. Exportstatusen visas separat och styr inte periodens ekonomiska belopp.</p><EvidenceRows key={expanded} rows={selected.rows}/></section>}
   <section aria-label="Avstämning av hela underlaget"><h3>Avstämning – inget belopp försvinner</h3><p>Importerat brutto innehåller samtliga kopior. Varje läsbart belopp återfinns i en av delarna nedan. Motstridiga källrader visas som brutto och kan innehålla kopior; de har ingen fastställd nettosumma.</p><div className="table-wrap"><table><thead><tr><th>Del av underlaget</th><th>Belopp</th><th>Underlag</th></tr></thead><tbody>
    <tr><td>Visade överföringar</td><td>{money.format(report.total)}</td><td>{report.transfers.map(t=>t.rows.length).join(' + ')} unika rader</td></tr>
    <tr><td>Saknar entydigt kostnadsställe</td><td><button aria-expanded={expanded==='unassigned'} onClick={()=>toggle('unassigned')}>{money.format(report.unassignedAmount)}</button></td><td>{report.unassignedRows} unika rader · visa underlag</td></tr>
    <tr><td>Andra KST-överföringar</td><td><button aria-expanded={expanded==='other'} onClick={()=>toggle('other')}>{money.format(report.otherAmount)}</button></td><td>{report.otherRows} unika rader · visa underlag</td></tr>
    <tr><td>Importkopior – borträknade en gång</td><td>{money.format(report.duplicateAmountRemoved)}</td><td>{report.duplicateRowsRemoved} extra kopior</td></tr>
    <tr><td>Motstridiga källrader – brutto</td><td><button aria-expanded={expanded==='conflict'} onClick={()=>toggle('conflict')}>{money.format(report.conflictRawAmount)}</button></td><td>{report.conflictCount} källnycklar · jämför varianter</td></tr>
   </tbody><tfoot><tr><th>Importerat brutto</th><td>{money.format(report.sourceAmount)}</td><td>{report.sourceRows} importerade rader</td></tr></tfoot></table></div>
    <p role={report.reconciles?'status':'alert'}>{report.reconciles?'Avstämningen stämmer: samtliga läsbara belopp är redovisade.':'Avstämningen har en avvikelse och behöver granskas.'}</p>
    {report.invalidAmountRows>0&&<p role="alert">{report.invalidAmountRows} importerade rader saknar läsbart belopp. Dessa kan inte beloppsavstämmas.</p>}
    {extraRows&&<section><h4>{expanded==='unassigned'?'Underlag utan intäkts-KST':'Övriga överföringars underlag'}</h4><EvidenceRows key={expanded} rows={extraRows}/></section>}
    {expanded==='conflict'&&<section><h4>Motstridiga importer – samtliga varianter</h4><p>Olika belopp, mängder eller andra ekonomiska uppgifter behöver kontrolleras. Ingen variant väljs automatiskt.</p>{report.conflicts.map(c=><section key={c.sourceKey}><h5>Order {c.variants[0]?.order} · {c.variants[0]?.occurred_on}</h5><EvidenceRows rows={c.variants} conflict/></section>)}</section>}
   </section>
   <div className="actions"><button className="secondary" disabled={busy} onClick={()=>void download()}>{busy?'Exporterar…':'Exportera hela avstämningen till CSV (Excel)'}</button><small>Alla delar och granskningsrader följer med. Exporten ändrar ingen status.</small></div>
  </>}
  <details onToggle={e=>setRevisionOpen(e.currentTarget.open)}><summary>Revisionsavstämning, prisjustering och tidigare exporter</summary>{revisionOpen&&<RevisionReconciliation key={reportQuery} query={reportQuery}/>}</details>
  <InternalMaterialRefunds query={reportQuery}/>
  <details onToggle={e=>setPurchaseOpen(e.currentTarget.open)}><summary>Inköpspriser – fortsatt arbete med kvitton och prislistor</summary>{purchaseOpen&&<PurchaseEvidence query={reportQuery}/>}</details>
 </section>;
}
