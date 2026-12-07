'use client';

import {useEffect,useMemo,useState} from 'react';
import {Calculator,ClipboardList,Settings,Truck} from 'lucide-react';
import {carrierFits,defaultCarrier,inScope,fieldLabels,hasNoSeparateCarrier,vehiclePickerGroup,type Scenario,type Workspace,type Asset,type BearingClass} from '@/lib/hub/vehicle-weights/model';
import type {Calculation,WeightResult} from '@/lib/hub/vehicle-weights/calculate';
import type {optimize} from '@/lib/hub/vehicle-weights/optimize';
import {callWeights} from './api';
import {Administration} from './administration';
import styles from './weights.module.css';

const tabs=[['Viktkalkyl',Calculator],['Fordonsöversikt',Truck],['Optimala kombinationer',ClipboardList],['Administration',Settings]] as const;
const classes=['BK1','BK4'] as const;
export const statuses={verified:'Verifierad',preliminary:'Preliminär',blocked:'Otillåten',missing:'Underlag saknas'};
const num=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:3});
export const kg=(value?: number|null)=>value===undefined||value===null?'—':`${num.format(value)} kg`;
const tonnes=(value?: number|null)=>value===undefined||value===null?'—':`${num.format(value/1000)} t`;
function Status({status}: {status:keyof typeof statuses}) {
  return <span className={`${styles.badge} ${styles[status]}`}>{statuses[status]}</span>;
}

function ResultCard({bk,result,units}: {bk:BearingClass;result:WeightResult;units:Calculation['units']}) {
  const ranges=[result.preliminaryLoadingKg?.truck,result.preliminaryLoadingKg?.trailer];
  const formatRange=(range:NonNullable<typeof ranges[number]>)=>
    range[0]===range[1]?kg(range[0]):`${num.format(range[0])}–${kg(range[1])}`;
  return <section className={`panel ${styles.result}`}>
    <header><h2>{bk}</h2><Status status={result.status}/></header>
    {result.payloadKg!==null&&<div className={styles.mainWeight}>{tonnes(result.payloadKg)}</div>}
    {result.payloadKg!==null&&<p>{result.status==='preliminary'?'Preliminärt lasttak':'Nyttolast'}</p>}
    <dl>{result.grossKg!==null&&<><dt>Bruttovikt</dt><dd>{kg(result.grossKg)}</dd></>}
      <dt>{result.grossKg===null?'Orsak':'Viktgräns'}</dt><dd>{result.factor}</dd>
    </dl>
    {result.payloadKg!==null&&<div className={styles.unitLoads}>
      <h3>{result.status==='verified'?'Last per enhet':'Preliminär last per enhet'}</h3>
      <dl>{units.map((unit,index)=>{
        const range=ranges[index];
        return <div key={unit.reg}><dt>{index===0?'Bil':'Släp'} · {unit.reg}</dt>
          <dd>{result.loadingKg?kg(result.loadingKg[index]):range?formatRange(range):'Underlag saknas'}</dd>
        </div>;
      })}</dl>
      {result.preliminaryLoadingKg&&<small>{units.length>1?'Intervallen gäller vid ekipagets visade lasttak. ':''}Axeltrycken behöver verifieras.</small>}
    </div>}
  </section>;
}

function groupedOptions(workspace:Workspace,assets:Asset[]) {
  const groups=new Map<string,Asset[]>();
  for (const asset of [...assets].sort((a,b)=>a.reg.localeCompare(b.reg,'sv'))) {
    const group=vehiclePickerGroup(workspace,asset);
    groups.set(group,[...(groups.get(group)??[]),asset]);
  }
  return [...groups].sort(([a],[b])=>a.localeCompare(b,'sv')).map(([label,vehicles])=>
    <optgroup key={label} label={label}>{vehicles.map(a=>
      <option key={a.id} value={a.id}>{a.reg} · {a.make} {a.model}</option>)}</optgroup>);
}

type Fleet = {results:Calculation[];optimized:ReturnType<typeof optimize>};
const errorText=(error:unknown)=>error instanceof Error?error.message:'Ett fel inträffade.';

function useResult<T>(input: string) {
  const [response,setResponse]=useState<{input:string; result?:T; error?:string}>();
  useEffect(()=>{
    if (!input) return;
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      void callWeights<T>(JSON.parse(input),controller.signal)
        .then(result=>setResponse({input,result}))
        .catch(error=>{if (!controller.signal.aborted) setResponse({input,error:errorText(error)});});
    },180);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[input]);
  return response?.input===input ? response : undefined;
}

