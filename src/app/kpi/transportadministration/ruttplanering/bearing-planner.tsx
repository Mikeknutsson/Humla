'use client';

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {GoogleAddressField,googleBearingMap,googleRouteAlternatives,type Point} from '@/app/_components/google-address-field';
import {useGoogleMapsKey} from '@/app/_components/google-maps-provider';
import {encodeRoutePath} from '@/lib/hub/route-bearing-path';
import type {BearingSection,RoadClass} from '@/lib/hub/route-bearing';
import styles from './workspace.module.css';

type Address={address:string;id?:string;point?:Point};
type Vehicle={id:string;reg:string;kind:'truck'|'trailer';group:string;noTow:boolean;fixed?:string};
type Result={
  sections:BearingSection[];problem?:string;
  limit:{roadClass:RoadClass;payloadKg:number;grossKg:number;factor:string;vehicleStatus:string}|null;
};
type Option=Result&{miles:string;driveMinutes:string};
const endpoint='/api/kpi/ruttbarighet';
const labels:Record<RoadClass,string>={0:'BK1 antagen',1:'BK1',2:'BK2',3:'BK3',4:'BK4',5:'BK4 med villkor'};
const colors:Record<RoadClass,string>={0:'#617489',1:'#a34f00',2:'#ae1850',3:'#8f2827',4:'#167044',5:'#1a6499'};
const number=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2});
const inSweden=(text:string)=>text.includes(',')?text.trim():text.trim()+', Sverige';

async function readJson<T>(response:Response):Promise<T>{
  const data=await response.json();
  if(!response.ok)throw new Error(data.error??'Underlaget kunde inte hämtas.');
  return data as T;
}

function Options({items}:{items:Vehicle[]}){
  const groups=new Map<string,Vehicle[]>();
  for(const vehicle of items)groups.set(vehicle.group,[...(groups.get(vehicle.group)??[]),vehicle]);
  return [...groups].sort(([a],[b])=>a.localeCompare(b,'sv')).map(([group,members])=>
    <optgroup key={group} label={group}>{members.sort((a,b)=>a.reg.localeCompare(b.reg)).map(v=>
      <option key={v.id} value={v.id}>{v.reg}</option>)}</optgroup>);
}

function BearingMap({mapsKey,result}:{mapsKey:string;result:Option}){
  const host=useRef<HTMLDivElement>(null);
  const [unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    if(!host.current||!result.sections.length)return;
    const controller=new AbortController();
    const lines=result.sections.map(s=>({path:s.path,color:colors[s.roadClass]}));
    void googleBearingMap(mapsKey,host.current,lines,controller.signal).catch(()=>{
      if(!controller.signal.aborted)setUnavailable(true);
    });
    return ()=>controller.abort();
  },[mapsKey,result]);
  if(unavailable)return <p>Kartan kunde inte visas. Delsträckorna finns i listan nedan.</p>;
  return <div className={styles.bearingMap} ref={host} aria-label="Ruttkarta med bärighetsklasser"/>;
}

