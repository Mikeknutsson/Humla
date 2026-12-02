'use client';

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {GoogleAddressField,googleBearingMap,googleRouteAlternatives,type Point} from '@/app/_components/google-address-field';
import {useGoogleMapsKey} from '@/app/_components/google-maps-provider';
import {encodeRoutePath} from '@/lib/hub/route-bearing-path';
import type {BearingSection,RoadClass} from '@/lib/hub/route-bearing';
import styles from './workspace.module.css';
import BearingTransfer from './bearing-transfer';
import {transferSearchPoint} from '@/lib/hub/route-bearing-transfer';

type Address={address:string;id?:string;point?:Point};
type Vehicle={id:string;reg:string;kind:'truck'|'trailer';group:string;noTow:boolean;fixed?:string};
type BearingLimit={
  problem?:string;
  limit:{roadClass:RoadClass;payloadKg:number;grossKg:number;factor:string;vehicleStatus:string}|null;
};
type Result=BearingLimit&{
  sections:BearingSection[];
  beforeFinalRestriction?:BearingLimit&{startIndex:number};
};
type Option=Result&{miles:string;driveMinutes:string;detour?:boolean};
const continuousBk4=(r:Option)=>r.limit!==null&&r.sections.length>0&&r.sections.every(s=>s.roadClass===4||s.roadClass===5);
function bestBk4(options:Option[]){
  return options.reduce((best,route,i)=>{
    if(!continuousBk4(route))return best;
    if(best===-1)return i;
    const gain=route.limit!.payloadKg-options[best].limit!.payloadKg;
    return gain>0||(gain===0&&Number(route.driveMinutes)<Number(options[best].driveMinutes))?i:best;
  },-1);
}
const endpoint='/api/kpi/ruttbarighet';
const labels:Record<RoadClass,string>={0:'BK1 antagen',1:'BK1',2:'BK2',3:'BK3',4:'BK4',5:'BK4 med villkor'};
const colors:Record<RoadClass,string>={0:'#617489',1:'#a34f00',2:'#ae1850',3:'#8f2827',4:'#167044',5:'#1a6499'};
const omittedColor='#84919a';
const number=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2});
const tonnes=(kg:number)=>number.format(Math.floor(kg/10)/100)+' t';
const mapPoint=(p:Point)=>'https://www.google.com/maps/search/?'+new URLSearchParams({api:'1',query:p.lat+','+p.lng});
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

