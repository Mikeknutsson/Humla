'use client';
import Link from 'next/link';
import {Fragment,useMemo,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowRight,BookOpen,ClipboardList,FileSpreadsheet,FileCheck2,Layers,Truck} from 'lucide-react';
import {useRouter} from 'next/navigation';
import {createClient} from '@/lib/supabase/client';
import {analysisLabels,analysisReady,dispositionLabels,fillTotals,materialLabels,numberFormat,quarterDates,quarterRows,type FillSite,type FillStage,type FillAnalysis,type FillDelivery,type FillProject} from '@/lib/hub/fill-report';
import styles from './workspace.module.css';

type Props={site:FillSite;sites:FillSite[];stages:FillStage[];analyses:FillAnalysis[];deliveries:FillDelivery[];projects:FillProject[];mode?:'fill'|'analysis'};
type Tab='Översikt'|'Analysbibliotek'|'Leveranser'|'Etapper'|'Kvartalsrapport'|'Beslut & villkor';
const route='/kpi/sortergarden/utfyllnad';
const libraryRoute=route+'/analysbibliotek';
const tabs:Tab[]=['Översikt','Leveranser','Etapper','Kvartalsrapport','Beslut & villkor'];
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const val=(fd:FormData,key:string)=>String(fd.get(key)??'').trim();
const optional=(fd:FormData,key:string)=>val(fd,key)||null;
const num=(fd:FormData,key:string)=>val(fd,key)===''?null:Number(val(fd,key));
const tick=(fd:FormData,key:string)=>fd.has(key);
const fmt=(n:number|null)=>n===null?'—':numberFormat.format(n);
function Field({label,children,wide=false}:{label:string;children:ReactNode;wide?:boolean}){return <label className={wide?styles.wide:undefined}>{label}{children}</label>}
function Tick({label,name,checked}:{label:string;name:string;checked?:boolean}){return <label className={styles.check}><input name={name} type="checkbox" defaultChecked={checked}/>{label}</label>}
function Project({projects,value}:{projects:FillProject[];value?:string|null}){return <Field label="Ursprungsprojekt (Humla)"><select name="project_id" defaultValue={value??''}><option value="">Ej kopplat – ange ursprung nedan</option>{projects.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>}
function Options({items}:{items:Record<string,string>}){return <>{Object.entries(items).map(([v,label])=><option key={v} value={v}>{label}</option>)}</>}
function Stat({label,value,detail}:{label:string;value:string;detail?:string}){return <div className={styles.stat}><small>{label}</small><strong>{value}</strong>{detail&&<small>{detail}</small>}</div>}

export default function Workspace({site,sites,stages,analyses,deliveries,projects,mode='fill'}:Props){
 const router=useRouter();
 const [tab,setTab]=useState<Tab>(mode==='analysis'?'Analysbibliotek':'Översikt');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [search,setSearch]=useState(''),[analysisFilter,setAnalysisFilter]=useState(''),[projectFilter,setProjectFilter]=useState('');
 const [deliverySearch,setDeliverySearch]=useState(''),[deliveryFilter,setDeliveryFilter]=useState('');
 const [editAnalysis,setEditAnalysis]=useState<FillAnalysis|null>(null),[editDelivery,setEditDelivery]=useState<FillDelivery|null>(null),[editStage,setEditStage]=useState<FillStage|null>(null);
 const [analysisForm,setAnalysisForm]=useState(false),[deliveryForm,setDeliveryForm]=useState(false),[stageForm,setStageForm]=useState(false);
 const [year,setYear]=useState(Number(today().slice(0,4))),[quarter,setQuarter]=useState(Math.ceil(Number(today().slice(5,7))/3));
 const [page,setPage]=useState(0);
 const totals=useMemo(()=>fillTotals(deliveries),[deliveries]);
 const base=site.previous_volume_m3;
 const used=base===null?null:Number(base)+totals.placed;
 const remaining=used===null?null:site.volume_limit_m3-used;
 const projectLabel=(id:string|null)=>projects.find(p=>p.id===id)?.label??'';
 const scoped=useMemo(()=>quarterRows(deliveries,year,quarter),[deliveries,year,quarter]);
 const period=quarterDates(year,quarter),quarterTotal=fillTotals(scoped);
 const found=analyses.filter(a=>(!projectFilter||(projectFilter==='unlinked'?!a.project_id:a.project_id===projectFilter))&&(!analysisFilter||a.result===analysisFilter)&&[a.origin,a.report_ref,a.filename,a.lot,a.lab,projectLabel(a.project_id)].join(' ').toLocaleLowerCase('sv-SE').includes(search.toLocaleLowerCase('sv-SE'))).sort((a,b)=>b.sample_date.localeCompare(a.sample_date));
 const analysisGroups=Array.from(found.reduce((groups,a)=>{const key=a.project_id??'origin:'+a.origin;const group=groups.get(key)??{label:projectLabel(a.project_id)||a.origin||'Ej kopplat till projekt',rows:[] as FillAnalysis[]};group.rows.push(a);groups.set(key,group);return groups;},new Map<string,{label:string;rows:FillAnalysis[]}>()).entries()).sort(([,a],[,b])=>a.label.localeCompare(b.label,'sv',{numeric:true}));
 const analysisProjectOptions=projects.filter(p=>analyses.some(a=>a.project_id===p.id));
 const readyCount=analyses.filter(analysisReady).length;
 const baseRow={tenant_id:site.tenant_id,site_id:site.id};
 async function run(event:FormEvent<HTMLFormElement>,action:(fd:FormData)=>Promise<void>,success:string){
  event.preventDefault();if(busy)return;setBusy(true);setMessage('');
  try {await action(new FormData(event.currentTarget));setMessage(success);router.refresh();}
  catch(e){setMessage(e instanceof Error?e.message:'Åtgärden kunde inte slutföras.');}
  finally{setBusy(false);}
 }
 async function saveAnalysis(fd:FormData){
  const db=createClient();
  const values={project_id:optional(fd,'project_id'),origin:val(fd,'origin'),sample_date:val(fd,'sample_date'),report_ref:val(fd,'report_ref'),material:val(fd,'material'),lot:val(fd,'lot'),lab:val(fd,'lab'),accredited:tick(fd,'accredited'),sampler:val(fd,'sampler'),method:val(fd,'method'),parameters:val(fd,'parameters'),result:val(fd,'result'),consultation_on:optional(fd,'consultation_on'),consultation_ref:val(fd,'consultation_ref'),notes:val(fd,'notes')};
  if(values.consultation_on&&!values.consultation_ref)throw new Error('Ange samrådsreferens.');
  if(editAnalysis){
   const {error}=await db.from('hub_fill_analyses').update(values).eq('tenant_id',site.tenant_id).eq('site_id',site.id).eq('id',editAnalysis.id);
   if(error)throw new Error(error.message);
  }else{
   const file=fd.get('file');
   if(!(file instanceof File)||!file.size||file.size>52428800||!file.name.toLowerCase().endsWith('.pdf')||await file.slice(0,5).text()!=='%PDF-')throw new Error('Välj en giltig PDF på högst 50 MB.');
   const id=crypto.randomUUID(),path=site.tenant_id+'/'+site.id+'/'+id+'.pdf';
   const {error:uploadError}=await db.storage.from('fill-analyses').upload(path,file,{contentType:'application/pdf',upsert:false});
   if(uploadError)throw new Error('PDF kunde inte laddas upp: '+uploadError.message);
   const {error}=await db.from('hub_fill_analyses').insert({...baseRow,...values,id,storage_path:path,filename:file.name});
   if(error){await db.storage.from('fill-analyses').remove([path]);throw new Error('Analysen kunde inte registreras: '+error.message);}
  }
  setEditAnalysis(null);setAnalysisForm(false);
 }
 async function saveDelivery(fd:FormData){
  const db=createClient();
  const values={stage_id:optional(fd,'stage_id'),analysis_id:optional(fd,'analysis_id'),project_id:optional(fd,'project_id'),delivered_on:val(fd,'delivered_on'),origin:val(fd,'origin'),material:val(fd,'material'),tonnes:num(fd,'tonnes'),volume_m3:num(fd,'volume_m3'),volume_basis:val(fd,'volume_basis'),source_ref:val(fd,'source_ref'),visual_check:tick(fd,'visual_check'),contamination_indicated:tick(fd,'contamination_indicated'),disposition:val(fd,'disposition'),reclassification:val(fd,'reclassification'),notes:val(fd,'notes')};
  const query=editDelivery?db.from('hub_fill_deliveries').update(values).eq('tenant_id',site.tenant_id).eq('site_id',site.id).eq('id',editDelivery.id):db.from('hub_fill_deliveries').insert({...baseRow,...values});
  const {error}=await query;if(error)throw new Error(error.message);setEditDelivery(null);setDeliveryForm(false);
 }
 async function saveStage(fd:FormData){
  const db=createClient(),values={name:val(fd,'name'),area_m2:num(fd,'area_m2'),stripped_on:optional(fd,'stripped_on'),started_on:val(fd,'started_on'),completed_on:optional(fd,'completed_on'),notified_on:optional(fd,'notified_on'),covered_during_season:tick(fd,'covered_during_season'),map_reference:val(fd,'map_reference'),notes:val(fd,'notes')};
  const query=editStage?db.from('hub_fill_stages').update(values).eq('tenant_id',site.tenant_id).eq('site_id',site.id).eq('id',editStage.id):db.from('hub_fill_stages').insert({...baseRow,...values});
  const {error}=await query;if(error)throw new Error(error.message);setEditStage(null);setStageForm(false);
 }
 async function saveSite(fd:FormData){
  const values={previous_volume_m3:num(fd,'previous_volume_m3'),volume_basis_reference:val(fd,'volume_basis_reference'),start_confirmed_on:optional(fd,'start_confirmed_on'),start_reference:val(fd,'start_reference'),sampling_reference:val(fd,'sampling_reference')};
  if(values.previous_volume_m3!==null&&!values.volume_basis_reference)throw new Error('Ange underlag för volymbasen.');
  if(values.start_confirmed_on&&!values.start_reference)throw new Error('Ange bekräftelsens referens.');
  const {error}=await createClient().from('hub_fill_sites').update(values).eq('tenant_id',site.tenant_id).eq('id',site.id);
  if(error)throw new Error(error.message);
 }
 function openAnalysis(a:FillAnalysis){window.open(route+'/analys/'+a.id,'_blank','noopener,noreferrer');}
 function newAnalysis(){setEditAnalysis(null);setAnalysisForm(true);}
 function changeTab(next:Tab){setTab(next);setMessage('');setPage(0);}
 const filteredDeliveries=deliveries.filter(d=>(!deliveryFilter||d.disposition===deliveryFilter)&&[d.delivered_on,d.source_ref,d.origin,projectLabel(d.project_id),materialLabels[d.material]].join(' ').toLocaleLowerCase('sv-SE').includes(deliverySearch.toLocaleLowerCase('sv-SE'))).sort((a,b)=>b.delivered_on.localeCompare(a.delivered_on));
 return <>
  <section className={styles.siteHeader}>
   <div className={styles.header}><div><h2>{site.name}</h2><p>Ärende {site.case_number} · Giltigt till {site.valid_until}</p></div>
    <div className={styles.headerActions}>
      <Link className="secondary" href={(mode==='analysis'?route:libraryRoute)+'?site='+site.id}>{mode==='analysis'?'Till utfyllnad':'Analysbibliotek'}<ArrowRight size={16}/></Link>
      {sites.length>1&&<select aria-label="Utfyllnadsplats" value={site.id} onChange={e=>router.push((mode==='analysis'?libraryRoute:route)+'?site='+e.target.value)}>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>}
    </div>
   </div>
   {mode==='fill'&&<>
    <div className={styles.stats}><Stat label="Beslutad maxvolym" value={fmt(site.volume_limit_m3)+' m³'}/><Stat label="Registrerat utfyllt" value={fmt(totals.placed)+' m³'}/><Stat label="Återstående" value={remaining===null?'Ej verifierat':fmt(remaining)+' m³'}/><Stat label="Mottaget" value={fmt(totals.tonnes)+' ton'}/></div>
    {(!site.start_confirmed_on||remaining===null)&&<div className={styles.warning}>Startdatum och/eller volymbas saknar bekräftelse. Registrera gärna historiska underlag, men anta inte att nya massor får läggas ut. <button className={styles.inlineAction} type="button" onClick={()=>changeTab('Beslut & villkor')}>Öppna beslut & villkor <ArrowRight size={14}/></button></div>}
   </>}
  </section>
  {mode==='fill'&&<nav aria-label="Utfyllnadens avsnitt" className={styles.tabs}>{tabs.map(t=><button key={t} type="button" aria-current={t===tab?'page':undefined} className={styles.tab+' '+(t===tab?styles.active:'')} onClick={()=>changeTab(t)}>{t}</button>)}</nav>}
  {message&&<p role="status" className={styles.message}>{message}</p>}
  {tab==='Översikt'&&<section className="panel">
    <h2>Att följa upp</h2>
    <div className={styles.taskGrid}>
      <button type="button" className={styles.task} onClick={()=>changeTab('Leveranser')}><Truck size={24}/><div><strong>Leveranser</strong><span>{deliveries.length} registrerade · {totals.unverified} ej verifierade</span></div><ArrowRight size={18}/></button>
      <Link href={libraryRoute+'?site='+site.id} className={styles.task}><BookOpen size={24}/><div><strong>Analysbibliotek</strong><span>{analyses.length} analyser · {readyCount} med dokumenterat samråd</span></div><ArrowRight size={18}/></Link>
      <button type="button" className={styles.task} onClick={()=>changeTab('Etapper')}><Layers size={24}/><div><strong>Etapper</strong><span>{stages.filter(s=>!s.completed_on).length} pågående · {stages.length} totalt</span></div><ArrowRight size={18}/></button>
      <button type="button" className={styles.task} onClick={()=>changeTab('Kvartalsrapport')}><FileSpreadsheet size={24}/><div><strong>Kvartalsrapport</strong><span>Q{quarter} {year} · {scoped.length} registrerade lass</span></div><ArrowRight size={18}/></button>
      <button type="button" className={styles.task} onClick={()=>changeTab('Beslut & villkor')}><FileCheck2 size={24}/><div><strong>Beslut & villkor</strong><span>{site.start_confirmed_on?'Startbekräftelse registrerad':'Startbekräftelse saknas'}</span></div><ArrowRight size={18}/></button>
    </div>
    <div className={styles.attention}><ClipboardList size={20}/><span>{totals.missingVolume} lass saknar volym · {totals.missingAnalysis} saknar analyskoppling (inte nödvändigtvis provtagningsplikt) · {totals.held} stoppade · {totals.rejected} avvisade</span></div>
  </section>}
  {tab==='Beslut & villkor'&&<section className="panel">
   <h2>Beslut och driftvillkor</h2><p>{site.routine}</p>
   <details className={styles.details}><summary>Samtliga försiktighetsmått</summary><ol>{site.conditions.map(c=><li key={c.number}>{c.text}</li>)}</ol></details>
   <h2>Bekräftelser från Miljöförbundet</h2>
   <form className={styles.form} onSubmit={e=>void run(e,saveSite,'Bekräftelser sparade.')}>
    <Field label="Bekräftat startdatum"><input type="date" name="start_confirmed_on" defaultValue={site.start_confirmed_on??''}/></Field>
    <Field label="Referens till startbekräftelse"><input name="start_reference" defaultValue={site.start_reference} placeholder="Datum, e-post eller ärendereferens"/></Field>
    <Field label="Tidigare volym som ingår i 80 000 m³"><input type="number" step="0.001" min="0" name="previous_volume_m3" defaultValue={site.previous_volume_m3??''}/></Field>
    <Field label="Underlag för volymbas"><input name="volume_basis_reference" defaultValue={site.volume_basis_reference} placeholder="Beslut, inmätning eller bekräftelse"/></Field>
    <Field label="Bekräftad provtagningsrutin" wide><textarea name="sampling_reference" defaultValue={site.sampling_reference}/></Field>
    <div><button disabled={busy}>Spara bekräftelser</button></div>
   </form>
  </section>}
  {tab==='Analysbibliotek'&&<section className="panel">
   <div className={styles.header}><h2>Analysrapporter</h2><button type="button" onClick={newAnalysis} disabled={busy}>Ladda upp analys</button></div>
   <div className={styles.stats}><Stat label="Totalt" value={String(analyses.length)}/><Stat label="Ej bedömda" value={String(analyses.filter(a=>a.result==='unreviewed').length)}/><Stat label="Över KM" value={String(analyses.filter(a=>a.result==='over_km').length)}/><Stat label="Dokumenterat samråd" value={String(readyCount)}/></div>
   {analysisForm&&<form key={editAnalysis?.id??'new-analysis'} className={styles.form} onSubmit={e=>void run(e,saveAnalysis,'Analysen sparades i biblioteket.')}>
    {!editAnalysis&&<Field label="Analysrapport (PDF, max 50 MB)" wide><input required name="file" type="file" accept="application/pdf,.pdf"/></Field>}
    <Project projects={projects} value={editAnalysis?.project_id}/><Field label="Ursprung / adress"><input required name="origin" maxLength={500} defaultValue={editAnalysis?.origin}/></Field>
    <Field label="Provdatum"><input required type="date" name="sample_date" defaultValue={editAnalysis?.sample_date??today()}/></Field>
    <Field label="Rapport- eller provnummer"><input required name="report_ref" maxLength={200} defaultValue={editAnalysis?.report_ref}/></Field>
    <Field label="Material"><input required name="material" defaultValue={editAnalysis?.material} placeholder="Ex. schaktjord"/></Field>
    <Field label="Massparti / provpunkt"><input name="lot" defaultValue={editAnalysis?.lot}/></Field>
    <Field label="Laboratorium"><input name="lab" defaultValue={editAnalysis?.lab}/></Field><Tick label="Ackrediterat laboratorium" name="accredited" checked={editAnalysis?.accredited}/>
    <Field label="Provtagare / kompetens"><input name="sampler" defaultValue={editAnalysis?.sampler}/></Field>
    <Field label="Bedömning"><select name="result" defaultValue={editAnalysis?.result??'unreviewed'}><Options items={analysisLabels}/></select></Field>
    <Field label="Provtagningsmetod och omfattning" wide><textarea name="method" defaultValue={editAnalysis?.method}/></Field>
    <Field label="Analyserade parametrar och motivering" wide><textarea name="parameters" defaultValue={editAnalysis?.parameters}/></Field>
    <Field label="Samrådsdatum (innan utfyllnad)"><input type="date" name="consultation_on" defaultValue={editAnalysis?.consultation_on??''}/></Field>
    <Field label="Samrådsreferens"><input name="consultation_ref" defaultValue={editAnalysis?.consultation_ref}/></Field>
    <Field label="Bedömningsanteckning" wide><textarea name="notes" defaultValue={editAnalysis?.notes}/></Field>
    <div className={styles.actions}><button disabled={busy}>Spara analys</button><button type="button" className="secondary" onClick={()=>setAnalysisForm(false)} disabled={busy}>Avbryt</button></div>
   </form>}
   <div className={styles.filters}><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Sök projekt, provnummer, laboratorium…" aria-label="Sök analyser"/><select aria-label="Filtrera bedömning" value={analysisFilter} onChange={e=>setAnalysisFilter(e.target.value)}><option value="">Alla bedömningar</option><Options items={analysisLabels}/></select><select aria-label="Filtrera ursprungsprojekt" value={projectFilter} onChange={e=>setProjectFilter(e.target.value)}><option value="">Alla projekt</option><option value="unlinked">Ej kopplat till projekt</option>{analysisProjectOptions.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select><span>{found.length} analyser</span></div>
   <div className={styles.scroll}><table><thead><tr><th>Provdatum / rapport</th><th>Ursprung / projekt</th><th>Material / parti</th><th>Bedömning</th><th>Kopplade lass</th><th>Dokument</th></tr></thead><tbody>
    {analysisGroups.map(([key,group])=><Fragment key={key}><tr className={styles.groupRow}><th colSpan={6}>{group.label}<span>{group.rows.length} analyser</span></th></tr>{group.rows.map(a=><tr key={a.id}><td>{a.sample_date}<br/>{a.report_ref}</td><td>{a.origin}<br/>{projectLabel(a.project_id)}</td><td>{a.material}<br/>{a.lot}</td><td><span className={styles.pill+' '+(analysisReady(a)?styles.good:a.result==='over_km'?styles.bad:'')}>{analysisLabels[a.result]}</span><br/>{a.consultation_on?'Samråd '+a.consultation_on:'Samråd ej registrerat'}</td><td>{deliveries.filter(d=>d.analysis_id===a.id).length}</td><td><button className="secondary" type="button" onClick={()=>openAnalysis(a)}>Öppna PDF</button> <button type="button" className="secondary" onClick={()=>{setEditAnalysis(a);setAnalysisForm(true);}}>Redigera</button></td></tr>)}</Fragment>)}
    {!found.length&&<tr><td colSpan={6}>Inga analyser i urvalet. Ladda upp originalrapporten och koppla den till ursprunget.</td></tr>}
   </tbody></table></div>
  </section>}
  {tab==='Leveranser'&&<section className="panel">
   <div className={styles.header}><div><h2>Mottagningsjournal</h2><p>Registrera varje lass och koppla vid behov analysrapport. Workifyreferens är underlag, inte en automatisk matchning.</p></div><button type="button" onClick={()=>{setEditDelivery(null);setDeliveryForm(true)}}>Registrera lass</button></div>
   {deliveryForm&&<form key={editDelivery?.id??'new-delivery'} className={styles.form} onSubmit={e=>void run(e,saveDelivery,'Lasset sparades.')}>
    <Field label="Leveransdatum"><input type="date" name="delivered_on" required defaultValue={editDelivery?.delivered_on??today()}/></Field>
    <Field label="Status"><select name="disposition" defaultValue={editDelivery?.disposition??'historical'}><Options items={dispositionLabels}/></select></Field>
    <Project projects={projects} value={editDelivery?.project_id}/><Field label="Ursprung / adress"><input name="origin" required maxLength={500} defaultValue={editDelivery?.origin}/></Field>
    <Field label="Material"><select name="material" defaultValue={editDelivery?.material??'schakt'}><Options items={materialLabels}/></select></Field>
    <Field label="Workifyorder / vågsedel / referens"><input name="source_ref" defaultValue={editDelivery?.source_ref}/></Field>
    <Field label="Vikt (ton)"><input name="tonnes" type="number" min="0" step="0.001" defaultValue={editDelivery?.tonnes??''}/></Field>
    <Field label="Volym (m³)"><input name="volume_m3" type="number" min="0" step="0.001" defaultValue={editDelivery?.volume_m3??''}/></Field>
    <Field label="Volymunderlag / omräkning"><input name="volume_basis" defaultValue={editDelivery?.volume_basis}/></Field>
    <Field label="Etapp"><select name="stage_id" defaultValue={editDelivery?.stage_id??''}><option value="">Ej kopplad</option>{stages.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
    <Field label="Analysrapport" wide><select name="analysis_id" defaultValue={editDelivery?.analysis_id??''}><option value="">Ej kopplad</option>{analyses.map(a=><option key={a.id} value={a.id}>{a.report_ref} – {a.origin} – {analysisLabels[a.result]}</option>)}</select></Field>
    <Tick label="Okulär kontroll genomförd" name="visual_check" checked={editDelivery?.visual_check}/><Tick label="Indikation på förorening" name="contamination_indicated" checked={editDelivery?.contamination_indicated}/>
    <Field label="Eventuell omklassning"><input name="reclassification" defaultValue={editDelivery?.reclassification}/></Field>
    <Field label="Mottagningskontroll / kommentar" wide><textarea name="notes" defaultValue={editDelivery?.notes}/></Field>
    <div className={styles.actions}><button disabled={busy}>Spara lass</button><button type="button" className="secondary" onClick={()=>setDeliveryForm(false)}>Avbryt</button></div>
   </form>}
   <div className={styles.stats}><Stat label="Registrerade lass" value={String(deliveries.length)}/><Stat label="Historisk / ej verifierad" value={String(totals.unverified)}/><Stat label="Utan volym" value={String(totals.missingVolume)}/><Stat label="Utan analyskoppling" value={String(totals.missingAnalysis)} detail="Ej automatiskt provtagningskrav"/></div>
   <div className={styles.filters}><input aria-label="Sök leveranser" placeholder="Sök ursprung, projekt, datum eller order…" value={deliverySearch} onChange={e=>{setDeliverySearch(e.target.value);setPage(0)}}/><select aria-label="Filtrera leveransstatus" value={deliveryFilter} onChange={e=>{setDeliveryFilter(e.target.value);setPage(0)}}><option value="">Alla leveranser</option><Options items={dispositionLabels}/></select><span>{filteredDeliveries.length} lass</span></div>
   <div className={styles.scroll}><table><thead><tr><th>Datum / referens</th><th>Ursprung</th><th>Material</th><th>Ton</th><th>m³</th><th>Analys / etapp</th><th>Status</th></tr></thead><tbody>{filteredDeliveries.slice(page*40,(page+1)*40).map(d=><tr key={d.id}><td>{d.delivered_on}<br/>{d.source_ref}</td><td>{d.origin}<br/>{projectLabel(d.project_id)}</td><td>{materialLabels[d.material]}</td><td>{fmt(d.tonnes)}</td><td>{fmt(d.volume_m3)}</td><td>{analyses.find(a=>a.id===d.analysis_id)?.report_ref??'—'}<br/>{stages.find(s=>s.id===d.stage_id)?.name??'—'}</td><td>{dispositionLabels[d.disposition]}<br/><button type="button" className="secondary" onClick={()=>{setEditDelivery(d);setDeliveryForm(true)}}>Redigera</button></td></tr>)}{!filteredDeliveries.length&&<tr><td colSpan={7}>{deliveries.length?'Inga lass matchar urvalet.':'Inga lass registrerade. Historiska körningar behöver verifieras innan de kopplas till platsen.'}</td></tr>}</tbody></table></div>
   <div className={styles.actions}><button disabled={page===0} className="secondary" onClick={()=>setPage(p=>p-1)}>Föregående</button><span>{filteredDeliveries.length?page*40+1:0}–{Math.min((page+1)*40,filteredDeliveries.length)} av {filteredDeliveries.length}</span><button disabled={(page+1)*40>=filteredDeliveries.length} className="secondary" onClick={()=>setPage(p=>p+1)}>Nästa</button></div>
  </section>}
  {tab==='Etapper'&&<section className="panel">
   <div className={styles.header}><h2>Etappindelning</h2><button onClick={()=>{setEditStage(null);setStageForm(true)}}>Registrera etapp</button></div>
   {stageForm&&<form key={editStage?.id??'new-stage'} className={styles.form} onSubmit={e=>void run(e,saveStage,'Etappen sparades.')}>
    <Field label="Etappnamn"><input name="name" required maxLength={150} defaultValue={editStage?.name}/></Field>
    <Field label="Avbanad yta (m², max 10 000)"><input name="area_m2" required type="number" min="1" max="10000" step=".01" defaultValue={editStage?.area_m2}/></Field>
    <Field label="Avbaningsdatum"><input name="stripped_on" type="date" defaultValue={editStage?.stripped_on??''}/></Field>
    <Field label="Startdatum"><input name="started_on" type="date" required defaultValue={editStage?.started_on??today()}/></Field>
    <Field label="Miljöförbundet informerat"><input name="notified_on" type="date" defaultValue={editStage?.notified_on??''}/></Field>
    <Field label="Färdigställd"><input name="completed_on" type="date" defaultValue={editStage?.completed_on??''}/></Field>
    <Tick label="Täckning dokumenterad under 1 april–30 juni" name="covered_during_season" checked={editStage?.covered_during_season}/>
    <Field label="Kartunderlag (filreferens eller intern länk)" wide><input name="map_reference" defaultValue={editStage?.map_reference}/></Field>
    <Field label="Anteckningar" wide><textarea name="notes" defaultValue={editStage?.notes}/></Field>
    <div className={styles.actions}><button disabled={busy}>Spara etapp</button><button type="button" className="secondary" onClick={()=>setStageForm(false)}>Avbryt</button></div>
   </form>}
   <div className={styles.scroll}><table><thead><tr><th>Etapp</th><th>Yta</th><th>Start</th><th>Anmäld</th><th>Färdig</th><th>Kartunderlag</th><th/></tr></thead><tbody>{stages.map(s=><tr key={s.id}><td>{s.name}</td><td>{fmt(s.area_m2)} m²</td><td>{s.started_on}</td><td>{s.notified_on??'Saknas'}</td><td>{s.completed_on??'Pågående'}</td><td>{s.map_reference||'Saknas'}</td><td><button type="button" className="secondary" onClick={()=>{setEditStage(s);setStageForm(true)}}>Redigera</button></td></tr>)}{!stages.length&&<tr><td colSpan={7}>Ingen etapp registrerad.</td></tr>}</tbody></table></div>
  </section>}
  {tab==='Kvartalsrapport'&&<section className="panel"><div className={styles.header}><h2>Kvartalsrapport Miljöförbundet</h2><a className="secondary" href={route+'/export?site='+site.id+'&year='+year+'&quarter='+quarter}>Exportera Excel-underlag</a></div>
   <div className={styles.filters}><label>År <select value={year} onChange={e=>setYear(Number(e.target.value))}>{Array.from({length:Math.max(1,Number(today().slice(0,4))-2022)},(_,i)=>Number(today().slice(0,4))-i).map(y=><option key={y}>{y}</option>)}</select></label><label>Kvartal <select value={quarter} onChange={e=>setQuarter(Number(e.target.value))}>{[1,2,3,4].map(q=><option key={q} value={q}>Q{q}</option>)}</select></label><span>Rapport senast {period.due}</span></div>
   <div className={styles.stats}><Stat label="Mottaget, registrerat" value={fmt(quarterTotal.tonnes)+' ton'}/><Stat label="Mottagen volym" value={fmt(quarterTotal.volume)+' m³'}/><Stat label="Utfyllt" value={fmt(quarterTotal.placed)+' m³'}/><Stat label="Historiskt / ej verifierat" value={String(quarterTotal.unverified)}/></div>
   <div className={styles.warning}>Exporten är ett arbetsunderlag. Kontrollera ursprung, saknade volymer, eventuella omklassningar, provtagningsdokument och kartunderlag innan rapporten skickas. {quarterTotal.missingVolume} lass saknar volym; {quarterTotal.missingAnalysis} saknar analyskoppling (inte nödvändigtvis provtagningsplikt).</div>
   <p>{scoped.length} registrerade lass i perioden {period.from}–{period.to}. Ingen automatisk rapport skickas till Miljöförbundet.</p>
  </section>}
 </>;
}
