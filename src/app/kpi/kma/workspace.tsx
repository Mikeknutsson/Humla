'use client';

import {useMemo,useState,useTransition,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {
  AlertCircle,AlertTriangle,CalendarDays,Check,CheckCircle2,ChevronRight,ClipboardCheck,
  ClipboardList,Clock3,FileWarning,Leaf,MapPin,Plus,Search,ShieldCheck,Truck,X,
} from 'lucide-react';
import {createKmaReport,updateKmaReport} from './actions';
import styles from './kma.module.css';

type ChecklistResult='ok'|'brist'|'ej_aktuell'|'ej_kontrollerad';
type ChecklistItem={label:string;result:ChecklistResult;comment:string};
type KmaKind='avvikelse'|'tillbud'|'riskobservation'|'miljohandelse'|'skyddsrond'|'egenkontroll';
type KmaStatus='ny'|'pagar'|'atgardad'|'stangd';
type Severity='lag'|'medel'|'hog'|'kritisk';

export type KmaReport={
  id:string;kind:KmaKind;title:string;description:string;occurred_on:string;project_ref:string;
  site:string;vehicle_ref:string;severity:Severity;status:KmaStatus;checklist:ChecklistItem[];
  action_plan:string;responsible:string;due_on:string|null;created_at:string;updated_at:string;
  reported_by:string;closed_at:string|null;
};
const types:{id:KmaKind;name:string;hint:string}[]=[
  {id:'avvikelse',name:'Avvikelse',hint:'Fel i kvalitet, rutin eller utförande'},
  {id:'tillbud',name:'Tillbud',hint:'Händelse som kunde orsakat skada'},
  {id:'riskobservation',name:'Riskobservation',hint:'Upptäckt risk innan något hänt'},
  {id:'miljohandelse',name:'Miljöhändelse',hint:'Spill, utsläpp, avfall eller störning'},
  {id:'skyddsrond',name:'Skyddsrond',hint:'Kontroll av arbetsmiljö och säkerhet'},
  {id:'egenkontroll',name:'Egenkontroll',hint:'Kontroll av utfört arbete'},
];
const inspectionTemplates:Partial<Record<KmaKind,string[]>>={
  skyddsrond:[
    'Ordning och reda på arbetsplatsen','Skyddsutrustning och personlig säkerhet',
    'Fordonsrörelser och trafiksäkerhet','Maskiner, redskap och skyddsanordningar',
    'Arbete på höjd och fallrisker','Buller, damm och ventilation',
    'Brand, utrymning och första hjälpen','Kemikalier, drivmedel och spillberedskap',
  ],
  egenkontroll:[
    'Arbete utfört enligt uppdrag och handlingar','Material och leveranser kontrollerade',
    'Mätning och kontroll av utfört arbete','Maskiner och utrustning kontrollerade',
    'Avfall och restmaterial hanterat korrekt','Avvikelser och dokumentation genomgångna',
  ],
};
const statusText:Record<KmaStatus,string>={ny:'Ny',pagar:'Pågår',atgardad:'Åtgärdad',stangd:'Stängd'};
const severityText:Record<Severity,string>={lag:'Låg',medel:'Medel',hog:'Hög',kritisk:'Kritisk'};
const kindText=(kind:KmaKind)=>types.find(t=>t.id===kind)?.name??kind;
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'});
const dateText=(value:string|null)=>value?value.slice(0,10):'—';
const isInspection=(kind:KmaKind)=>kind==='skyddsrond'||kind==='egenkontroll';
const isOverdue=(r:KmaReport)=>Boolean(r.due_on&&r.due_on<today()&&r.status!=='stangd');

export function KmaWorkspace({initialReports,canManage,userId,loadError}:{
  initialReports:KmaReport[];canManage:boolean;userId:string;loadError:string|null;
}) {
  const router=useRouter();
  const [pending,startTransition]=useTransition();
  const [creating,setCreating]=useState(false);
  const [kind,setKind]=useState<KmaKind>('avvikelse');
  const [checklist,setChecklist]=useState<ChecklistItem[]>([]);
  const [query,setQuery]=useState('');
  const [kindFilter,setKindFilter]=useState('alla');
  const [statusFilter,setStatusFilter]=useState('oppna');
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [actionError,setActionError]=useState('');
  const selected=initialReports.find(r=>r.id===selectedId)??null;
  const counts={
    open:initialReports.filter(r=>r.status!=='stangd').length,
    overdue:initialReports.filter(isOverdue).length,
    critical:initialReports.filter(r=>r.status!=='stangd'&&(r.severity==='hog'||r.severity==='kritisk')).length,
    closed:initialReports.filter(r=>r.status==='stangd').length,
  };
  const filtered=useMemo(()=>initialReports.filter(r=>{
    if(kindFilter!=='alla'&&r.kind!==kindFilter)return false;
    if(statusFilter==='oppna'&&r.status==='stangd')return false;
    if(statusFilter==='stangd'&&r.status!=='stangd')return false;
    const s=query.toLowerCase().trim();
    return !s||[r.title,r.description,r.project_ref,r.site,r.vehicle_ref,kindText(r.kind)]
      .some(value=>value.toLowerCase().includes(s));
  }),[initialReports,kindFilter,statusFilter,query]);

  function chooseKind(value:KmaKind){
    setKind(value);
    setChecklist((inspectionTemplates[value]??[]).map(label=>({label,result:'ej_kontrollerad',comment:''})));
  }
  function changeCheck(index:number,field:'result'|'comment',value:string){
    setChecklist(items=>items.map((item,i)=>i===index?{...item,[field]:value}:item));
  }
  function onCreate(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');setMessage('');
    const form=new FormData(e.currentTarget);
    form.set('kind',kind);
    form.set('checklist',JSON.stringify(isInspection(kind)?checklist:[]));
    startTransition(async()=>{
      const result=await createKmaReport(form);
      if(!result.ok){setError(result.error);return;}
      setCreating(false);setMessage('Registreringen har sparats.');chooseKind('avvikelse');
      setStatusFilter('alla');router.refresh();
    });
  }
  function onUpdate(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(!selected)return;
    const form=new FormData(e.currentTarget);
    form.set('id',selected.id);
    setActionError('');setMessage('');
    startTransition(async()=>{
      const result=await updateKmaReport(form);
      if(!result.ok){setActionError(result.error);return;}
      setMessage('Åtgärden har uppdaterats.');router.refresh();
    });
  }
  return <div className={styles.page}>
    <div className={styles.intro}>
      <div>
        <span className={styles.eyebrow}>KVALITET · MILJÖ · ARBETSMILJÖ</span>
        <h2>Tryggare arbete. Bättre uppföljning.</h2>
        <p>Registrera i fält och följ upp avvikelser, tillbud och kontroller i samma arbetsyta.</p>
      </div>
      <button type="button" className={styles.primary} onClick={()=>{
        setCreating(v=>!v);setSelectedId(null);setError('');setMessage('');
      }}>{creating?<><X size={17}/>Stäng formulär</>:<><Plus size={18}/>Ny registrering</>}</button>
    </div>

    <div className={styles.metrics}>
      <div className={styles.metric}><span><ClipboardList size={18}/>Öppna ärenden</span><strong>{counts.open}</strong><small>Behöver följas upp</small></div>
      <div className={styles.metric}><span><Clock3 size={18}/>Förfallna</span><strong>{counts.overdue}</strong><small>Passerat åtgärdsdatum</small></div>
      <div className={styles.metric}><span><AlertTriangle size={18}/>Hög prioritet</span><strong>{counts.critical}</strong><small>Hög eller kritisk</small></div>
      <div className={styles.metric}><span><CheckCircle2 size={18}/>Stängda</span><strong>{counts.closed}</strong><small>Avslutade registreringar</small></div>
    </div>
    {loadError&&<div role="alert" className={styles.error}><AlertCircle size={17}/>{loadError}</div>}
    {message&&<div role="status" className={styles.success}><Check size={17}/>{message}</div>}

    {creating?<section className={styles.formCard}>
      <div className={styles.sectionHeading}><div><span className={styles.eyebrow}>NY REGISTRERING</span><h3>Vad vill du rapportera?</h3></div></div>
      <div className={styles.typeGrid}>
        {types.map(t=><button type="button" key={t.id} onClick={()=>chooseKind(t.id)}
          className={kind===t.id?styles.typeSelected:styles.typeButton} aria-pressed={kind===t.id}>
          <span>{t.name}</span><small>{t.hint}</small>
        </button>)}
      </div>
      <form onSubmit={onCreate} className={styles.form}>
        <div className={styles.twoCols}>
          <label>Rubrik <span>*</span><input name="title" required minLength={3} maxLength={160} placeholder="Kort rubrik" /></label>
          <label>Datum <span>*</span><input name="occurred_on" type="date" defaultValue={today()} required /></label>
          <label>Arbetsplats / plats<input name="site" maxLength={200} placeholder="Ex. Pukavik, arbetsområde" /></label>
          <label>Projekt / ordernummer<input name="project_ref" maxLength={100} placeholder="Ex. projekt i Next eller Workify" /></label>
          <label>Fordon / maskin (valfritt)<input name="vehicle_ref" maxLength={40} placeholder="Registreringsnummer eller internnummer" /></label>
          <label>Prioritet<select name="severity" defaultValue="medel">
            <option value="lag">Låg</option><option value="medel">Medel</option><option value="hog">Hög</option><option value="kritisk">Kritisk – kräver omedelbar hantering</option>
          </select></label>
        </div>
        <label>Beskrivning {!isInspection(kind)&&<span>*</span>}
          <textarea name="description" rows={4} maxLength={4000} required={!isInspection(kind)}
            placeholder={isInspection(kind)?'Anteckningar om kontrollen (valfritt)':'Vad hände, var och vilka risker eller konsekvenser finns?'}/>
        </label>
        {isInspection(kind)&&<div className={styles.checkSection}>
          <h3>{kind==='skyddsrond'?'Skyddsrondens kontrollpunkter':'Egenkontrollens kontrollpunkter'}</h3>
          <p>Markera varje kontrollpunkt. Skriv vad som behöver åtgärdas när du väljer Brist.</p>
          {checklist.map((item,i)=><div className={styles.checkRow} key={item.label}>
            <strong>{i+1}. {item.label}</strong>
            <select aria-label={'Resultat: '+item.label} value={item.result} onChange={e=>changeCheck(i,'result',e.target.value)}>
              <option value="ej_kontrollerad">Välj resultat</option><option value="ok">OK</option>
              <option value="brist">Brist</option><option value="ej_aktuell">Ej aktuell</option>
            </select>
            {item.result==='brist'&&<textarea value={item.comment} rows={2} placeholder="Beskriv bristen och nödvändig åtgärd"
              aria-label={'Kommentar: '+item.label} onChange={e=>changeCheck(i,'comment',e.target.value)} required/>}
          </div>)}
        </div>}
        {error&&<div role="alert" className={styles.error}>{error}</div>}
        <div className={styles.formActions}>
          <button type="button" className={styles.secondary} onClick={()=>setCreating(false)}>Avbryt</button>
          <button type="submit" className={styles.primary} disabled={pending}>{pending?'Sparar…':'Spara registrering'}<Check size={16}/></button>
        </div>
      </form>
    </section>:<div className={styles.workspaceGrid}>
      <section className={styles.listCard}>
        <div className={styles.sectionHeading}><div><span className={styles.eyebrow}>RAPPORTER & ÅTGÄRDER</span><h3>Registreringar</h3></div>
          <span className={styles.results}>{filtered.length} av {initialReports.length}</span></div>
        <div className={styles.filters}>
          <label className={styles.search}><Search size={16}/><input aria-label="Sök rapporter" placeholder="Sök projekt, plats, fordon…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
          <select aria-label="Filtrera rapporttyp" value={kindFilter} onChange={e=>setKindFilter(e.target.value)}><option value="alla">Alla typer</option>{types.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <select aria-label="Filtrera status" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="oppna">Öppna</option><option value="alla">Alla statusar</option><option value="stangd">Stängda</option></select>
        </div>
        <div className={styles.reportList}>
          {!filtered.length?<div className={styles.empty}><ClipboardCheck size={32}/><h3>Inga registreringar i urvalet</h3><p>Registrera en händelse eller ändra filtreringen.</p></div>:
          filtered.map(r=><button key={r.id} type="button" onClick={()=>{setSelectedId(r.id);setActionError('');setMessage('');}}
            className={selectedId===r.id?styles.reportActive:styles.reportRow}>
            <div className={styles.reportIcon}>{r.kind==='miljohandelse'?<Leaf size={19}/>:isInspection(r.kind)?<ShieldCheck size={19}/>:r.kind==='tillbud'?<AlertTriangle size={19}/>:<FileWarning size={19}/>}</div>
            <div className={styles.reportInfo}><div className={styles.reportTop}><span>{kindText(r.kind)}</span><span>{dateText(r.occurred_on)}</span></div>
              <strong>{r.title}</strong><small>{[r.project_ref,r.site,r.vehicle_ref].filter(Boolean).join(' · ')||'Ingen plats eller projekt angivet'}</small>
              <div className={styles.tags}><span className={styles['state_'+r.status]}>{statusText[r.status]}</span><span className={styles['priority_'+r.severity]}>{severityText[r.severity]}</span>{isOverdue(r)&&<span className={styles.overdue}>Förfallen</span>}</div>
            </div><ChevronRight size={17} className={styles.chevron}/></button>)}
        </div>
      </section>
      <aside className={styles.detailCard}>
        {selected?<div className={styles.detail}>
          <div className={styles.detailHeader}><div><span className={styles.eyebrow}>{kindText(selected.kind).toUpperCase()}</span><h3>{selected.title}</h3></div>
            <button type="button" className={styles.iconButton} onClick={()=>setSelectedId(null)} aria-label="Stäng ärende"><X size={18}/></button></div>
          <div className={styles.tags}><span className={styles['state_'+selected.status]}>{statusText[selected.status]}</span><span className={styles['priority_'+selected.severity]}>{severityText[selected.severity]}</span></div>
          <div className={styles.detailFacts}>
            <div><CalendarDays size={16}/><span>Händelsedatum</span><strong>{dateText(selected.occurred_on)}</strong></div>
            <div><MapPin size={16}/><span>Plats</span><strong>{selected.site||'Ej angiven'}</strong></div>
            <div><ClipboardList size={16}/><span>Projekt/order</span><strong>{selected.project_ref||'Ej angivet'}</strong></div>
            <div><Truck size={16}/><span>Fordon/maskin</span><strong>{selected.vehicle_ref||'Ej angivet'}</strong></div>
          </div>
          {selected.description&&<div className={styles.detailSection}><h4>Beskrivning</h4><p>{selected.description}</p></div>}
          {selected.checklist.length>0&&<div className={styles.detailSection}><h4>Kontrollpunkter</h4>{selected.checklist.map((item,i)=><div className={styles.checkResult} key={i}>
            <strong>{item.label}</strong><span>{item.result==='ok'?'OK':item.result==='brist'?'Brist':'Ej aktuell'}</span>
            {item.comment&&<p>{item.comment}</p>}</div>)}</div>}
          <div className={styles.detailSection}><h4>Åtgärdsuppföljning</h4>
            {canManage&&selected.status!=='stangd'?<form key={selected.id+'-'+selected.updated_at} onSubmit={onUpdate} className={styles.form}>
              <label>Status<select name="status" defaultValue={selected.status}>
                {(['ny','pagar','atgardad','stangd'] as KmaStatus[]).map(s=><option key={s} value={s}>{statusText[s]}</option>)}
              </select></label>
              <label>Ansvarig<input name="responsible" maxLength={160} defaultValue={selected.responsible||''} placeholder="Person eller funktion"/></label>
              <label>Åtgärd / uppföljning<textarea name="action_plan" rows={4} maxLength={4000} defaultValue={selected.action_plan||''} placeholder="Beskriv åtgärd och genomförande"/></label>
              <label>Åtgärd klar senast<input name="due_on" type="date" defaultValue={selected.due_on||''}/></label>
              {actionError&&<div role="alert" className={styles.error}>{actionError}</div>}
              <button type="submit" className={styles.primary} disabled={pending}>{pending?'Sparar…':'Spara uppföljning'}</button>
              <small>Stängda rapporter är låsta för ändringar.</small>
            </form>:<div className={styles.readOnly}>
              <p><b>Ansvarig:</b> {selected.responsible||'Ej utsedd'}</p>
              <p><b>Åtgärd:</b> {selected.action_plan||'Ingen åtgärd registrerad'}</p>
              <p><b>Åtgärdsdatum:</b> {dateText(selected.due_on)}</p>
              {selected.reported_by===userId&&<small>Din rapport kan följas upp av behörig arbetsledare.</small>}
            </div>}
          </div>
        </div>:<div className={styles.noSelection}><ShieldCheck size={36}/><h3>Välj en registrering</h3><p>Öppna ett ärende för att läsa detaljer, granska kontroller och följa upp åtgärder.</p></div>}
      </aside>
    </div>}
  </div>;
}
