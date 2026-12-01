'use client';
import {useEffect,useState} from 'react';
type Status={ready:boolean;configured:boolean;stored?:boolean;connected:boolean;connectedAt?:string;lastSync?:string;redirectUri:string};
export default function FortnoxSettings(){
 const [status,setStatus]=useState<Status|null>(null),[id,setId]=useState(''),[secret,setSecret]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[denied,setDenied]=useState(false);
 async function load(){try{const r=await fetch('/api/integrationer/fortnox/settings',{cache:'no-store'});if(r.status===403){setDenied(true);return;}const data=await r.json();if(!r.ok)throw Error(data.error);setStatus(data);}catch{setMessage('Kunde inte läsa Fortnox-inställningarna.');}}
 useEffect(()=>{void load();},[]);
 async function save(){setBusy(true);setMessage('');try{const r=await fetch('/api/integrationer/fortnox/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId:id,clientSecret:secret})});const data=await r.json();if(!r.ok)throw Error(data.error);setId('');setSecret('');setMessage('Uppgifterna sparades. Anslut nu till Fortnox.');await load();}catch(e){setMessage(e instanceof Error?e.message:'Kunde inte spara.');}finally{setBusy(false);}}
 if(denied)return null;
 return <section className="section"><span className="label">HUMLA HUB · FORTNOX API</span><h2>Fortnox – inställningar</h2>
 <p><strong>{!status?'Hämtar status…':status.connected?'Ansluten':status.configured?'Konfigurerad – inte ansluten':'Ej konfigurerad'}</strong></p>
 {status&&<><p>Senaste hämtning av fakturaunderlag: {status.lastSync?new Date(status.lastSync).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm'}):'Ingen registrerad'}</p>
 <label>Redirect URI<input readOnly value={status.redirectUri} style={{width:'100%'}}/></label><button type="button" className="secondary" onClick={()=>void navigator.clipboard.writeText(status.redirectUri).then(()=>setMessage('Redirect URI kopierad.')).catch(()=>setMessage('Kopiera adressen manuellt.'))}>Kopiera Redirect URI</button>
 {!status.ready?<p role="alert">Servern saknar en giltig FORTNOX_ENCRYPTION_KEY eller nödvändig serverkonfiguration. Konfigurera den i Vercel först.</p>:!status.connected&&<form onSubmit={e=>{e.preventDefault();void save();}} autoComplete="off" style={{display:'grid',gap:12,maxWidth:650,marginTop:16}}>
 <label>Client ID<input required value={id} onChange={e=>setId(e.target.value)} maxLength={512} autoComplete="off" style={{width:'100%'}}/></label>
 <label>Client Secret<input required type="password" value={secret} onChange={e=>setSecret(e.target.value)} maxLength={2048} autoComplete="new-password" style={{width:'100%'}}/></label>
 <button type="submit" disabled={busy||!id.trim()||!secret.trim()}>{busy?'Sparar…':'Spara API-uppgifter'}</button>
 <small>Uppgifterna krypteras på servern och visas inte efter sparning. Endast ägare kan ändra dem.</small></form>}
 {status.configured&&!status.connected&&<p><a className="button" href="/api/integrationer/fortnox/connect">Anslut till Fortnox</a></p>}
 {status.connected&&<p>Klientuppgifterna är låsta medan anslutningen är aktiv för att skydda befintliga tokens.</p>}
 </>}{message&&<p role="status">{message}</p>}</section>;
}
