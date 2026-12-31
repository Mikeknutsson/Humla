'use client';
import Link from 'next/link';
import {useActionState,useState} from 'react';
import {CalendarClock,ClipboardCheck,Gauge,Search,Plus} from 'lucide-react';
import type {Asset} from '@/lib/hub/workshop-workspace';
import {matchesText} from '@/lib/hub/workshop-workspace';
import {saveMaintenance,type SaveState} from './actions';
import styles from './workspace.module.css';

type Plan={id:string;asset_id:string;label:string;title:string;kind:'service'|'inspection'|'control';due_on:string|null;meter_type:string|null;due_meter:number|null;interval_months:number|null;interval_meter:number|null;warning_days:number;warning_meter:number;note:string;active:boolean;state:'due'|'soon'|'unknown'|'scheduled'|'inactive';reading_value:number|null;recorded_at:string|null;pending_order_id:string|null;order_status:string|null;revision:number;last_completed:string|null};
type Evidence={object_id:string;label:string;title:string;due_on:string|null;recorded_at:string;source:string;prohibited:string|null;followup:string|null};
type Meter={vehicle_id:string;label:string;reading_type:string;reading_value:number;recorded_at:string};
type Event={id:number;plan_id:string;operation:string;created_at:string;note:string;snapshot:Record<string,unknown>};
export type MaintenanceData={plans:Plan[];evidence:Evidence[];meters:Meter[];history:Event[]};
const kinds={service:'Service',inspection:'Besiktning',control:'Kontroll'};
const states={due:'Förfallet / uppnått',soon:'Snart dags',unknown:'Mätarställning saknas',scheduled:'Planerat',inactive:'Avslutat / pausat'};
const rank={due:0,soon:1,unknown:2,scheduled:3,inactive:4};
const metric=(type:string|null)=>type==='engine_hours'?'h':'km';
const amount=(n:number|null)=>n==null?'—':new Intl.NumberFormat('sv-SE',{maximumFractionDigits:1}).format(n);
const day=(value:string|null)=>value?value.slice(0,10):'—';
const eventLabel:Record<string,string>={create:'Skapad',update:'Ändrad',order:'Arbetsorder skapad',complete:'Utfört registrerat',pause:'Pausad'};