function Details({asset,workspace,close}: {asset:Asset;workspace:Workspace;close:()=>void}) {
  const details=workspace.config.vehicles[asset.id];
  return <section className="panel" aria-label="Tekniska fordonsuppgifter">
    <div className={styles.row}><h2>{asset.reg} · {asset.make} {asset.model}</h2><button className="secondary" onClick={close}>Stäng</button></div>
    <p>Internt nr {asset.internal||'—'} · Chassinr {asset.vin||'—'}</p>
    <div className={styles.scroll}><table className={styles.table}><thead><tr><th>Uppgift</th><th>Värde</th><th>Källa</th><th>Verifierad</th></tr></thead>
      <tbody>{Object.entries(fieldLabels).map(([field,label])=>{
        const key=field as keyof typeof fieldLabels;
        const value=details?.technical[key], evidence=details?.evidence[key];
        return <tr key={field}><th>{label}</th><td>{value===undefined?'—':typeof value==='boolean'?value?'Ja':'Nej':typeof value==='object'?<code>{JSON.stringify(value)}</code>:value}</td>
          <td>{evidence?.reference||'—'}</td><td>{evidence?.verifiedOn??(value===undefined?'Saknas':'Ej verifierad')}</td></tr>;
      })}</tbody></table></div>
  </section>;
}

