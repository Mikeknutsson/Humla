'use client';

import {useEffect,useEffectEvent,useRef,useState} from 'react';
import {GoogleAddressField,googleFreightSites,googleRouteAlternatives,type Point} from '@/app/_components/google-address-field';
import {encodeRoutePath} from '@/lib/hub/route-bearing-path';
import {transferTrips} from '@/lib/hub/route-bearing-transfer';
import type {RoadClass} from '@/lib/hub/route-bearing';
import styles from './workspace.module.css';

type Address={address:string;id?:string;point?:Point};
type Site=Address&{name:string};
type Equipment={truck:string;trailer?:string};
type Truck={id:string;reg:string;fixed?:string};
type Estimate={limit:{payloadKg:number;roadClass:RoadClass;factor:string}|null;problem?:string};
type Leg=Estimate&{miles:string;driveMinutes:string};
type Transfer={site:Site;first:Leg|null;last:Leg|null};
const tonnes=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2});
const labels:Record<RoadClass,string>={0:'BK1 antagen',1:'BK1',2:'BK2',3:'BK3',4:'BK4',5:'BK4 med villkor'};
const kg=(leg:Leg|null)=>leg?.limit?.payloadKg??null;
const ton=(value:number)=>tonnes.format(Math.floor(value/10)/100)+' t';
const waypoint=(site:Address)=>({...site,address:site.id||site.point||site.address.includes(',')?site.address:site.address.trim()+', Sverige'});

