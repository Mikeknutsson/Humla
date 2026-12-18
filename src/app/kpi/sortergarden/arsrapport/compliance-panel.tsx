'use client';
import {useMemo,useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {allowedWasteCodes,codeLabel,complianceStats,decisionRef,methods,quarterDue,suggestWasteCode,yardProperty,type Compliance} from '@/lib/hub/sortergard-compliance';
import {yardNumber,type Weighing} from '@/lib/hub/sortergard-report';
import {saveYardCompliance} from './actions';
import styles from './workspace.module.css';
const fmt=(n:number)=>yardNumber.format(n);
const value=(f:FormData,k:string)=>String(f.get(k)??'').trim();
const options=Object.entries(allowedWasteCodes);
export default function CompliancePanel({rows,year,compliance,locked}:{rows:Weighing[];year:number;compliance:Compliance|null;locked:boolean}){
 const router=useRouter();
 const [tab,setTab]=useState<'receipt'|'treatment'|'decision'>('receipt');
 const [material,setMaterial]=useState(''),[search,setSearch]=useState(''),[filter,setFilter]=useState('missing');
 const [ids,setIds]=useState<string[]>([]),[page,setPage]=useState(0),[classification,setClassification]=useState('waste');
 const [showTreatment,setShowTreatment]=useState(false),[method,setMethod]=useState('mechanical_sorting');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const s=useMemo(()=>complianceStats(rows,compliance),[rows,compliance]);
 const selected=s.incoming.filter(r=>ids.includes(r.id));
 const filtered=s.incoming.filter(r=>(!material||r.material===material)&&(!search||[r.trans_id,r.sender,r.origin,r.material].join(' ').toLocaleLowerCase('sv-SE').includes(search.toLocaleLowerCase('sv-SE')))&&(filter==='all'||(filter==='missing'?!s.byId.has(r.id):filter==='waste'?s.byId.get(r.id)?.classification==='waste':s.byId.get(r.id)?.classification==='non_waste')));
 const maxPage=Math.max(0,Math.ceil(filtered.length/30)-1), effectivePage=Math.min(page,maxPage);
 async function submit(action:'reception'|'treatment'|'void',args:object){
  if(busy||locked||!compliance)return;
  setBusy(true);setMessage('');
  try{const response=await saveYardCompliance(year,action,args);if(response.error){setMessage(response.error);return;}setMessage('Underlaget sparades.');setIds([]);setShowTreatment(false);router.refresh();}
  catch{setMessage('Underlaget kunde inte sparas.');}finally{setBusy(false);}
 }
 function reception(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);void submit('reception',{event_ids:ids,classification,waste_code:value(f,'waste_code'),last_handler:value(f,'last_handler'),evidence:value(f,'evidence'),approval_ref:value(f,'approval_ref')});}
 function treatment(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);void submit('treatment',{treated_on:value(f,'treated_on'),method,waste_code:value(f,'waste_code'),other_method:value(f,'other_method'),weight_kg:value(f,'weight_kg'),ceased_kg:value(f,'ceased_kg'),location:value(f,'location'),evidence:value(f,'evidence'),approval_ref:value(f,'approval_ref')});}
 return <section className="panel" aria-label="Beslutsstyrd rapportering">
  <h2>Beslutsstyrd avfallsrapport</h2>
  <div className="metrics-grid">
   <div className="metric-card"><span>Sorterat, journalfört</span><strong>{fmt(s.sorting/1000)} / 15 000 ton</strong>{s.sorting>15000000&&<span>Gräns överskriden enligt journalen</span>}</div>
   <div className="metric-card"><span>Krossat, journalfört</span><strong>{fmt(s.crushing/1000)} / 10 000 ton</strong>{s.crushing>10000000&&<span>Gräns överskriden enligt journalen</span>}</div>
   <div className="metric-card"><span>Inleveranser utan klassificering</span><strong>{s.missing.length}</strong></div>
   <div className="metric-card"><span>Årsrapport senast</span><strong>31 mars {year+1}</strong></div>
  </div>
  <p className={styles.notice}>Arbetsunderlag – journalförda behandlingsmängder är inte samma sak som invägd mängd. Fullständighet, lagerbalans och myndighetsgodkännanden måste kontrolleras före inlämning.</p>
  {!compliance&&<p role="alert">Beslutsunderlaget kunde inte hämtas. Registrering är tillfälligt avstängd.</p>}
  {compliance?.legacy&&<p role="status">Äldre rapportversion saknar låst behandlings- och klassificeringsunderlag.</p>}
  <nav className={styles.actions} aria-label="Rapportavsnitt">{([['receipt','Mottagning'],['treatment','Behandlingsjournal'],['decision','Beslut & avfallskoder']] as const).map(([v,label])=><button type="button" key={v} className={tab===v?undefined:'secondary'} aria-current={tab===v?'page':undefined} onClick={()=>setTab(v)}>{label}</button>)}</nav>
  {message&&<p role="status">{message}</p>}
  {tab==='receipt'&&<>
   <h3>Mottagningsjournal</h3><p>Bekräfta faktisk avfallskod och senaste hanterare. Avsändare och interna artikelkoder är underlag, inte bekräftad klassificering.</p>
   <div className={styles.filters}>
    <label>Material<select value={material} onChange={e=>{setMaterial(e.target.value);setIds([]);setPage(0)}}><option value="">Alla</option>{[...new Set(s.incoming.map(r=>r.material??'').filter(Boolean))].sort().map(m=><option key={m}>{m}</option>)}</select></label>
    <label>Sök<input value={search} onChange={e=>{setSearch(e.target.value);setIds([]);setPage(0)}} placeholder="TransId, avsändare, adress"/></label>
    <label>Status<select value={filter} onChange={e=>{setFilter(e.target.value);setIds([]);setPage(0)}}><option value="missing">Ej klassificerad</option><option value="all">Alla</option><option value="waste">Avfall</option><option value="non_waste">Inte avfall</option></select></label>
    <span>{filtered.length} poster · {ids.length} markerade</span>
   </div>
   {!locked&&selected.length>0&&<form className={styles.complianceForm} onSubmit={reception}>
    <strong>{selected.length} inleveranser</strong>
    <p>{suggestWasteCode(selected[0])}</p>
    <label>Klassificering<select value={classification} onChange={e=>setClassification(e.target.value)}><option value="waste">Avfall</option><option value="non_waste">Inte avfall – styrkt råvara/produkt</option></select></label>
    {classification==='waste'&&<><label>Avfallskod<input name="waste_code" list="yard-codes" required pattern="[0-9 ]{6,8}" placeholder="170201"/></label><label>Senaste hanterare (ej transport/omlastning)<input name="last_handler" required maxLength={400}/></label></>}
    <label>Underlag för klassificering och hanterare<textarea name="evidence" required maxLength={1000}/></label>
    <label>Eventuellt särskilt godkännande (ärendereferens)<input name="approval_ref" maxLength={400}/></label>
    <button disabled={busy||!compliance}>Spara bekräftade uppgifter</button>
    <button type="button" className="secondary" onClick={()=>setIds([])}>Avbryt</button>
   </form>}
   <div className="table-wrap"><table><thead><tr>{!locked&&<th>Välj</th>}<th>Datum / TransId</th><th>Material</th><th>Avsändare / ursprung</th><th>Vikt (kg)</th><th>Avfallskod / status</th></tr></thead><tbody>
    {filtered.slice(effectivePage*30,(effectivePage+1)*30).map(r=>{const review=s.byId.get(r.id);return <tr key={r.id}>
     {!locked&&<td><input aria-label={'Markera '+r.trans_id} type="checkbox" checked={ids.includes(r.id)} disabled={!compliance||(!ids.includes(r.id)&&(ids.length>=150||Boolean(selected.length&&selected[0].material!==r.material)))} onChange={e=>setIds(old=>e.target.checked?[...old,r.id]:old.filter(id=>id!==r.id))}/></td>}
     <td>{r.day}<br/>{r.trans_id}</td><td>{r.material}</td><td>{r.sender}<br/>{r.origin||'Ursprung saknas'}</td><td>{fmt(Number(r.tonnes)*1000)}</td>
     <td>{review?review.classification==='non_waste'?'Inte avfall':codeLabel(review.waste_code)+(Object.prototype.hasOwnProperty.call(allowedWasteCodes,review.waste_code??'')?'':' – kontrollera godkännande'):'Ej klassificerad'}<br/>{review?.last_handler}</td>
    </tr>})}
   </tbody></table></div>
   <div className={styles.actions}><button type="button" className="secondary" disabled={effectivePage===0} onClick={()=>setPage(effectivePage-1)}>Föregående</button><span>{effectivePage+1} / {maxPage+1}</span><button type="button" className="secondary" disabled={effectivePage>=maxPage} onClick={()=>setPage(effectivePage+1)}>Nästa</button></div>
  </>}
  {tab==='treatment'&&<>
   <div className={styles.actions}><h3>Behandlingsjournal</h3>{!locked&&<button type="button" disabled={!compliance||busy} onClick={()=>setShowTreatment(v=>!v)}>{showTreatment?'Stäng formulär':'Registrera behandling'}</button>}</div>
   {showTreatment&&!locked&&<form className={styles.complianceForm} onSubmit={treatment}>
    <label>Behandlingsdatum<input type="date" name="treated_on" required min={year+'-01-01'} max={year+'-12-31'}/></label>
    <label>Metod<select value={method} onChange={e=>setMethod(e.target.value)}>{Object.entries(methods).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
    {method==='other'&&<label>Annan metod<input name="other_method" required maxLength={200}/></label>}
    <label>Avfallskod<input name="waste_code" list="yard-codes" required pattern="[0-9 ]{6,8}"/></label>
    <label>Behandlad vikt (kg)<input name="weight_kg" type="number" step=".001" min=".001" required/></label>
    <label>Upphört att vara avfall (kg, om styrkt)<input name="ceased_kg" type="number" min="0" step=".001" placeholder="Lämna tomt om ej styrkt"/></label>
    <label>Behandlingsplats<input name="location" required maxLength={400} defaultValue={yardProperty}/></label>
    <label>Underlag / maskin- eller produktionsjournal<textarea name="evidence" required maxLength={1000}/></label>
    <label>Eventuellt särskilt godkännande<input name="approval_ref" maxLength={400}/></label>
    <button disabled={busy||!compliance}>Spara behandling</button>
   </form>}
   <div className="table-wrap"><table><thead><tr><th>Kvartal</th><th>Sorterat (kg)</th><th>Krossat (kg)</th><th>Poster</th><th>Sammanställs senast</th></tr></thead><tbody>{s.quarter.map(q=><tr key={q.quarter}><td>Q{q.quarter}</td><td>{fmt(q.sorting)}</td><td>{fmt(q.crushing)}</td><td>{q.count}</td><td>{quarterDue(year,q.quarter)}</td></tr>)}</tbody></table></div>
   <div className="table-wrap"><table><thead><tr><th>Datum</th><th>Metod / kod</th><th>Vikt (kg)</th><th>Upphört (kg)</th><th>Plats / underlag</th><th>Status</th></tr></thead><tbody>
    {(compliance?.treatments??[]).map(t=><tr key={t.id}><td>{t.treated_on}</td><td>{methods[t.method]} {t.other_method}<br/>{codeLabel(t.waste_code)}{!Object.prototype.hasOwnProperty.call(allowedWasteCodes,t.waste_code)&&' – kontrollera godkännande'}</td><td>{fmt(Number(t.weight_kg))}</td><td>{t.ceased_kg===null?'Ej styrkt':fmt(Number(t.ceased_kg))}</td><td>{t.location}<br/>{t.evidence}</td><td>{t.voided_at?'Makulerad: '+t.void_reason:'Registrerad'}{!locked&&!t.voided_at&&<form onSubmit={e=>{e.preventDefault();void submit('void',{id:t.id,reason:value(new FormData(e.currentTarget),'reason')})}}><input name="reason" required maxLength={400} aria-label="Makuleringsorsak" placeholder="Orsak till korrigering"/><button className="secondary" disabled={busy}>Makulera</button></form>}</td></tr>)}
    {!compliance?.treatments.length&&<tr><td colSpan={6}>Inga behandlingar registrerade. Det betyder inte att ingen behandling har skett.</td></tr>}
   </tbody></table></div>
  </>}
  {tab==='decision'&&<>
    <h3>Miljöförbundets beslut</h3><p>{decisionRef}</p>
    <ul><li>Behandling: max 15 000 ton sortering och 10 000 ton krossning per kalenderår.</li><li>Lager: anmäld maximal lagrad mängd 5 000 ton vid ett tillfälle; faktisk lagerbalans behöver verifieras separat.</li><li>Förorenade massor över KM får inte tas emot; misstänkt förorenade massor provtas före mottagning eller hålls avskilda i väntan på bedömning.</li><li>Krossning maj–september: en sammanhängande arbetsvecka per månad, måndag–fredag; veckorna 28–30 förbjudna. Övrig tid måndag–fredag.</li><li>Behandlingsanteckningar sparas minst tre år.</li><li>Buller: 50 dBA dagtid, 45 dBA kvällstid och helgdagtid, 40 dBA natt; nattliga maxnivåer över 55 dBA endast undantagsvis enligt Länsstyrelsens tillägg.</li></ul>
    <h3>Tillåtna koder enligt bilaga 2</h3>
    <div className="table-wrap"><table><thead><tr><th>Avfallskod</th><th>Fraktion</th></tr></thead><tbody>{options.map(([code,label])=><tr key={code}><td>{codeLabel(code)}</td><td>{label}</td></tr>)}</tbody></table></div>
    <p>Övriga koder och metoder kräver godkännande från tillsynsmyndigheten. Stam/GROT, stubbar och ris från bygg- och anläggningsarbete kan bedömas som 17 02 01 när ursprung och icke-farligt trä har dokumenterats. Vanligt trädgårds- och parkavfall bedöms separat.</p>
  </>}
  <datalist id="yard-codes">{options.map(([code,label])=><option key={code} value={code}>{label}</option>)}</datalist>
 </section>;
}