function BearingMap({mapsKey,result,omittedFrom}:{mapsKey:string;result:Option;omittedFrom?:number}){
  const host=useRef<HTMLDivElement>(null);
  const [unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    if(!host.current||!result.sections.length)return;
    const controller=new AbortController();
    const lines=result.sections.map((s,i)=>({path:s.path,color:i>=(omittedFrom??Infinity)?omittedColor:colors[s.roadClass]}));
    void googleBearingMap(mapsKey,host.current,lines,controller.signal).catch(()=>{
      if(!controller.signal.aborted)setUnavailable(true);
    });
    return ()=>controller.abort();
  },[mapsKey,result,omittedFrom]);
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
  const [bk4Notice,setBk4Notice]=useState('');
  const [results,setResults]=useState<Option[]>([]);
  const [selected,setSelected]=useState(0);
  const [ignoreFinalRestriction,setIgnoreFinalRestriction]=useState(false);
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
  const partial=ignoreFinalRestriction?result?.beforeFinalRestriction:undefined;
  const cutoff=partial?result.sections[partial.startIndex]:undefined;
  const proposed=bestBk4(results);
  const directOptions=results.filter(r=>!r.detour);
  const restrictive=directOptions.find(r=>r.sections.some(s=>s.roadClass===2||s.roadClass===3));
  const centre=restrictive&&transferSearchPoint(restrictive.sections);
  const directKg=directOptions.reduce<number|null>((best,r)=>r.limit?Math.max(best??0,r.limit.payloadKg):best,null);

  function changeAddress(setAddress:(address:Address)=>void,address:string,id?:string,point?:Point){
    request.current?.abort();
    setBusy(false);
    setResults([]);
    setError('');
    setBk4Notice('');
    setAddress({address,id,point});
  }

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!mapsKey||!from.address.trim()||!to.address.trim()||!truckInfo||busy)return;
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    setResults([]);setError('');setBk4Notice('');setBusy(true);setSelected(0);setIgnoreFinalRestriction(false);
    try{
      const origin={...from,address:from.id||from.point?from.address:inSweden(from.address)};
      const destination={...to,address:to.id||to.point?to.address:inSweden(to.address)};
      const routes=await googleRouteAlternatives(mapsKey,origin,destination);
      if(controller.signal.aborted)return;
      if(!routes.length)throw Error('Google Maps hittade ingen rutt.');
      const post=async<T,>(paths:Point[][],action?:string)=>readJson<T>(await fetch(endpoint,{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action,truck,trailer:attached||undefined,encodedPaths:paths.map(encodeRoutePath)}),signal:controller.signal,
      }));
      async function evaluate(candidates:typeof routes,detour=false){
        const evaluated=await post<Result[]>(candidates.map(r=>r.path));
        return evaluated.map((r,i)=>({...r,miles:candidates[i].miles,driveMinutes:candidates[i].driveMinutes,detour}));
      }
      const initial=await evaluate(routes);
      if(controller.signal.aborted)return;
      setResults(initial);
      const direct=bestBk4(initial);
      if(direct>=0){setSelected(direct);return;}
      if(!initial.some(r=>r.sections.length))return;
      setBk4Notice('Söker efter en sammanhängande BK4-väg…');
      try{
        const waypointOptions=await post<Point[][]>([routes[0].path],'search-bk4');
        const alternatives=await Promise.allSettled(waypointOptions.map(via=>googleRouteAlternatives(mapsKey,origin,destination,via)));
        if(controller.signal.aborted)return;
        const candidates=alternatives.flatMap(r=>r.status==='fulfilled'?r.value:[]);
        const detours=candidates.length?(await evaluate(candidates,true)).filter(continuousBk4):[];
        if(controller.signal.aborted)return;
        const found=[...initial,...detours];
        const best=bestBk4(found);
        setResults(found);
        if(best>=0)setSelected(best);
        setBk4Notice(best>=0?'':'Ingen sammanhängande BK4-rutt hittades inom sökområdet.');
      }catch{
        if(!controller.signal.aborted)setBk4Notice('Sökningen efter BK4-omvägar kunde inte slutföras.');
      }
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
        <label>Lastbil<select required disabled={busy||!vehicles} value={truck} onChange={e=>{setTruck(e.target.value);setTrailer('');setResults([]);setBk4Notice('');}}>
          <option value="">Välj lastbil</option><Options items={vehicles?.filter(v=>v.kind==='truck')??[]}/>
        </select></label>
        <label>Släp<select disabled={busy||!truckInfo||!!truckInfo.fixed||truckInfo.noTow} value={attached} onChange={e=>{setTrailer(e.target.value);setResults([]);setBk4Notice('');}}>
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
    {bk4Notice&&<p role="status" className={styles.notice}>{bk4Notice}</p>}
    {proposed>=0&&<p className={styles.notice}><strong>BK4-förslag</strong> · {tonnes(results[proposed].limit!.payloadKg)} preliminärt lasttak
      {results[proposed].sections.some(s=>s.roadClass===5)&&' · BK4 med villkor ingår'}</p>}
    {results.some(r=>r.beforeFinalRestriction)&&<label className={styles.bearingOverride}>
      <input type="checkbox" checked={ignoreFinalRestriction} onChange={e=>setIgnoreFinalRestriction(e.target.checked)}/>
      Undanta sista BK2/BK3-sträckan från lastberäkningen
    </label>}
    {results.length>0&&<div className={styles.tableScroll}>
      <table className={styles.table}><thead><tr><th>Färdväg</th><th>Preliminärt lasttak</th><th>Avstånd</th><th>{ignoreFinalRestriction?'Körtid hela rutten':'Körtid'}</th><th>Begränsning</th></tr></thead>
        <tbody>{results.map((r,i)=>{
          const shortened=ignoreFinalRestriction?r.beforeFinalRestriction:undefined;
          const weight=shortened??r;
          const includedSections=r.sections.slice(0,shortened?.startIndex??r.sections.length);
          return <tr key={i} className={selected===i?styles.selected:undefined}>
            <th><button type="button" aria-pressed={selected===i} onClick={()=>setSelected(i)}>{i===proposed?'BK4-förslag':i===0?'Huvudrutt':r.detour?'BK4-omväg':'Alternativ '+i}</button></th>
            <td>{weight.limit?<strong>{tonnes(weight.limit.payloadKg)}</strong>:'—'}
              {shortened&&<><small>Fram till sista BK2/BK3-sträckan</small>
                <small>Hela rutten {r.limit?tonnes(r.limit.payloadKg):'—'}</small></>}</td>
            <td>{shortened
              ?number.format(r.sections[shortened.startIndex].fromMeters/10000)
              :number.format(Number(r.miles))} mil</td>
            <td>{number.format(Math.round(Number(r.driveMinutes)))} min</td>
            <td>{weight.limit?labels[weight.limit.roadClass]+' · '+weight.limit.factor:weight.problem}
              {includedSections.some(s=>s.roadClass===0)&&<small>BK1 antagen där vägklass saknas.</small>}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
    {!busy&&proposed<0&&mapsKey&&centre&&truckInfo&&
      <BearingTransfer mapsKey={mapsKey} origin={from} destination={to} centre={centre}
        vehicle={{truck,trailer:attached||undefined}} trucks={vehicles?.filter(v=>v.kind==='truck')??[]} directKg={directKg}/>}
    {result&&mapsKey&&result.sections.length>0&&<>
      {cutoff&&<p className={styles.notice}>
        Lasttaket gäller fram till km {number.format(cutoff.fromMeters/1000)}.
        {' '}<a href={mapPoint(cutoff.path[0])} target="_blank" rel="noreferrer">Visa gränsen på kartan</a>
      </p>}
      <BearingMap key={selected} mapsKey={mapsKey} result={result} omittedFrom={partial?.startIndex}/>
      <div className={styles.formActions}>{[...new Set(result.sections.slice(0,partial?.startIndex??result.sections.length).map(s=>s.roadClass))].sort().map(code=>
        <span key={code}><span style={{color:colors[code]}} aria-hidden="true">● </span>{labels[code]}</span>)}
        {partial&&<span><span style={{color:omittedColor}} aria-hidden="true">● </span>Undantagen sträcka</span>}
      </div>
      <details className={styles.notice}><summary>Delsträckor och bärighet</summary>
        <ol>{result.sections.map((s,i)=>{
          const p=s.path[Math.floor(s.path.length/2)];
          const omitted=partial&&i>=partial.startIndex;
          const limit=(partial??result).limit;
          return <li key={s.fromMeters}>{number.format(s.fromMeters/1000)}–{number.format(s.toMeters/1000)} km · {labels[s.roadClass]}
            {omitted?' · Undantagen från lastberäkningen':s.roadClass===limit?.roadClass?' · Begränsar vikten':''}
            {' · '}<a href={mapPoint(p)} target="_blank" rel="noreferrer">Visa på kartan</a>
          </li>;
        })}</ol>
      </details>
      <p>Kontrollera skyltning, lokala begränsningar och anslutningar före körning. Rutten och körtiden kommer från Google Maps. Vägklass uppskattas genom matchning mot Trafikverkets NVDB.</p>
    </>}
  </section>;
}