export default function BearingTransfer({mapsKey,origin,destination,centre,vehicle,trucks,directKg}:{
  mapsKey:string;origin:Address;destination:Address;centre:Point;vehicle:Equipment;trucks:Truck[];directKg:number|null;
}){
  const [sites,setSites]=useState<Site[]>([]);
  const [manual,setManual]=useState<Address>({address:''});
  const [delivery,setDelivery]=useState('');
  const [results,setResults]=useState<Transfer[]>([]);
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const request=useRef<AbortController|null>(null);
  const second=trucks.find(t=>t.id===delivery);
  const lastVehicle=second?{truck:second.id,trailer:second.fixed}:vehicle;

  async function search(manualSite?:Address,discover=false){
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);setResults([]);setNotice('');
    const signal=controller.signal;
    try{
      const candidates:Site[]=manualSite?[{...manualSite,name:manualSite.address}]:
        discover?await googleFreightSites(mapsKey,centre):sites;
      if(signal.aborted)return;
      if(discover)setSites(candidates);
      if(!candidates.length){setNotice('Inga terminaler hittades nära begränsningen. Välj en omlastningsplats för att pröva den.');return;}
      async function evaluate(equipment:Equipment,start:Address,end:Address):Promise<Leg|null>{
        const [route]=await googleRouteAlternatives(mapsKey,waypoint(start),waypoint(end),[],false);
        if(!route||signal.aborted)return null;
        const response=await fetch('/api/kpi/ruttbarighet',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...equipment,encodedPaths:[encodeRoutePath(route.path)]}),signal});
        const data=await response.json();
        if(!response.ok||!Array.isArray(data)||!data[0])return null;
        return {...data[0],miles:route.miles,driveMinutes:route.driveMinutes};
      }
      const evaluated=await Promise.all(candidates.map(async site=>{
        const [first,last]=await Promise.allSettled([evaluate(vehicle,origin,site),evaluate(lastVehicle,site,destination)]);
        return {site,first:first.status==='fulfilled'?first.value:null,last:last.status==='fulfilled'?last.value:null};
      }));
      if(signal.aborted)return;
      const alternatives=manualSite?evaluated:evaluated.filter(({first})=>(kg(first)??0)>Math.max(0,directKg??0));
      setResults(alternatives.sort((a,b)=>{
        const getsThrough=(item:Transfer)=>Number((kg(item.last)??0)>0);
        return getsThrough(b)-getsThrough(a)||(kg(b.first)??0)-(kg(a.first)??0)||
          Number(a.first?.driveMinutes??Infinity)-Number(b.first?.driveMinutes??Infinity);
      }));
      if(!alternatives.length)setNotice(evaluated.some(x=>x.first?.limit)
        ?'Ingen beräknad terminal ger högre lasttak på den första etappen. Du kan pröva en egen plats.'
        :'Lasttaket till de hittade terminalerna kunde inte beräknas. Du kan pröva en egen plats.');
    }catch{
      if(!signal.aborted)setNotice('Det gick inte att söka eller beräkna omlastning. Du kan pröva en egen plats.');
    }finally{if(!signal.aborted)setBusy(false);}
  }
  const discoverSites=useEffectEvent(()=>search(undefined,true));
  useEffect(()=>{
    // Defer the automatic search so a remount can cancel the first invocation.
    const timer=setTimeout(()=>void discoverSites(),0);
    return ()=>{clearTimeout(timer);request.current?.abort();};
  },[]);

  return <section className={styles.routeCard}>
    <h3>Omlastning före viktbegränsning</h3>
    <div className={styles.formGrid}>
      <GoogleAddressField label="Omlastningsplats" value={manual.address} placeId={manual.id} point={manual.point}
        placeholder="Sök terminal, adress eller välj på kartan" autocomplete onChange={(address,id,point)=>{
          request.current?.abort();setBusy(false);setManual({address,id,point});setResults([]);setNotice('');
        }}/>
      <label>Fordon för sista etappen<select disabled={busy} value={delivery} onChange={event=>{
        setDelivery(event.target.value);setResults([]);setNotice('');
      }}>
        <option value="">Samma ekipage</option>
        {trucks.filter(t=>t.id!==vehicle.truck||vehicle.trailer&&!t.fixed).map(t=>
          <option value={t.id} key={t.id}>{t.reg}{t.fixed?' med fast släp':' som enkelbil'}</option>)}
      </select></label>
    </div>
    <div className={styles.formActions}><button type="button" disabled={busy}
      onClick={()=>void search(manual.address.trim()?manual:undefined,!manual.address.trim()&&!sites.length)}>
      {busy?'Kontrollerar omlastning…':'Beräkna omlastning'}
    </button></div>
    {notice&&<p role="status">{notice}</p>}
    {results.length>0&&<p>Kontrollera med platsägaren att omlastning är tillåten och att platsen passar ekipaget och godset.</p>}
    {results.map(({site,first,last},i)=>{
      const firstKg=kg(first),lastKg=kg(last),trips=transferTrips(firstKg,lastKg);
      const point=site.point;
      const url='https://www.google.com/maps/search/?'+new URLSearchParams({api:'1',query:point?point.lat+','+point.lng:site.address});
      return <article key={site.id??site.address} className={styles.routeCard}>
        <h3>{i===0&&trips?'Omlastningsförslag · ':''}{site.name}</h3>
        {site.name!==site.address&&<p>{site.address}</p>}
        <a href={url} target="_blank" rel="noreferrer">Visa omlastningsplatsen på kartan</a>
        <div className={styles.tableScroll}>
          <table className={styles.table}><thead><tr><th>Etapp</th><th>Preliminärt lasttak</th><th>Avstånd</th><th>Körtid</th><th>Begränsning</th></tr></thead>
          <tbody>{([['Till omlastning',first],['Från omlastning till mål',last]] as const).map(([label,leg])=>
            <tr key={label}><th>{label}</th><td>{leg?.limit?<strong>{ton(leg.limit.payloadKg)}</strong>:'—'}</td>
              <td>{leg?tonnes.format(Number(leg.miles))+' mil':'—'}</td><td>{leg?Math.round(Number(leg.driveMinutes))+' min':'—'}</td>
              <td>{leg?.limit?labels[leg.limit.roadClass]+' · '+leg.limit.factor:leg?.problem??'Etappen kunde inte beräknas.'}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {trips!==null&&firstKg!==null
          ?<p><strong>{trips} lass på sista etappen</strong> för att köra vidare {ton(firstKg)} från ett fullt inkommande lass.</p>
          :<p>Välj ett lättare fordon för sista etappen eller pröva en annan plats.</p>}
      </article>;
    })}
  </section>;
}