export function VehicleWeights({workspace,canManage,today}: {workspace:Workspace;canManage:boolean;today:string}) {
  const [tab,setTab]=useState(0);
  const assets=useMemo(()=>workspace.assets.filter(a=>inScope(a,workspace.config)),[workspace]);
  const active=assets.filter(a=>a.status==='active');
  const trucks=active.filter(a=>a.kind==='truck'), trailers=active.filter(a=>a.kind==='trailer');
  const names=new Map(assets.map(a=>[a.id,a.reg]));
  const [truck,setTruck]=useState(trucks[0]?.id??'');
  const [trailer,setTrailer]=useState('');
  const [specialBk4,setSpecialBk4]=useState(true);
  const [carrier,setCarrier]=useState<string>();
  const [trailerCarrier,setTrailerCarrier]=useState<string>();
  const [override,setOverride]=useState('');
  const [trailerOverride,setTrailerOverride]=useState('');
  const [exclude,setExclude]=useState<string[]>([]);
  const [locks,setLocks]=useState<Record<string,string>>({});
  const [lockTruck,setLockTruck]=useState('');
  const [lockTrailer,setLockTrailer]=useState('');
  const [classSort,setClassSort]=useState<BearingClass>('BK4');
  const [query,setQuery]=useState('');
  const [overviewSort,setOverviewSort]=useState('registration');
  const [detail,setDetail]=useState('');
  const selected=assets.find(a=>a.id===detail);
  const fixed=workspace.config.pairs.find(p=>p.rule==='fixed'&&p.truck===truck);
  const attached=fixed?.trailer ?? trailer;
  const noTow=workspace.config.vehicles[truck]?.noTow;
  const truckDetails=workspace.config.vehicles[truck];
  const trailerDetails=workspace.config.vehicles[attached];
  const truckCarrierLocked=hasNoSeparateCarrier(truckDetails);
  const trailerCarrierLocked=hasNoSeparateCarrier(trailerDetails);
  const usesMachineCarrier=!truckCarrierLocked&&workspace.config.carriers.some(c=>c.id===carrier&&c.transport==='machine');
  const transport=trailerDetails?.machineOnly||usesMachineCarrier?'machine':'material';
  const selectedCarrier=truckCarrierLocked?'':carrier??defaultCarrier(workspace,truck,transport)??'';
  const selectedTrailerCarrier=trailerCarrierLocked?'':trailerCarrier??defaultCarrier(workspace,attached,transport)??'';
  const scenario: Scenario={truck,trailer:attached||undefined,transport,date:today,specialBk4,
    truckCarrier:selectedCarrier||undefined,trailerCarrier:selectedTrailerCarrier||undefined,
    truckCarrierKg:truckCarrierLocked||override===''?undefined:Number(override),
    trailerCarrierKg:trailerCarrierLocked||trailerOverride===''?undefined:Number(trailerOverride)};
  const calc=useResult<Calculation>(tab===0&&truck?JSON.stringify({action:'calculate',input:scenario}):'');
  const fleet=useResult<Fleet>((tab===1||tab===2)?JSON.stringify({action:'fleet',input:{
    transport:'material',date:today,specialBk4,excluded:tab===2?exclude:[],
    locks:tab===2?Object.entries(locks).map(([truck,trailer])=>({truck,trailer})):[],
  }}):'');
  const machineFleet=useResult<Fleet>((tab===1||tab===2)&&trailers.some(a=>workspace.config.vehicles[a.id]?.machineOnly)
    ?JSON.stringify({action:'fleet',input:{transport:'machine',date:today,specialBk4,excluded:tab===2?exclude:[],locks:[]}}):'');
  const machineRows=machineFleet?.result?.results.filter(r=>r.trailer&&workspace.config.vehicles[r.trailer]?.machineOnly)??[];
  const allRows=fleet?.result?.results??[];
  const startRows=[...allRows,...machineRows].filter(r=>r.trailer).sort((a,b)=>
    Number(b[classSort].status==='verified')-Number(a[classSort].status==='verified')||
    (b[classSort].payloadKg??-1)-(a[classSort].payloadKg??-1));
  const overview=assets.filter(a=>[a.reg,a.internal,a.model,a.make].join(' ').toLowerCase().includes(query.trim().toLowerCase())).map(asset=>{
    const candidates=[...allRows,...machineRows].filter(r=>asset.kind==='truck'?r.truck===asset.id&&!r.trailer:r.trailer===asset.id);
    const capacity=(bk:BearingClass)=>candidates.reduce<number|null>((n,r)=>r[bk].status==='verified'?Math.max(n??0,r[bk].payloadKg??0):n,null);
    return {asset,details:workspace.config.vehicles[asset.id],bk1:capacity('BK1'),bk4:capacity('BK4')};
  }).sort((a,b)=>overviewSort==='BK1'?(b.bk1??-1)-(a.bk1??-1):overviewSort==='BK4'?(b.bk4??-1)-(a.bk4??-1):
    overviewSort==='type'?a.asset.kind.localeCompare(b.asset.kind)||a.asset.reg.localeCompare(b.asset.reg):a.asset.reg.localeCompare(b.asset.reg));

  const truckOptions=groupedOptions(workspace,trucks);
  const availableTrailers=trailers.filter(a=>a.id===fixed?.trailer||!workspace.config.pairs.some(p=>p.rule==='fixed'&&p.trailer===a.id));
  const trailerOptions=groupedOptions(workspace,availableTrailers);
  const materialLockOptions=groupedOptions(workspace,trailers.filter(a=>!workspace.config.vehicles[a.id]?.machineOnly&&
    !workspace.config.pairs.some(p=>p.rule==='fixed'&&p.trailer===a.id)));
  const carrierOptions=(kind:Asset['kind'])=>workspace.config.carriers.filter(c=>carrierFits(c,kind)).map(c=><option key={c.id} value={c.id}>{c.name} · {kg(c.kg)}{c.assumed?' (standard)':''}</option>);
  return <div className={`content ${styles.workspace}`}>
    <nav className={styles.tabs} aria-label="Fordonsvikter">{tabs.map(([label,Icon],i)=>(i!==3||canManage)&&
      <button key={label} type="button" className={i===tab?'primary':'secondary'} aria-pressed={i===tab} onClick={()=>setTab(i)}>
        <Icon size={16}/> {label}
      </button>)}</nav>
    {tab!==3&&<section className={`panel ${styles.controls}`}>
      <label className={styles.check}><input type="checkbox" checked={specialBk4} onChange={e=>setSpecialBk4(e.target.checked)}/> BK4 med särskilda villkor</label>
    </section>}
    {tab===0&&<>
      <section className={`panel ${styles.controls}`}>
        <label>Lastbil<select value={truck} onChange={e=>{setTruck(e.target.value);setTrailer('');setCarrier(undefined);setTrailerCarrier(undefined);setOverride('');setTrailerOverride('');}}>
          <option value="">Välj lastbil</option>{truckOptions}</select></label>
        <label>Släpvagn<select value={attached} disabled={!!fixed||!!noTow} onChange={e=>{setTrailer(e.target.value);setTrailerCarrier(undefined);setTrailerOverride('');}}>
          <option value="">Enkelbil</option>{trailerOptions}{fixed&&!trailers.some(a=>a.id===fixed.trailer)&&<option value={fixed.trailer}>Fast släp utanför aktiv flotta</option>}</select>
          {fixed&&<small>Fast kombination · {fixed.label}</small>}{noTow&&<small>Lastbilen saknar drag</small>}</label>
        {truck&&(!truckCarrierLocked?<><label>Lastbärare på bil<select value={selectedCarrier} onChange={e=>setCarrier(e.target.value)}><option value="">Enligt fordonsuppgift</option>{carrierOptions('truck')}</select></label>
        <label>Faktisk flakvikt på bil (kg)<input type="number" min="0" max="30000" step="1" value={override} onChange={e=>setOverride(e.target.value)}/></label></>:<p>Bilens flak ingår.</p>)}
        {attached&&(!trailerCarrierLocked?<><label>Lastbärare på släp<select value={selectedTrailerCarrier} onChange={e=>setTrailerCarrier(e.target.value)}><option value="">Enligt fordonsuppgift</option>{carrierOptions('trailer')}</select></label>
          <label>Flakens eller containrarnas sammanlagda vikt på släp (kg)<input type="number" min="0" max="30000" step="1" value={trailerOverride} onChange={e=>setTrailerOverride(e.target.value)}/></label></>:
          <p>{transport==='machine'?'Maskinsläp · inget flaktillägg':'Släpets flak ingår.'}</p>)}
      </section>
      {calc?.error&&<p role="alert">{calc.error}</p>}
      {truck&&!calc&&<p role="status">Beräknar vikter…</p>}
      {calc?.result&&<>
        <div className={styles.cards}>{classes.map(bk=><ResultCard key={bk} bk={bk} result={calc.result![bk]} units={calc.result!.units}/>)}</div>
        <section className="panel"><h2>Fordon och egenvikt</h2><div className={styles.scroll}><table className={styles.table}>
          <thead><tr>{['Fordon','Registrerad totalvikt','Registrerad maxlast','Tjänstevikt','Flakvikt','Tillkommande flakvikt','Övrig utrustning'].map(s=><th key={s}>{s}</th>)}</tr></thead>
          <tbody>{calc.result.units.map(u=><tr key={u.reg}><th>{u.reg}</th><td>{kg(u.registeredKg)}</td><td>{kg(u.registeredPayloadKg)}</td><td>{kg(u.tareKg)}</td>
            <td>{kg(u.carrierKg)}{u.carrierAssumed?' (standard)':''}</td><td>{kg(u.carrierAddedKg)}</td><td>{kg(u.equipmentKg)}</td></tr>)}</tbody></table></div>
          <p>Sammanlagd registrerad totalvikt <strong>{kg(calc.result.registeredKg)}</strong> · Sammanlagd egenvikt <strong>{kg(calc.result.tareKg)}</strong></p>
          {calc.result.units.map(u=>u.estimatedBogieCapsKg&&<p key={u.reg}>
            {u.reg} · Preliminära boggitak på BK1 och BK4 · Fram <strong>{kg(u.estimatedBogieCapsKg[0])}</strong> · Bak <strong>{kg(u.estimatedBogieCapsKg[1])}</strong>
          </p>)}
        </section></>}
    </>}
    {tab===1&&<section className="panel">
      <div className={styles.controls}><label>Sök fordon<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <label>Sortera efter<select value={overviewSort} onChange={e=>setOverviewSort(e.target.value)}><option value="registration">Registreringsnummer</option><option value="type">Fordonstyp</option><option>BK1</option><option>BK4</option></select></label></div>
      <p>Lastbilar visar kapacitet som enkelbil och släp visar bästa verifierade hela ekipage för respektive släptyp.</p>
      <div className={styles.scroll}><table className={styles.table}><thead><tr>{['Regnr','Internt nr','Typ','Axlar','Kaross','Tjänstevikt','Totalvikt','Flakvikt','Nyttolast BK1','Nyttolast BK4','Datastatus'].map(s=><th key={s}>{s}</th>)}</tr></thead>
        <tbody>{overview.map(({asset:a,details,bk1,bk4})=>{
          const t=details?.technical;
          const verified=Object.values(details?.evidence??{}).filter(e=>e.verifiedOn).length;
          return <tr key={a.id}><th><button type="button" className={styles.link} onClick={()=>setDetail(a.id)}>{a.reg}</button></th><td>{a.internal||'—'}</td>
            <td>{a.kind==='truck'?'Lastbil':'Släpvagn'}{a.status!=='active'?' · Inaktiv':''}</td><td>{t?.axleConfiguration??t?.axleCount??'—'}</td>
            <td>{t?.body??'—'}</td><td>{kg(t?.tareKg)}</td><td>{kg(t?.registeredKg)}</td><td>{kg(t?.carrierKg)}</td><td>{tonnes(bk1)}</td><td>{tonnes(bk4)}</td>
            <td>{verified? `${verified} verifierade fält`:Object.keys(t??{}).length?'Ej verifierad':'Viktdata saknas'}</td></tr>;
        })}</tbody></table></div>
    </section>}
    {tab===1&&selected&&<Details asset={selected} workspace={workspace} close={()=>setDetail('')}/>}
    {tab===2&&<>
      <section className="panel"><h2>Optimera materialtransporter</h2>
        <details><summary>Välj bort fordon ({exclude.length})</summary><div className={styles.exclude}>{active.map(a=>
          <label className={styles.check} key={a.id}><input type="checkbox" checked={exclude.includes(a.id)} onChange={e=>setExclude(prev=>e.target.checked?[...prev,a.id]:prev.filter(x=>x!==a.id))}/>{a.reg}</label>)}</div></details>
        <div className={styles.controls}>
          <label>Lastbil att låsa<select value={lockTruck} onChange={e=>setLockTruck(e.target.value)}><option value="">Välj lastbil</option>{truckOptions}</select></label>
          <label>Släp att låsa<select value={lockTrailer} onChange={e=>setLockTrailer(e.target.value)}><option value="">Välj släp</option>{materialLockOptions}</select></label>
          <button type="button" className="secondary" disabled={!lockTruck||!lockTrailer} onClick={()=>setLocks(prev=>({...prev,[lockTruck]:lockTrailer}))}>Lås kombination</button>
        </div>
        {Object.entries(locks).map(([truck,trailer])=><button className="secondary" key={truck} onClick={()=>setLocks(prev=>Object.fromEntries(Object.entries(prev).filter(([id])=>id!==truck)))}>
          Ta bort lås {names.get(truck)} + {names.get(trailer)}</button>)}
      </section>
      {fleet?.result&&<div className={styles.cards}>{classes.map(bk=>{
        const opt=fleet.result!.optimized[bk];
        return <section className="panel" key={bk}><h2>{bk} · Verifierade tilldelningar</h2><div className={styles.mainWeight}>{tonnes(opt.payloadKg)}</div>
          <p>{opt.selected.length} tilldelningar · {opt.omitted.length} lastbilar utanför resultatet</p>
          {opt.omitted.length>0&&<p>Utanför resultatet: {opt.omitted.map(id=>names.get(id)).join(', ')}.</p>}
          {opt.unavailable.length>0&&<p role="alert">Låsning kunde inte tillämpas för {opt.unavailable.map(id=>names.get(id)).join(', ')}.</p>}
          {opt.baselineKg!==null&&<p>Befintlig fördelning {tonnes(opt.baselineKg)} · Skillnad {tonnes(opt.gainKg)}</p>}
          <ul>{opt.selected.map(r=><li key={r.truck}>{names.get(r.truck)} + {r.trailer?names.get(r.trailer):'enkelbil'} · {tonnes(r.payloadKg)}</li>)}</ul>
        </section>;
      })}</div>}
      <section className="panel"><div className={styles.row}><h2>Fordonskombinationer</h2>
        <label>Sortera efter nyttolast <select value={classSort} onChange={e=>setClassSort(e.target.value as BearingClass)}><option>BK1</option><option>BK4</option></select></label></div>
        <div className={styles.scroll}><table className={styles.table}><thead><tr>{['Lastbil','Släp','Axlar','Egenvikt','Reg. totalvikt','Brutto BK1','Nyttolast BK1','Brutto BK4','Nyttolast BK4','Begränsande faktor','Status'].map(s=><th key={s}>{s}</th>)}</tr></thead>
          <tbody>{startRows.map(r=><tr key={`${r.truck}/${r.trailer}`}><th>{names.get(r.truck)}</th><td>{names.get(r.trailer!)}</td><td>{r.axles??'—'}</td><td>{kg(r.tareKg)}</td><td>{kg(r.registeredKg)}</td>
            <td>{tonnes(r.BK1.grossKg)}</td><td>{tonnes(r.BK1.payloadKg)}</td><td>{tonnes(r.BK4.grossKg)}</td><td>{tonnes(r.BK4.payloadKg)}</td><td>{r[classSort].factor}</td><td><Status status={r[classSort].status}/></td></tr>)}</tbody></table></div>
      </section>
    </>}
    {(tab===1||tab===2)&&fleet?.error&&<p role="alert">{fleet.error}</p>}
    {(tab===1||tab===2)&&!fleet&&<p role="status">Hämtar fordonsvikter…</p>}
    {(tab===1||tab===2)&&machineFleet?.error&&<p role="alert">Maskinsläp: {machineFleet.error}</p>}
    {tab===3&&canManage&&<Administration workspace={workspace} today={today}/>}
    {tab!==3&&<p className={styles.note}>Kontrollera vägens bärighetsklass och lokala viktgränser före färd.</p>}
  </div>;
}
