'use client';
import {useActionState,useMemo,useState} from 'react';
import {ChevronRight,CheckCircle2,Search,Wrench,Plus,AlertTriangle,Truck,History,LayoutGrid,Inbox,X} from 'lucide-react';
import {caseStages,caseStatusLabels,priorityLabels,kindLabels,isClosed,isLate,compareCases,matchesText,localWorkshopDay,type WorkshopCase,type ImportedOrder,type Asset,type WorkspaceData,type CaseStatus} from '@/lib/hub/workshop-workspace';
import {saveWorkshopCase,type SaveState} from './actions';
import styles from './workspace.module.css';
const stamp=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Stockholm'});
const date=(v:string|null|undefined)=>v?(localWorkshopDay(v)??v):'–';
const timestamp=(v:string)=>Number.isFinite(Date.parse(v))?stamp.format(new Date(v)):v;
const tabs=[{id:'board',label:'Arbetsyta',icon:LayoutGrid},{id:'import',label:'Importerade',icon:Inbox},{id:'assets',label:'Fordons- & maskinregister',icon:Truck},{id:'history',label:'Historik',icon:History}] as const;
type Tab=typeof tabs[number]['id'];
const safeText=(v:unknown)=>typeof v==='string'?v:'';

function CaseCard({item,today,onOpen,memberName}:{item:WorkshopCase;today:string;onOpen:()=>void;memberName:string}){
 return <button type="button" className={styles.job} onClick={onOpen} aria-label={'Öppna '+item.title}>
  <span className={styles.jobTop}><small>{item.number??'Arbetsorder'} · {kindLabels[item.kind]}</small><span className={styles.priority} data-priority={item.priority}>{priorityLabels[item.priority]}</span></span>
  <strong>{item.title}</strong>
  <span className={styles.vehicle}><Wrench size={14}/>{item.asset_label??'Objekt ej kopplat'}</span>
  <span className={styles.jobBottom}><span>{memberName||'Ej tilldelad'}</span><span className={isLate(item,today)?styles.overdue:undefined}>{item.due_on?'Slut '+item.due_on:'Inget slutdatum'}</span></span>
 </button>;
}
function ImportCard({item,onOpen,today}:{item:ImportedOrder;onOpen:()=>void;today:string}){
 const overdue=!item.completed_at&&Boolean(item.due_on&&date(item.due_on)<today);
 return <button className={styles.job} type="button" onClick={onOpen}>
  <span className={styles.jobTop}><small>FK {item.number??'–'}</small><span className={styles.external}>{item.completed_at?'Avslutad':'Importerad'}</span></span>
  <strong>{item.title??'Arbetsorder'}</strong>
  <span className={styles.vehicle}><Wrench size={14}/>{item.asset_label??'Objekt ej kopplat'}</span>
  <span className={styles.jobBottom}><span>{item.completed_at?'Avslutad '+date(item.completed_at):'Start '+date(item.planned_start)}</span><span className={overdue?styles.overdue:undefined}>{item.due_on?'Slut '+date(item.due_on):'Inget slutdatum'}</span></span>
 </button>;
}
function Drawer({title,subtitle,onClose,children}:{title:string;subtitle?:string;onClose:()=>void;children:React.ReactNode}){
 return <section className={styles.drawer} aria-label={title}>
  <header><div><h3>{title}</h3>{subtitle&&<p>{subtitle}</p>}</div><button type="button" className={styles.close} onClick={onClose} aria-label="Stäng detalj"><X size={21}/></button></header>
  {children}
 </section>;
}
function CaseEditor({item,assetId,requestId,data,onClose}:{item?:WorkshopCase;assetId?:string;requestId:string;data:WorkspaceData;onClose:()=>void}){
 const [state,action,pending]=useActionState<SaveState,FormData>(saveWorkshopCase,{});
 const [fields,setFields]=useState({
  title:item?.title??'',asset_id:item?.asset_id??assetId??'',kind:item?.kind??'fault',priority:item?.priority??'normal',status:item?.status??'new',
  assignee:item?.assignee??'',planned_start:item?.planned_start??'',due_on:item?.due_on??'',description:item?.description??'',resolution:item?.resolution??'',
  actual_minutes:item?.actual_minutes?.toString()??'',note:''
 });
 const change=(e:React.ChangeEvent<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>)=>setFields(old=>({...old,[e.target.name]:e.target.value}));
 const closed=isClosed(fields.status as CaseStatus);
 const reopening=Boolean(item&&isClosed(item.status)&&!closed);
 return <Drawer title={item?item.title:'Nytt verkstadsärende'} subtitle={item?(item.number??'Arbetsorder')+' · '+(item.source==='humla'?'Skapad i Humla':'Övertagen från Fordonskontrollen'):'Registrera fel, service eller annat arbete'} onClose={onClose}>
  <form action={action} className={styles.editor}>
   <input type="hidden" name="id" value={item?.order_id??requestId}/><input type="hidden" name="intent" value={item?'update':'create'}/><input type="hidden" name="revision" value={item?.revision??''}/>
   <label>Rubrik<input required name="title" value={fields.title} onChange={change} maxLength={200} placeholder="T.ex. Oljeläckage från hydraulslang"/></label>
   <label>Fordon / maskin<select name="asset_id" value={fields.asset_id} onChange={change} required={!item||item.source==='humla'}>
    <option value="">Välj objekt</option>{data.assets.filter(a=>a.selectable||a.id===item?.asset_id).map(a=><option key={a.id} value={a.id}>{a.label}{!a.selectable?' (historiskt)':''}</option>)}
   </select></label>
   <div className={styles.fieldGrid}>
    <label>Typ<select name="kind" value={fields.kind} onChange={change}>{Object.entries(kindLabels).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>
    <label>Prioritet<select name="priority" value={fields.priority} onChange={change}>{Object.entries(priorityLabels).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>
    <label>Status<select name="status" value={fields.status} onChange={change}>{Object.entries(caseStatusLabels).filter(([v])=>item||!isClosed(v as CaseStatus)).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>
    <label>Ansvarig<select name="assignee" value={fields.assignee} onChange={change} required={['planned','in_progress'].includes(fields.status)}><option value="">Ej tilldelad</option>{data.members.filter(m=>m.active||m.id===item?.assignee).map(m=><option key={m.id} value={m.id}>{m.name}{!m.active?' (inaktiv)':''}</option>)}</select></label>
    <label>Planerad start<input name="planned_start" type="date" value={fields.planned_start} onChange={change} required={fields.status==='planned'}/></label>
    <label>Planerat slut<input name="due_on" type="date" min={fields.planned_start||undefined} value={fields.due_on} onChange={change}/></label>
   </div>
   <label>Felbeskrivning / arbetsbeskrivning<textarea name="description" rows={4} maxLength={5000} value={fields.description} onChange={change} placeholder="Beskriv felet och vad som behöver göras."/></label>
   {item&&<><label>Utfört arbete / orsak till avslut<textarea name="resolution" rows={3} maxLength={5000} value={fields.resolution} onChange={change} required={closed} placeholder={closed?'Krävs när jobbet avslutas':'Vad har gjorts hittills?'}/></label>
    <label>Faktisk arbetstid (minuter)<input name="actual_minutes" type="number" min={0} max={100000} step={1} value={fields.actual_minutes} onChange={change}/><small>Egen arbetsnotering – inte automatisk löne- eller ekonomibokföring.</small></label>
   </>}
   {!item&&<><input type="hidden" name="resolution" value=""/><input type="hidden" name="actual_minutes" value=""/></>}
   <label>{reopening?'Kommentar till återöppning (krävs)':'Kommentar till historiken'}<textarea rows={2} name="note" maxLength={5000} required={reopening} value={fields.note} onChange={change}/></label>
   {state.error&&<p className={styles.error} role="alert">{state.error}</p>}
   <div className={styles.formFooter}><button type="button" className={styles.secondary} onClick={onClose}>Stäng</button><button type="submit" className={styles.primary} disabled={pending}>{pending?'Sparar…':item?'Spara ändringar':'Skapa ärende'}</button></div>
  </form>
  {item&&<section className={styles.timeline}><h4>Ändringshistorik</h4>{item.history.map(e=><article key={e.id}>
   <span><strong>{e.actor}</strong> · {timestamp(e.at)}</span><p>{e.kind==='created'?'Skapade ärendet':e.kind==='adopted'?'Tog över arbetsordern':'Sparade ändring'} · {caseStatusLabels[e.status]} · {priorityLabels[e.priority]}</p>
   {e.note&&<p>{e.note}</p>}
   <details><summary>Se sparade uppgifter</summary><dl><dt>Ansvarig</dt><dd>{data.members.find(m=>m.id===e.snapshot.assignee)?.name??'Ej tilldelad'}</dd><dt>Planerat</dt><dd>{safeText(e.snapshot.planned_start)||'–'} – {safeText(e.snapshot.due_on)||'–'}</dd><dt>Ärende</dt><dd>{safeText(e.snapshot.title)}</dd><dt>Utfört arbete</dt><dd>{safeText(e.snapshot.resolution)||'–'}</dd></dl></details>
  </article>)}</section>}
 </Drawer>;
}
function ImportedDetail({item,onClose}:{item:ImportedOrder;onClose:()=>void}){
 const [state,action,pending]=useActionState<SaveState,FormData>(saveWorkshopCase,{});
 return <Drawer title={item.title??'Importerad arbetsorder'} subtitle={'Fordonskontrollen · '+(item.number??'–')} onClose={onClose}>
  <div className={styles.editor}><dl className={styles.facts}><dt>Objekt</dt><dd>{item.asset_label??'Ej kopplat i Humla'}</dd><dt>Planerat start</dt><dd>{date(item.planned_start)}</dd><dt>Planerat slut</dt><dd>{date(item.due_on)}</dd><dt>Avslutad</dt><dd>{date(item.completed_at)}</dd></dl>
   <p className={styles.description}>{item.description||'Ingen arbetsbeskrivning i underlaget.'}</p>
   {!item.completed_at&&<form action={action} className={styles.adopt}>
    <input type="hidden" name="intent" value="adopt"/><input type="hidden" name="id" value={item.id}/>
    <p>Ta över detta jobb som operativt ärende i Humla. Samma Humla-ID och importhistorik behålls. Ändringar i Humla skrivs inte tillbaka till Fordonskontrollen.</p>
    {!item.asset_id&&<p className={styles.error}>Objektkoppling saknas. Välj rätt fordon eller maskin efter övertagandet.</p>}
    {state.error&&<p role="alert" className={styles.error}>{state.error}</p>}
    <button className={styles.primary} type="submit" disabled={pending}>{pending?'Tar över…':'Ta över i Humla'}</button>
   </form>}
  </div>
 </Drawer>;
}
export function OperationalWorkspace({data,today,requestId,initialCase,saved}:{data:WorkspaceData;today:string;requestId:string;initialCase?:string;saved:boolean}){
 const [tab,setTab]=useState<Tab>('board'),[query,setQuery]=useState(''),[owner,setOwner]=useState('all'),[assetType,setAssetType]=useState('all');
 const [caseId,setCaseId]=useState<string|undefined>(initialCase),[importId,setImportId]=useState<string>(),[assetId,setAssetId]=useState<string>(),[create,setCreate]=useState(false),[createAsset,setCreateAsset]=useState<string>();
 const [showSaved,setShowSaved]=useState(saved);
 const names=useMemo(()=>new Map(data.members.map(m=>[m.id,m.name])),[data.members]);
 const active=data.cases.filter(c=>!isClosed(c.status));
 const legacy=data.imported.filter(o=>!o.completed_at);
 const filtered=data.cases.filter(c=>(owner==='all'||(owner==='unassigned'?!c.assignee:c.assignee===owner))&&matchesText([c.title,c.description,c.asset_label,c.number,names.get(c.assignee??''),kindLabels[c.kind]],query));
 const filteredImports=data.imported.filter(o=>matchesText([o.title,o.description,o.asset_label,o.number],query));
 const current=data.cases.find(c=>c.order_id===caseId);
 const selectedImport=data.imported.find(o=>o.id===importId);
 const asset=data.assets.find(a=>a.id===assetId);
 const close=()=>{setCaseId(undefined);setImportId(undefined);setCreate(false);setShowSaved(false);};
 const open=(id:string)=>{close();setCaseId(id)};
 const openImport=(id:string)=>{close();setImportId(id)};
 const newCase=(id?:string)=>{close();setCreateAsset(id);setCreate(true)};
 const navigate=(id:Tab)=>{setTab(id);setQuery('');setOwner('all');setAssetId(undefined);close()};
 const sorted=(items:WorkshopCase[])=>items.slice().sort(compareCases);
 const renderCase=(c:WorkshopCase)=><CaseCard key={c.order_id} item={c} today={today} memberName={names.get(c.assignee??'')??''} onOpen={()=>open(c.order_id)}/>;
 const renderImport=(o:ImportedOrder)=><ImportCard key={o.id} item={o} today={today} onOpen={()=>openImport(o.id)}/>;
 return <>
  <div className={styles.header}><div><h2>Verkstadens arbetsyta</h2><p>Planera, fördela och följ arbetet från felanmälan till avslut.</p></div><button className={styles.primary} onClick={()=>newCase()} type="button"><Plus size={18}/> Nytt ärende</button></div>
  {showSaved&&<div className={styles.success} role="status"><CheckCircle2 size={18}/> Ärendet är sparat i Humla.<button onClick={()=>setShowSaved(false)} type="button" aria-label="Stäng meddelande"><X size={16}/></button></div>}
  <div className={styles.metrics}>
   <article><span>Öppna i Humla</span><strong>{active.length}</strong><small>Aktiva egna ärenden</small></article>
   <article data-tone="danger"><span>Akuta / höga</span><strong>{active.filter(c=>c.priority==='critical'||c.priority==='high').length}</strong><small>{active.filter(c=>isLate(c,today)).length} med passerat slutdatum</small></article>
   <article data-tone="blue"><span>Pågående</span><strong>{active.filter(c=>c.status==='in_progress').length}</strong><small>{active.filter(c=>c.status==='waiting').length} väntar</small></article>
   <article><span>Importerade öppna</span><strong>{legacy.length}</strong><small>Att ta över eller följa upp</small></article>
  </div>
  <nav className={styles.tabs} aria-label="Verkstadens arbetsytor">{tabs.map(t=><button type="button" key={t.id} data-active={tab===t.id} aria-pressed={tab===t.id} onClick={()=>navigate(t.id)}><t.icon size={17}/>{t.label}{t.id==='import'&&<b>{legacy.length}</b>}</button>)}</nav>
  <div className={styles.toolbar}><label className={styles.search}><Search size={18}/><input aria-label="Sök" placeholder={tab==='assets'?'Sök regnr, maskin eller modell…':'Sök fordon, order, arbete…'} value={query} onChange={e=>setQuery(e.target.value)}/></label>
   {tab==='board'&&<select aria-label="Filtrera ansvarig" value={owner} onChange={e=>setOwner(e.target.value)}><option value="all">Alla ansvariga</option><option value="unassigned">Ej tilldelade</option>{data.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>}
   {tab==='assets'&&<select aria-label="Typ av objekt" value={assetType} onChange={e=>setAssetType(e.target.value)}><option value="all">Alla objekt</option><option value="Vehicle">Fordon</option><option value="Unit">Maskiner / enheter</option></select>}
  </div>
  {tab==='board'&&<>
   {legacy.length>0&&<div className={styles.importNotice}><AlertTriangle size={20}/><div><strong>{legacy.length} importerade öppna arbetsordrar</strong><small>Befintliga order från Fordonskontrollen. Ta över dem i Humla när ni vill arbeta vidare här.</small></div><button className={styles.secondary} onClick={()=>navigate('import')}>Visa order <ChevronRight size={16}/></button></div>}
   <section className={styles.lanes} aria-label="Arbetsflöde">{caseStages.map(stage=>{
    const rows=sorted(filtered.filter(c=>c.status===stage.id));
    return <section key={stage.id} className={styles.lane} data-lane={stage.id}><div className={styles.laneHead}><div><h4>{stage.label}</h4><small>{stage.note}</small></div><b>{rows.length}</b></div><div className={styles.cards}>{rows.length?rows.map(renderCase):<p className={styles.empty}>Inga ärenden i gruppen</p>}</div></section>
   })}</section>
  </>}
  {tab==='import'&&<section className={styles.board}><div className={styles.toolbar}><div><h3>Öppna arbetsordrar från Fordonskontrollen</h3><p>Öppna ett kort och ta över ordern. Avslutade order finns i historiken.</p></div><strong>{filteredImports.filter(o=>!o.completed_at).length} jobb</strong></div><div className={styles.listGrid}>{filteredImports.filter(o=>!o.completed_at).map(renderImport)}</div>{!filteredImports.some(o=>!o.completed_at)&&<p className={styles.empty}>Inga öppna importerade order i urvalet.</p>}</section>}
  {tab==='assets'&&<section className={styles.board}>
   <div className={styles.toolbar}><div><h3>Register från Humla Hub</h3><p>Öppna objekt för arbetsorder och servicehistorik.</p></div><strong>{data.assets.filter(a=>a.selectable).length} valbara</strong></div>
   {asset?<AssetDetail asset={asset} data={data} renderCase={renderCase} renderImport={renderImport} onBack={()=>setAssetId(undefined)} onNew={()=>newCase(asset.id)}/>:<div className={styles.assetGrid}>{data.assets.filter(a=>(assetType==='all'||a.type===assetType)&&matchesText([a.label,a.reference,a.make,a.model,a.department],query)).map(a=>{
    const count=active.filter(c=>c.asset_id===a.id).length+legacy.filter(c=>c.asset_id===a.id).length;
    return <button className={styles.asset} key={a.id} onClick={()=>setAssetId(a.id)}><span className={styles.assetIcon}><Truck size={23}/></span><span><strong>{a.label}</strong><small>{a.type==='Vehicle'?'Fordon':'Maskin / enhet'}{a.department?' · '+a.department:''}{!a.selectable?' · Historiskt':''}</small><span className={count?styles.overdue:styles.muted}>{count} öppna jobb</span></span><ChevronRight size={18}/></button>
   })}</div>}
  </section>}
  {tab==='history'&&<section className={styles.board}><h3>Avslutade i Humla</h3><div className={styles.listGrid}>{filtered.filter(c=>isClosed(c.status)).sort((a,b)=>(b.completed_at??'').localeCompare(a.completed_at??'')).map(renderCase)}</div>{!filtered.some(c=>isClosed(c.status))&&<p className={styles.empty}>Inga avslutade Humla-ärenden i urvalet.</p>}
   <h3>Historiska arbetsordrar · Fordonskontrollen</h3><div className={styles.listGrid}>{filteredImports.filter(o=>o.completed_at).map(renderImport)}</div></section>}
  {create&&<CaseEditor key={'new:'+createAsset} data={data} requestId={requestId} assetId={createAsset} onClose={close}/>}
  {current&&<CaseEditor key={current.order_id+':'+current.revision} item={current} data={data} requestId={requestId} onClose={close}/>}
  {selectedImport&&<ImportedDetail key={selectedImport.id} item={selectedImport} onClose={close}/>}
 </>;
}
function AssetDetail({asset,data,renderCase,renderImport,onBack,onNew}:{asset:Asset;data:WorkspaceData;renderCase:(c:WorkshopCase)=>React.ReactNode;renderImport:(o:ImportedOrder)=>React.ReactNode;onBack:()=>void;onNew:()=>void}){
 const cases=data.cases.filter(c=>c.asset_id===asset.id);
 const imported=data.imported.filter(o=>o.asset_id===asset.id);
 return <section className={styles.assetDetail}>
  <header className={styles.toolbar}><button className={styles.secondary} onClick={onBack}>← Alla objekt</button>{asset.selectable&&<button className={styles.primary} onClick={onNew}><Plus size={17}/> Nytt jobb på objektet</button>}</header>
  <h3>{asset.label}</h3><dl className={styles.assetFacts}><div><dt>Referens</dt><dd>{asset.reference||'–'}</dd></div><div><dt>Typ</dt><dd>{asset.type==='Vehicle'?'Fordon':'Maskin / enhet'}</dd></div><div><dt>Avdelning</dt><dd>{asset.department||'–'}</dd></div><div><dt>Senast importerat mätarvärde</dt><dd>{asset.meter||'–'} {asset.meter&&asset.meter_type}</dd></div></dl>
  <h4>Öppna jobb</h4><div className={styles.listGrid}>{cases.filter(c=>!isClosed(c.status)).map(renderCase)}{imported.filter(c=>!c.completed_at).map(renderImport)}</div>{!cases.some(c=>!isClosed(c.status))&&!imported.some(c=>!c.completed_at)&&<p className={styles.empty}>Inga öppna jobb.</p>}
  <h4>Historik</h4><div className={styles.listGrid}>{cases.filter(c=>isClosed(c.status)).map(renderCase)}{imported.filter(c=>c.completed_at).map(renderImport)}</div>{!cases.some(c=>isClosed(c.status))&&!imported.some(c=>c.completed_at)&&<p className={styles.empty}>Ingen avslutad arbetsorder i underlaget.</p>}
 </section>;
}
