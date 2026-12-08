'use client';

import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {attachmentTypes,classes,dateFields,externalFields,fieldLabels,presets,standard,weightLabels,type AssetCard,type AttachmentType,type CarrierOption,type Field,type Options,type ReportRequest,type ReportRow,type Selection} from '@/lib/hub/vehicle-cards/model';
import styles from './workspace.module.css';

const api='/api/kpi/fordonsunderlag';
type History = {id:string;customer:string;project:string;reference:string;vehicles:{truck:string;trailer:string|null}[];issued_at:string;issuer:string;version:number;file_names:string[]};
type Profile={name:string;options:Options};
type Upload={id:string;vehicle:string;type:AttachmentType|'photo';file:File};
const selectedOf=(a:AssetCard):Selection=>({truck:a.id,trailer:!a.ambiguous&&a.trailers.length===1?a.trailers[0]:undefined});
const stateLabels={verified:'Verifierad',review:'Behöver verifieras',expired:'Utgången'};
const date=(s:string)=>s.slice(0,10);

async function json(response:Response) {
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data)throw Error(data?.error??'Humla kunde inte slutföra åtgärden.');
  return data;
}

export function VehicleCards({assets,areas,carriers,canManage,initialAsset}:{assets:AssetCard[];areas:string[];carriers:CarrierOption[];canManage:boolean;initialAsset?:string}) {
  const router=useRouter();
  const initial=assets.find(a=>a.id===initialAsset);
  const [selections,setSelections]=useState<Selection[]>(initial?.kind==='truck'?[selectedOf(initial)]:[]);
  const [search,setSearch]=useState('');
  const [area,setArea]=useState('');
  const [customer,setCustomer]=useState('');
  const [project,setProject]=useState('');
  const [reference,setReference]=useState('');
  const [options,setOptions]=useState<Options>(standard);
  const [mode,setMode]=useState<ReportRequest['mode']>('combined');
  const [profile,setProfile]=useState('');
  const [profiles,setProfiles]=useState<Profile[]>([]);
  const [history,setHistory]=useState<History[]>([]);
  const [files,setFiles]=useState<{id:string;names:string[]}>();
  const [documents,setDocuments]=useState<string[]>([]);
  const [uploads,setUploads]=useState<Upload[]>([]);
  const [attachmentVehicle,setAttachmentVehicle]=useState('');
  const [attachmentType,setAttachmentType]=useState<AttachmentType|'photo'>('inspection_protocol');
  const [assetId,setAssetId]=useState(initial?.id??'');
  const [field,setField]=useState<Field>('year');
  const [rows,setRows]=useState<ReportRow[]>([]);
  const [preview,setPreview]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const trucks=assets.filter(a=>a.kind==='truck');
  const trailers=assets.filter(a=>a.kind==='trailer');
  const selectedAssets=assets.filter(a=>selections.some(s=>s.truck===a.id||s.trailer===a.id));
  const card=assets.find(a=>a.id===assetId);

  useEffect(()=>{
    let active=true;
    fetch(api).then(json).then(data=>{
      if(active){setProfiles(data.profiles??[]);setHistory(data.history??[]);}
    }).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview);},[preview]);

  function invalidate(){setRows([]);setPreview('');setFiles(undefined);}
  function choose(list:Selection[]){
    setSelections(list);
    const ids=new Set(list.flatMap(s=>s.trailer?[s.truck,s.trailer]:[s.truck]));
    const allowed=new Set(assets.filter(a=>ids.has(a.id)).flatMap(a=>a.documents.map(d=>d.id)));
    setDocuments(old=>old.filter(id=>allowed.has(id)));
    setUploads(old=>old.filter(f=>ids.has(f.vehicle)));
    invalidate();
  }
  function toggleTruck(truck:AssetCard) {
    choose(selections.some(s=>s.truck===truck.id)?selections.filter(s=>s.truck!==truck.id):[...selections,selectedOf(truck)]);
    setAssetId(truck.id);
  }
  function applyOptions(next:Options) {
    if(next.transport!==options.transport)choose(selections.map(({truck,trailer})=>({truck,trailer})));
    setOptions(next);invalidate();
  }
  async function run(action:'check'|'preview'|'issue') {
    setBusy(true);setError('');setMessage('');
    try {
      const payload={action,customer,project,reference,selections,options,mode,documentIds:documents,issue:action==='issue'};
      if(action!=='issue')setRows((await json(await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,action:'check'})}))).rows);
      if(action==='check')return;
      const form=new FormData();
      form.set('request',JSON.stringify(payload));
      for(const upload of uploads){
        const purpose=upload.type==='photo'?'photo':'attachment';
        form.append([purpose,upload.vehicle,upload.type,upload.id].join(':'),upload.file);
      }
      const result=await fetch(api,{method:'POST',body:form});
      if(!result.ok)await json(result);
      if(action==='preview'){setPreview(URL.createObjectURL(await result.blob()));return;}
      const issued=await json(result);
      setFiles({id:issued.id,names:issued.files.map((f:{name:string})=>f.name)});
      setMessage('Utfärdat och sparat · '+issued.number);
      setHistory((await json(await fetch(api))).history);
    }catch(cause){setError(cause instanceof Error?cause.message:'Åtgärden kunde inte slutföras.');}
    finally{setBusy(false);}
  }
  async function save(payload:object,refresh=false) {
    setBusy(true);setError('');setMessage('');
    try {
      const result=await json(await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}));
      setMessage(result.message);
      if(refresh){invalidate();router.refresh();}
      else setProfiles((await json(await fetch(api))).profiles);
    }catch(cause){setError(cause instanceof Error?cause.message:'Ändringen kunde inte sparas.');}
    finally{setBusy(false);}
  }

  return <div className={styles.workspace}>
    <section className="panel">
      <h2>Välj fordon</h2>
      <div className={styles.grid}>
        <label>Sök lastbil<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Regnummer, bilnummer eller märke"/></label>
        <label>Verksamhetsområde<select value={area} onChange={e=>setArea(e.target.value)}><option value="">Alla områden</option>{areas.map(a=><option key={a}>{a}</option>)}</select></label>
        {area&&<button type="button" className="secondary" onClick={()=>choose([...selections,...trucks.filter(t=>t.area===area&&!selections.some(s=>s.truck===t.id)).map(selectedOf)])}>Lägg till hela området</button>}
      </div>
      <div className={styles.picker}>
        {trucks.filter(t=>(!area||t.area===area)&&[t.reg,t.facts.internal?.value,t.facts.make?.value].join(' ').toLocaleLowerCase('sv-SE').includes(search.toLocaleLowerCase('sv-SE'))).map(t=>
          <label key={t.id}><input type="checkbox" checked={selections.some(s=>s.truck===t.id)} onChange={()=>toggleTruck(t)}/><strong>{t.reg}</strong> {t.facts.internal?.value}</label>)}
      </div>
      {selections.length>0&&<div className="table-wrap"><table><thead><tr><th>Lastbil</th><th>Släp för underlaget</th><th>Lastbärare bil</th><th>Lastbärare släp</th></tr></thead><tbody>
        {selections.map(s=>{
          const t=trucks.find(t=>t.id===s.truck)!;
          const replace=(patch:Partial<Selection>)=>choose(selections.map(other=>other.truck===s.truck?{...other,...patch}:other));
          return <tr key={s.truck}><th scope="row"><button type="button" className="secondary" onClick={()=>setAssetId(t.id)}>{t.reg}</button>{t.ambiguous&&<small> Kontrollera kopplingen</small>}</th>
            <td><select aria-label={'Släp till '+t.reg} value={s.trailer??''} onChange={e=>replace({trailer:e.target.value||undefined,trailerCarrier:undefined})}><option value="">Enkelbil</option>
              {trailers.map(x=><option key={x.id} value={x.id}>{x.reg} {x.facts.internal?.value} {t.trailers.includes(x.id)?'· Enhetskoppling':''}</option>)}</select></td>
            {(['truck','trailer'] as const).map(kind=>{
              const key=kind==='truck'?'truckCarrier':'trailerCarrier';
              return <td key={kind}><select aria-label={'Lastbärare '+kind+' '+t.reg} value={s[key]??''} disabled={kind==='trailer'&&!s.trailer} onChange={e=>replace({[key]:e.target.value||undefined})}>
                <option value="">Fordonsunderlagets standard</option>
                {carriers.filter(c=>(!c.kind||c.kind===kind)&&(!c.transport||c.transport===options.transport)).map(c=><option key={c.id} value={c.id}>{c.name}{c.assumed?' · behöver verifieras':''}</option>)}
              </select></td>;
            })}
          </tr>;
        })}
      </tbody></table></div>}
    </section>

    <section className="panel">
      <h2>Rapportinställningar</h2>
      <div className={styles.grid}>
        <label>Beställare<input value={customer} maxLength={140} onChange={e=>{setCustomer(e.target.value);invalidate();}}/></label>
        <label>Projekt<input value={project} maxLength={140} onChange={e=>{setProject(e.target.value);invalidate();}}/></label>
        <label>Referens<input value={reference} maxLength={140} onChange={e=>{setReference(e.target.value);invalidate();}}/></label>
        <label>Transport<select value={options.transport} onChange={e=>applyOptions({...options,transport:e.target.value as Options['transport']})}><option value="material">Material</option><option value="machine">Maskin</option></select></label>
        <label>Rapportprofil<select defaultValue="" onChange={e=>applyOptions(profiles.find(p=>p.name===e.target.value)?.options??standard)}><option value="">Välj profil</option>
          {[...new Set([...presets,...profiles.map(p=>p.name)])].map(p=><option key={p}>{p}</option>)}</select></label>
        <label>Spara profil som<input value={profile} maxLength={80} onChange={e=>setProfile(e.target.value)}/></label>
        <button type="button" className="secondary" disabled={busy||!profile.trim()} onClick={()=>save({action:'profile',name:profile,options})}>Spara profil</button>
      </div>
      <fieldset className={styles.checks}><legend>Uppgifter som ska visas</legend>
        {externalFields.map(f=><label key={f}><input type="checkbox" checked={options.fields.includes(f)} onChange={e=>applyOptions({...options,fields:e.target.checked?[...options.fields,f]:options.fields.filter(x=>x!==f)})}/>{fieldLabels[f]}</label>)}
      </fieldset>
    </section>

    {selectedAssets.length>0&&<section className="panel">
      <h2>Bilagor och fordonsfoto</h2>
      {selectedAssets.flatMap(a=>a.documents.map(d=><label key={d.id} className={styles.attachment}>
        <input type="checkbox" checked={documents.includes(d.id)} onChange={e=>{setDocuments(e.target.checked?[...documents,d.id]:documents.filter(x=>x!==d.id));invalidate();}}/>
        {a.reg} · {attachmentTypes[d.type]} · {d.name}
      </label>))}
      <div className={styles.grid}>
        <label>Fordon<select value={attachmentVehicle} onChange={e=>setAttachmentVehicle(e.target.value)}><option value="">Välj fordon</option>{selectedAssets.map(a=><option key={a.id} value={a.id}>{a.reg}</option>)}</select></label>
        <label>Typ<select value={attachmentType} onChange={e=>setAttachmentType(e.target.value as typeof attachmentType)}>{Object.entries(attachmentTypes).map(([v,label])=><option key={v} value={v}>{label}</option>)}<option value="photo">Fordonsfoto (lastbil)</option></select></label>
        <label>Fil<input type="file" disabled={!selectedAssets.some(a=>a.id===attachmentVehicle&&(attachmentType!=='photo'||a.kind==='truck'))}
          accept={attachmentType==='photo'?'image/jpeg,image/png':'application/pdf'} onChange={e=>{
          const file=e.target.files?.[0];if(file){setUploads(old=>[...old.filter(f=>attachmentType!=='photo'||f.type!=='photo'||f.vehicle!==attachmentVehicle),
            {id:crypto.randomUUID(),vehicle:attachmentVehicle,type:attachmentType,file}]);invalidate();}e.target.value='';
        }}/></label>
      </div>
      {uploads.map(u=><div className={styles.attachment} key={u.id}>{assets.find(a=>a.id===u.vehicle)?.reg} · {u.file.name} <button type="button" className="secondary" onClick={()=>{setUploads(uploads.filter(f=>f.id!==u.id));invalidate();}}>Ta bort</button></div>)}
    </section>}

    <section className="panel">
      <h2>Kvalitetskontroll och export</h2>
      <div className={styles.actions}>
        <button type="button" className="secondary" disabled={busy||!selections.length} onClick={()=>run('check')}>Kontrollera underlag</button>
        <button type="button" className="secondary" disabled={busy||!selections.length} onClick={()=>run('preview')}>Förhandsgranska PDF</button>
        <label>Exportformat<select value={mode} onChange={e=>setMode(e.target.value as typeof mode)}><option value="combined">Gemensam PDF</option><option value="separate">En PDF per ekipage</option><option value="excel">Excel och valda bilagor</option></select></label>
        <button type="button" className="primary" disabled={busy||!customer.trim()||!rows.length||rows.some(r=>r.problems.length>0)} onClick={()=>run('issue')}>Utfärda och spara</button>
      </div>
      {busy&&<p role="status">Arbetar…</p>}{error&&<p role="alert" className={styles.error}>{error}</p>}{message&&<p role="status">{message}</p>}
      {rows.map(r=><details key={r.truck.id} open={r.problems.length>0}>
        <summary>{r.truck.reg}{r.trailer?' + '+r.trailer.reg:''} · {r.problems.length?r.problems.length+' poster att kontrollera':'Verifierat underlag'}</summary>
        <p>Senaste synkronisering · {r.truck.reg} {r.truck.syncedAt?date(r.truck.syncedAt):'saknas'}{r.trailer?' · '+r.trailer.reg+' '+(r.trailer.syncedAt?date(r.trailer.syncedAt):'saknas'):''}</p>
        {r.problems.length>0&&<ul>{r.problems.map(p=><li key={p}>{p}</li>)}</ul>}
        <div className="table-wrap"><table><thead><tr><th>Vikter</th>{classes.map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>
          {weightLabels.map((label,i)=><tr key={label}><th scope="row">{label}</th>{classes.map(k=><td key={k}>{r.weights[k].values?.[i]?.toLocaleString('sv-SE')??'–'}</td>)}</tr>)}
        </tbody></table></div>
        {classes.map(k=>r.weights[k].status!=='verified'&&<details key={k}><summary>{k} · {r.weights[k].reason}</summary>
          {r.weights[k].missing.length>0&&<ul>{r.weights[k].missing.map(m=><li key={m}>{m}</li>)}</ul>}</details>)}
      </details>)}
      {preview&&<iframe className={styles.preview} src={preview} title="Förhandsgranskning av fordonskort"/>}
      {files&&<ul>{files.names.map((name,i)=><li key={name}><a href={api+'?id='+files.id+'&file='+i}>{name}</a></li>)}</ul>}
    </section>

    <section className="panel">
      <h2>Fordonskort i registret</h2>
      <label>Fordon<select value={assetId} onChange={e=>setAssetId(e.target.value)}><option value="">Välj fordon</option>{assets.map(a=><option key={a.id} value={a.id}>{a.reg} {a.facts.internal?.value} {a.facts.type?.value}</option>)}</select></label>
      {card&&<>
        <p>{card.reg} · Senaste synkronisering {card.syncedAt?date(card.syncedAt):'saknas'}</p>
        {card.trailers.length>0&&<p>Släp enligt Enhetskoppling · {card.trailers.map(id=>trailers.find(t=>t.id===id)?.reg).join(', ')}</p>}
        {canManage&&<button type="button" className="secondary" disabled={busy} onClick={()=>save({action:'sync',id:card.id},true)}>Synkronisera fordon</button>}
        <div className={styles.grid}>
          {[['Grunduppgifter',Object.keys(fieldLabels).slice(0,8)],['Kontroller och besiktningar',Object.keys(fieldLabels).slice(8)]].map(([heading,keys])=><div key={String(heading)}><h3>{heading}</h3>
            <dl>{(keys as Field[]).map(f=><div key={f}><dt>{fieldLabels[f]}</dt><dd>{card.facts[f]?.value??'Saknas'}
              {card.facts[f]&&<small> · {stateLabels[card.facts[f]!.state]} · {card.facts[f]!.source}{card.facts[f]!.at?' · '+date(card.facts[f]!.at!):''}</small>}</dd></div>)}</dl>
          </div>)}
          <div><h3>Tekniska vikter och axlar</h3>{card.weights.length?<dl>{card.weights.map(w=><div key={w.label}><dt>{w.label}</dt><dd>{w.value} <small>{[w.source??'Behöver verifieras',w.at&&date(w.at)].filter(Boolean).join(' · ')}</small></dd></div>)}</dl>:<p>Tekniskt viktunderlag saknas.</p>}</div>
        </div>
        {card.followUp&&<p>Föreläggande om efterkontroll · {card.followUp}</p>}
        {card.drivingProhibited&&<p role="alert">Registrerat körförbud</p>}
        <p>Tillhörande dokument · {card.documents.map(d=>d.name).join(', ')||'saknas'}</p>
        {canManage&&<form key={card.id+'-'+field} className={styles.grid} action={f=>save({action:'correction',id:card.id,field,value:f.get('value'),evidence:f.get('evidence')},true)}>
          <label>Fält att komplettera<select value={field} onChange={e=>setField(e.target.value as Field)}>{Object.entries(fieldLabels).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
          <label>Verifierat värde<input name="value" type={dateFields.includes(field)?'date':'text'} required maxLength={140} defaultValue={card.facts[field]?.value}/></label>
          <label>Källa eller dokumentreferens<input name="evidence" required minLength={3} maxLength={240}/></label>
          <button type="submit" className="secondary" disabled={busy}>Spara verifierad uppgift</button>
        </form>}
      </>}
    </section>

    <section className="panel"><h2>Dokumenthistorik</h2>
      {history.length?<div className="table-wrap"><table><thead><tr><th>Beställare / projekt</th><th>Fordon</th><th>Utfärdat</th><th>Version</th><th>Filer</th></tr></thead><tbody>
        {history.map(h=><tr key={h.id}><td>{[h.customer,h.project,h.reference].filter(Boolean).join(' / ')}</td>
          <td>{h.vehicles.map(v=>v.truck+(v.trailer?' + '+v.trailer:'')).join(', ')}</td><td>{date(h.issued_at)} · {h.issuer}</td><td>{h.version}</td>
          <td>{h.file_names.map((name,i)=><div key={name}><a href={api+'?id='+h.id+'&file='+i}>{name}</a></div>)}</td></tr>)}
      </tbody></table></div>:<p>Inga utfärdade fordonsunderlag.</p>}
    </section>
  </div>;
}