function PlanForm({plan,assets,id,initial,close}:{plan?:Plan;assets:Asset[];id:string;initial?:Evidence;close:()=>void}){
 const [state,action,pending]=useActionState<SaveState,FormData>(saveMaintenance,{});
 const [meterType,setMeterType]=useState(plan?.meter_type??'');
 return <form action={action} className={styles.maintenanceForm}>
  <h3>{plan?'Ändra underhållsplan':'Ny underhållsplan'}</h3>
  <input type="hidden" name="id" value={plan?.id??id}/><input type="hidden" name="intent" value={plan?'update':'create'}/><input type="hidden" name="revision" value={plan?.revision??''}/>
  <div className={styles.formgrid}>
   <label>Fordon / maskin<select name="asset_id" required defaultValue={plan?.asset_id??initial?.object_id??''}><option value="">Välj objekt</option>{assets.filter(a=>a.selectable||a.id===plan?.asset_id).map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
   <label>Typ<select name="kind" defaultValue={plan?.kind??(initial?'inspection':'service')}>{Object.entries(kinds).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <label className={styles.fullField}>Vad ska göras?<input required name="title" maxLength={200} defaultValue={plan?.title??initial?.title??''} placeholder="Ex. årskontroll, 500 h-service"/></label>
   <label>Nästa datum<input name="due_on" type="date" defaultValue={plan?.due_on??initial?.due_on??''}/></label>
   <label>Påminn före (dagar)<input name="warning_days" type="number" min={0} max={365} defaultValue={plan?.warning_days??30}/></label>
   <label>Mätartyp<select name="meter_type" value={meterType} onChange={e=>setMeterType(e.target.value)}><option value="">Ingen</option><option value="odometer_km">Kilometer</option><option value="engine_hours">Drifttimmar</option></select></label>
   {meterType&&<><label>Nästa mätargräns ({metric(meterType)})<input name="due_meter" required type="number" step="0.1" min={0} defaultValue={plan?.due_meter??''}/></label><label>Påminn före ({metric(meterType)})<input name="warning_meter" type="number" step="0.1" min={0} defaultValue={plan?.warning_meter??0}/></label><label>Upprepa var ({metric(meterType)})<input name="interval_meter" type="number" step="0.1" min="0.1" defaultValue={plan?.interval_meter??''}/></label></>}
   <label>Upprepa var (månader)<input name="interval_months" type="number" min={1} max={120} defaultValue={plan?.interval_months??''}/></label>
   <label className={styles.fullField}>Instruktion / underlag<textarea name="note" maxLength={5000} rows={3} defaultValue={plan?.note??(initial?'Källa: '+initial.source+' · '+day(initial.recorded_at):'')}/></label>
  </div>
  <p className={styles.help}>Ange minst datum eller mätargräns. Om återkommande intervall saknas gäller gränsen en gång. Registeruppgifter ändras inte av planen.</p>
  {state.error&&<p role="alert" className={styles.formError}>{state.error}</p>}
  <div className={styles.formButtons}><button type="button" onClick={close}>Stäng</button><button className={styles.primary} disabled={pending}>{pending?'Sparar…':'Spara plan'}</button></div>
 </form>
}

function PlanAction({plan,intent,today,close}:{plan:Plan;intent:'order'|'complete'|'pause';today:string;close:()=>void}){
 const [state,action,pending]=useActionState<SaveState,FormData>(saveMaintenance,{});
 return <form action={action} className={styles.maintenanceForm}>
  <h3>{intent==='order'?'Skapa arbetsorder':intent==='complete'?'Registrera utförd åtgärd':'Pausa plan'} · {plan.label}</h3>
  <input type="hidden" name="id" value={plan.id}/><input type="hidden" name="revision" value={plan.revision}/><input type="hidden" name="intent" value={intent}/>
  <p>{plan.title}</p>
  {intent==='complete'&&<div className={styles.formgrid}><label>Utfört datum<input type="date" name="performed_on" required max={today} defaultValue={today}/></label>{plan.interval_meter!=null&&<label>Faktisk mätarställning ({metric(plan.meter_type)})<input name="performed_meter" type="number" step="0.1" min={0} required/></label>}</div>}
  {intent!=='order'&&<label>{intent==='complete'?'Utfört arbete och dokumentation (ex. protokollreferens)':'Anledning'}<textarea required name="note" rows={3} maxLength={5000}/></label>}
  <p className={styles.help}>{intent==='order'?'En ny arbetsorder hamnar i Inkommet. Planen behålls tills utfört registreras.':intent==='complete'?'Nästa återkommande gräns räknas från det faktiskt utförda datumet och eventuell mätarställning. Det här ändrar inte myndighetsuppgifter.':'Planen finns kvar med sin historik.'}</p>
  {state.error&&<p role="alert" className={styles.formError}>{state.error}</p>}
  <div className={styles.formButtons}><button type="button" onClick={close}>Avbryt</button><button className={styles.primary} disabled={pending}>{pending?'Sparar…':'Bekräfta'}</button></div>
 </form>
}

export function MaintenanceWorkspace({data,assets,today,id,initialPlan,saved}:{data:MaintenanceData;assets:Asset[];today:string;id:string;initialPlan?:string;saved:boolean}){
 const [query,setQuery]=useState(''),[view,setView]=useState<'plans'|'evidence'|'meters'>('plans'),[filter,setFilter]=useState('all');
 const [selected,setSelected]=useState<string|undefined>(initialPlan),[edit,setEdit]=useState(false),[create,setCreate]=useState(false),[fromEvidence,setFromEvidence]=useState<Evidence|undefined>(),[intent,setIntent]=useState<'order'|'complete'|'pause'|undefined>();
 const plan=data.plans.find(p=>p.id===selected);
 function close(){setEdit(false);setCreate(false);setIntent(undefined);setFromEvidence(undefined)}
 const plans=data.plans.filter(p=>matchesText([p.label,p.title,kinds[p.kind]],query)&&(filter==='all'||p.state===filter)).sort((a,b)=>rank[a.state]-rank[b.state]||(a.due_on??'9999').localeCompare(b.due_on??'9999'));
 const evidence=data.evidence.filter(e=>matchesText([e.label,e.title,e.source],query));
 const meters=data.meters.filter(m=>matchesText([m.label,m.reading_type==='engine_hours'?'Drifttimmar':'Kilometer'],query));
 const due=data.plans.filter(p=>p.state==='due').length,soon=data.plans.filter(p=>p.state==='soon').length,official=data.evidence.filter(e=>e.prohibited==='true'||(e.followup&&e.followup<=today)||(e.due_on&&e.due_on<=today)).length;
 return <>
  <div className={styles.header}><div><h2>Service & kontroller</h2><p>Underhållsplaner, registerunderlag och senast inlästa mätarvärden.</p></div><button className={styles.primary} onClick={()=>{close();setCreate(true);setView('plans')}}><Plus size={16}/> Ny plan</button></div>
  <div className={styles.metrics}>
   <article data-tone="danger"><span>Förfallna planer</span><strong>{due}</strong><small>Datum eller mätargräns uppnådd</small></article>
   <article><span>Snart dags</span><strong>{soon}</strong><small>Enligt planens påminnelsegräns</small></article>
   <article data-tone="danger"><span>Register – uppmärksamhet</span><strong>{official}</strong><small>Datum passerat eller uppgift om körförbud</small></article>
   <article data-tone="blue"><span>Objekt med mätarvärde</span><strong>{new Set(data.meters.map(m=>m.vehicle_id)).size}</strong><small>Senast inlästa km eller timmar</small></article>
  </div>
  {saved&&<div className={styles.message} role="status">Ändringen är sparad.</div>}
  <section className={styles.board}>
   <div className={styles.moduleTabs} aria-label="Underhållsvy">{([{id:'plans',label:'Egna underhållsplaner',icon:CalendarClock},{id:'evidence',label:'Besiktning & intyg',icon:ClipboardCheck},{id:'meters',label:'Mätarställningar',icon:Gauge}] as const).map(v=><button key={v.id} className={view===v.id?styles.moduleActive:''} onClick={()=>{close();setView(v.id);setQuery('')}}><v.icon size={16}/>{v.label}</button>)}</div>
   <div className={styles.toolbar}><label className={styles.search}><Search size={16}/><input aria-label="Sök" placeholder="Sök fordon, maskin eller åtgärd" value={query} onChange={e=>setQuery(e.target.value)}/></label>{view==='plans'&&<select aria-label="Planstatus" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Alla statusar</option>{Object.entries(states).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>}</div>
   {view==='plans'&&<div className={styles.maintenanceRows}>{plans.length===0&&<p className={styles.help}>Inga planer i urvalet. Skapa en plan för service, besiktning eller kontroll.</p>}{plans.map(p=><button key={p.id} className={styles.maintenanceRow} data-selected={p.id===selected} onClick={()=>{close();setSelected(p.id)}}><span><strong>{p.label}</strong><small>{p.title} · {kinds[p.kind]}</small></span><span>{day(p.due_on)}<small>{p.due_meter!=null?amount(p.due_meter)+' '+metric(p.meter_type):''}</small></span><span className={styles.planStatus} data-state={p.state}>{states[p.state]}</span></button>)}</div>}
   {view==='evidence'&&<><p className={styles.help}>Senast inlästa underlag. Registrerad kontroll, körförbud och efterkontroll är källuppgifter – inte en garanti för att fordonet får köras. Kontrollera aktuellt underlag vid osäkerhet.</p><div className={styles.maintenanceRows}>{evidence.map(e=><div key={e.object_id+e.title} className={styles.maintenanceRow}><span><strong>{e.label}</strong><small>{e.title} · {e.source} · Inläst {day(e.recorded_at)}{e.followup?' · Efterkontroll '+e.followup:''}</small></span><span className={styles.planStatus} data-state={e.prohibited==='true'||(e.followup&&e.followup<=today)||(e.due_on&&e.due_on<=today)?'due':undefined}>{e.prohibited==='true'?'Uppgift om körförbud':day(e.due_on)}</span><button type="button" onClick={()=>{close();setFromEvidence(e);setCreate(true)}}>Skapa plan</button></div>)}</div></>}
   {view==='meters'&&<><p className={styles.help}>Visar senaste importerade observation per objekt och mätartyp. Värden äldre än 30 dagar kräver ny kontroll innan en mätarbaserad plan bedöms som aktuell.</p><div className={styles.maintenanceRows}>{meters.map(m=><div key={m.vehicle_id+m.reading_type} className={styles.maintenanceRow}><span><strong>{m.label}</strong><small>{m.reading_type==='engine_hours'?'Drifttimmar':'Vägmätare'}</small></span><strong>{amount(m.reading_value)} {metric(m.reading_type)}</strong><span>Avläst {day(m.recorded_at)}</span></div>)}</div></>}
  </section>
  {(create||edit)&&<PlanForm key={(edit?plan?.id:id)+String(fromEvidence?.object_id??'')} plan={edit?plan:undefined} assets={assets} id={id} initial={fromEvidence} close={close}/>}
  {plan&&!create&&!edit&&!intent&&<section className={styles.board}><div className={styles.toolbar}><div><h3>{plan.label} · {plan.title}</h3><p>{states[plan.state]} · Senast utfört: {day(plan.last_completed)}</p></div><button onClick={()=>setEdit(true)}>{plan.active?'Ändra':'Ändra / återaktivera'}</button></div><p>{plan.note||'Ingen instruktion angiven.'}</p>{plan.meter_type&&<p>Senast inläst: {amount(plan.reading_value)} {metric(plan.meter_type)} · {day(plan.recorded_at)}</p>}
   <div className={styles.formButtons}>{plan.pending_order_id&&<Link className={styles.primary} href={'/verkstad?case='+plan.pending_order_id}>Öppna arbetsorder →</Link>}{plan.active&&(!plan.pending_order_id||plan.order_status==='cancelled')&&<button onClick={()=>setIntent('order')}>Skapa arbetsorder</button>}{plan.active&&(!plan.pending_order_id||plan.order_status==='done')&&<button onClick={()=>setIntent('complete')}>Registrera utfört</button>}{plan.active&&<button onClick={()=>setIntent('pause')}>Pausa plan</button>}</div>
   <h4>Historik</h4>{data.history.filter(e=>e.plan_id===plan.id).map(e=><p key={e.id} className={styles.historyRow}><strong>{eventLabel[e.operation]??e.operation}</strong> · {day(e.created_at)} {e.note&&' · '+e.note}</p>)}
  </section>}
  {plan&&intent&&<PlanAction key={intent+plan.id} plan={plan} intent={intent} today={today} close={close}/>}
 </>;
}