export default function BearingPlanner(){
  const mapsKey=useGoogleMapsKey();
  const [vehicles,setVehicles]=useState<Vehicle[]|null>(null);
  const [from,setFrom]=useState<Address>({address:''});
  const [to,setTo]=useState<Address>({address:''});
  const [truck,setTruck]=useState('');
  const [trailer,setTrailer]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [results,setResults]=useState<Option[]>([]);
  const [selected,setSelected]=useState(0);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    void fetch(endpoint,{signal:controller.signal}).then(readJson<Vehicle[]>).then(setVehicles).catch((e:Error)=>{
      if(!controller.signal.aborted)setError(e.message);
    });
    return ()=>{controller.abort();request.current?.abort();};
  },[]);
  const truckInfo=vehicles?.find(v=>v.id===truck);
  const attached=truckInfo?.fixed??trailer;
  const trailers=vehicles?.filter(v=>v.kind==='trailer'&&(v.id===truckInfo?.fixed||!v.fixed))??[];
  const result=results[selected];

  function changeAddress(setAddress:(address:Address)=>void,address:string,id?:string,point?:Point){
    request.current?.abort();
    setBusy(false);
    setResults([]);
    setError('');
    setAddress({address,id,point});
  }

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!mapsKey||!from.address.trim()||!to.address.trim()||!truckInfo||busy)return;
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    setResults([]);setError('');setBusy(true);setSelected(0);
    try{
      const routes=await googleRouteAlternatives(mapsKey,
        {...from,address:from.id||from.point?from.address:inSweden(from.address)},
        {...to,address:to.id||to.point?to.address:inSweden(to.address)});
      if(controller.signal.aborted)return;
      if(!routes.length)throw Error('Google Maps hittade ingen rutt.');
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({truck,trailer:attached||undefined,encodedPaths:routes.map(r=>encodeRoutePath(r.path))}),signal:controller.signal});
      const evaluated=await readJson<Result[]>(response);
      if(!controller.signal.aborted)setResults(evaluated.map((r,i)=>({...r,miles:routes[i].miles,driveMinutes:routes[i].driveMinutes})));
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Bärigheten kunde inte kontrolleras.');}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  return <section className={styles.formCard}>
    <h2>Bärighet på rutten</h2>
    <form onSubmit={submit}>
      <div className={styles.formGrid}>
        <GoogleAddressField label="Startadress" value={from.address} placeId={from.id} point={from.point}
          placeholder="Gatuadress och ort" autocomplete onChange={(address,id,point)=>changeAddress(setFrom,address,id,point)}/>
        <GoogleAddressField label="Stoppadress" value={to.address} placeId={to.id} point={to.point}
          placeholder="Gatuadress och ort" autocomplete onChange={(address,id,point)=>changeAddress(setTo,address,id,point)}/>
        <label>Lastbil<select required disabled={busy||!vehicles} value={truck} onChange={e=>{setTruck(e.target.value);setTrailer('');setResults([]);}}>
          <option value="">Välj lastbil</option><Options items={vehicles?.filter(v=>v.kind==='truck')??[]}/>
        </select></label>
        <label>Släp<select disabled={busy||!truckInfo||!!truckInfo.fixed||truckInfo.noTow} value={attached} onChange={e=>{setTrailer(e.target.value);setResults([]);}}>
          <option value="">Enkelbil</option><Options items={trailers}/>
          {truckInfo?.fixed&&!trailers.some(v=>v.id===truckInfo.fixed)&&<option value={truckInfo.fixed}>Fast släp utanför aktiv flotta</option>}
        </select></label>
      </div>
      <div className={styles.formActions}><button type="submit" disabled={busy||!mapsKey||!truckInfo||!from.address.trim()||!to.address.trim()}>
        {busy?'Kontrollerar vägar…':'Beräkna nyttolast'}
      </button></div>
    </form>
    {!mapsKey&&<p role="status">Google Maps behöver vara anslutet för att hämta rutter.</p>}
    {error&&<p role="alert" className={styles.notice}>{error}</p>}
    {results.length>0&&<div className={styles.tableScroll}>
      <table className={styles.table}><thead><tr><th>Färdväg</th><th>Preliminärt lasttak</th><th>Avstånd</th><th>Körtid</th><th>Begränsning</th></tr></thead>
        <tbody>{results.map((r,i)=><tr key={i} className={selected===i?styles.selected:undefined}>
          <th><button type="button" aria-pressed={selected===i} onClick={()=>setSelected(i)}>{i===0?'Huvudrutt':'Alternativ '+i}</button></th>
          <td>{r.limit?<strong>{number.format(Math.floor(r.limit.payloadKg/10)/100)} t</strong>:'—'}</td>
          <td>{number.format(Number(r.miles))} mil</td><td>{number.format(Math.round(Number(r.driveMinutes)))} min</td>
          <td>{r.limit?labels[r.limit.roadClass]+' · '+r.limit.factor:r.problem}
            {r.sections.some(s=>s.roadClass===0)&&<small>BK1 antagen där vägklass saknas.</small>}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {result&&mapsKey&&result.sections.length>0&&<>
      <BearingMap key={selected} mapsKey={mapsKey} result={result}/>
      <div className={styles.formActions}>{[...new Set(result.sections.map(s=>s.roadClass))].sort().map(code=>
        <span key={code}><span style={{color:colors[code]}} aria-hidden="true">● </span>{labels[code]}</span>)}</div>
      <details className={styles.notice}><summary>Delsträckor och bärighet</summary>
        <ol>{result.sections.map(s=>{
          const p=s.path[Math.floor(s.path.length/2)];
          const href='https://www.google.com/maps/search/?'+new URLSearchParams({api:'1',query:p.lat+','+p.lng});
          return <li key={s.fromMeters}>{number.format(s.fromMeters/1000)}–{number.format(s.toMeters/1000)} km · {labels[s.roadClass]}
            {s.roadClass===result.limit?.roadClass&&' · Begränsar vikten'} · <a href={href} target="_blank" rel="noreferrer">Visa på kartan</a>
          </li>;
        })}</ol>
      </details>
      <p>Kontrollera skyltning, lokala begränsningar och anslutningar före körning. Rutten och körtiden kommer från Google Maps. Vägklass uppskattas genom matchning mot Trafikverkets NVDB.</p>
    </>}
  </section>;
}
