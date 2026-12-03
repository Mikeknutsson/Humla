'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {defaultDetails,fieldLabels,inScope,type Evidence,type Pair,type Technical,type Workspace} from '@/lib/hub/vehicle-weights/model';
import type {extractCandidates} from '@/lib/hub/vehicle-weights/import';
import {mergeMissingRegistryFields} from '@/lib/hub/vehicle-weights/registry-import';
import {validField} from '@/lib/hub/vehicle-weights/validate';
import {callWeights} from './api';
import styles from './weights.module.css';

type Field=keyof Technical;
type Candidate=Omit<ReturnType<typeof extractCandidates>[number],'page'> & {page?:number};
type ImportFile={reference:string;candidates:Candidate[];source?:'fordonskontrollen';unmatched?:number};
const fields=Object.keys(fieldLabels) as Field[];
const lists: Field[]=['axleGapsMm','axles','groups','profiles'];
const textual: Field[]=['axleConfiguration','body','hitchType','restrictions','firstRegistered'];
const sources: Record<Evidence['origin'],string>={fordonskontrollen:'Fordonskontrollen',registration:'Registreringsbevis',project:'Projektunderlag',manual:'Manuell uppgift / vägning'};
const fieldString=(v:unknown)=>v===undefined?'':typeof v==='object'?JSON.stringify(v,null,2):String(v);
const asNumber=(v:string)=>v.trim()===''?undefined:Number(v.replace(',','.'));
const msg=(e:unknown)=>e instanceof Error?e.message:'Begäran kunde inte slutföras.';
const priority: Record<Evidence['origin'],number>={fordonskontrollen:1,registration:2,project:3,manual:4};

export function Administration({workspace,today}: {workspace:Workspace;today:string}) {
  const router=useRouter();
  const [config,setConfig]=useState(workspace.config);
  const [version,setVersion]=useState(workspace.version);
  const [query,setQuery]=useState('');
  const [vehicle,setVehicle]=useState(workspace.assets.find(a=>inScope(a,config))?.id??'');
  const [reference,setReference]=useState('');
  const [origin,setOrigin]=useState<Evidence['origin']>('manual');
  const [verify,setVerify]=useState(false);
  const [report,setReport]=useState<{error:boolean;text:string}>();
  const [busy,setBusy]=useState(false);
  const [raw,setRaw]=useState<Partial<Record<Field,string>>>({});
  const [imports,setImports]=useState<ImportFile[]>([]);
  const [reviewed,setReviewed]=useState<Record<string,boolean>>({});
  const [importOrigin,setImportOrigin]=useState<'registration'|'project'>('registration');
  const [pair,setPair]=useState<Pair>({truck:'',trailer:''});
  const [confirm,setConfirm]=useState(false);
  const options=workspace.assets.filter(a=>[a.reg,a.make,a.model,a.internal].join(' ').toLowerCase().includes(query.toLowerCase())||a.id===vehicle);
  const names=new Map(workspace.assets.map(a=>[a.id,a.reg]));
  const asset=workspace.assets.find(a=>a.id===vehicle);
  const details=config.vehicles[vehicle]??defaultDetails();
  const evidence=():Evidence=>({origin,reference:reference.trim(),verifiedOn:verify?today:undefined});

  function updateVehicle(patch: Partial<typeof details>) {
    setConfig(prev=>({...prev,vehicles:{...prev.vehicles,[vehicle]:{...details,...patch}}}));
    setConfirm(false);
  }

  function stageField(key: Field) {
    const input=raw[key];
    if (input===undefined) return;
    if (!reference.trim()) {setReport({error:true,text:'Ange källa eller referens för uppgiften.'});return;}
    let value: unknown;
    try {
      value=input.trim()===''?undefined:lists.includes(key)?JSON.parse(input):
        textual.includes(key)?input.trim():key==='carrierIncluded'?input==='true':asNumber(input);
    } catch {setReport({error:true,text:`${fieldLabels[key]} behöver giltig JSON.`});return;}
    if (key==='profiles' && value && typeof value==='object' && !Array.isArray(value)) {
      value=Object.fromEntries(Object.entries(value).map(([name,p])=>[name,
        p && typeof p==='object' && !Array.isArray(p) ? {...p,evidence:evidence()} : p]));
    }
    if (value!==undefined&&!validField(key,value)) {setReport({error:true,text:`Kontrollera formatet för ${fieldLabels[key]}.`});return;}
    const current=details.evidence[key];
    if (current?.verifiedOn && priority[current.origin]<priority[origin] && value!==undefined) {
      setReport({error:true,text:'Fältet har en verifierad källa med högre prioritet. Använd motsvarande källa för en rättelse.'});return;
    }
    const technical={...details.technical}, provenance={...details.evidence};
    delete technical[key];delete provenance[key];
    if (value!==undefined) {Object.assign(technical,{[key]:value});provenance[key]=evidence();}
    if (key!=='profiles' && fieldString(value)!==fieldString(details.technical[key]) && technical.profiles) {
      // En ändring i fordonsuppgifter kräver att den tidigare lastprofilen kontrolleras på nytt.
      technical.profiles=Object.fromEntries(Object.entries(technical.profiles).map(([name,p])=>[name,{...p,evidence:{...p.evidence,verifiedOn:undefined}}]));
    }
    if (key==='profiles'&&technical.profiles) {
      technical.profiles=Object.fromEntries(Object.entries(technical.profiles).map(([name,p])=>[name,{...p,evidence:evidence()}]));
    }
    updateVehicle({technical,evidence:provenance});
    setRaw(prev=>Object.fromEntries(Object.entries(prev).filter(([field])=>field!==key)));
    setReport({error:false,text:'Fältet har lagts till i ändringarna.'});
  }

  async function save() {
    setBusy(true);
    try {
      const result=await callWeights<{version:number}>({action:'save',version,config});
      setVersion(result.version);setConfirm(false);
      setReport({error:false,text:'Fordonsunderlaget har sparats.'});router.refresh();
    } catch (e) {setReport({error:true,text:msg(e)});}
    finally {setBusy(false);}
  }

  async function upload(files: File[]) {
    setBusy(true);
    const errors: string[]=[];
    for (const pdf of files) {
      try {
        const input=new FormData();input.set('pdf',pdf);
        const result=await callWeights<ImportFile>(input);
        if (!result.candidates.length) errors.push(`${pdf.name}: Inget registreringsnummer kunde läsas i textlagret.`);
        else setImports(prev=>[...prev.filter(x=>x.reference!==result.reference),result]);
      } catch (e) {errors.push(`${pdf.name}: ${msg(e)}`);}
    }
    setReport({error:errors.length>0,text:errors.join(' ')||'PDF-filerna är lästa. Granska värdena före godkännande.'});
    setBusy(false);
  }

  async function fetchFordonskontroll() {
    setBusy(true);
    try {
      const file=await callWeights<ImportFile>({action:'fetch-fordonskontrollen'});
      if (!file.candidates.length) {
        setReport({error:true,text:'Fordonskontroll gav inga tekniska uppgifter för förvalda fordon.'});
        return;
      }
      setImports(prev=>[file,...prev.filter(x=>x.source!=='fordonskontrollen')]);
      setReviewed({});
      setReport({error:false,text:`Tekniska uppgifter hämtade för ${file.candidates.length} fordon. ${file.unmatched??0} i urvalet fick inget underlag.`});
    } catch (e) {setReport({error:true,text:msg(e)});}
    finally {setBusy(false);}
  }

  function acceptMissing(file: ImportFile) {
    const merged=mergeMissingRegistryFields(config,file.candidates,today,file.reference);
    setConfig(merged.config);setConfirm(false);
    setReport({error:false,text:merged.fields
      ? `${merged.fields} nya fält på ${merged.vehicles} fordon har lagts till. Spara ändringarna när du har granskat dem.`
      : 'Alla hämtade fält har redan sparade värden. Eventuella avvikelser visas vid fordonet.'});
  }

  function accept(file: ImportFile,row: Candidate,index: number) {
    const source=file.source??importOrigin;
    const id=row.matches[0];
    const old=config.vehicles[id]??defaultDetails();
    const technical={...old.technical}, provenance={...old.evidence};
    const key=`${file.reference}/${index}`;
    let count=0;
    for (const [k,v] of Object.entries(row.fields)) {
      const field=k as Field;
      if (!reviewed[`${key}/${k}`]||!validField(field,v)||
          (provenance[field]?.verifiedOn && priority[provenance[field].origin]<priority[source])) continue;
      Object.assign(technical,{[k]:v});
      provenance[field]={origin:source,reference:`${file.reference} · ${row.page===undefined?row.reg:`Sida ${row.page}`}`,verifiedOn:today};
      count++;
    }
    if (!count) {setReport({error:true,text:'Välj minst ett fält som har granskats.'});return;}
    if (technical.profiles) technical.profiles=Object.fromEntries(Object.entries(technical.profiles).map(([name,p])=>[name,{...p,evidence:{...p.evidence,verifiedOn:undefined}}]));
    setConfig(prev=>({...prev,vehicles:{...prev.vehicles,[id]:{...old,technical,evidence:provenance}}}));
    setReviewed(prev=>Object.fromEntries(Object.entries(prev).filter(([checked])=>!checked.startsWith(`${key}/`))));
    setConfirm(false);
    setReport({error:false,text:`${row.reg}: ${count} godkända fält har lagts till i ändringarna.`});
  }

  function stagePair() {
    if (!pair.truck||!pair.trailer) return;
    setConfig(prev=>({...prev,pairs:[...prev.pairs.filter(p=>p.truck!==pair.truck||p.trailer!==pair.trailer),{
      ...pair,evidence:reference.trim()?evidence():pair.evidence,
    }]}));setConfirm(false);setPair({truck:'',trailer:''});
  }

  const pending=config!==workspace.config && JSON.stringify(config)!==JSON.stringify(workspace.config);
  const fleet=workspace.assets.filter(a=>inScope(a,config));
  return <>
    <section className="panel"><div className={styles.row}><h2>Datakvalitet och publicering av underlag</h2>
      <span>{fleet.filter(a=>a.kind==='truck').length} lastbilar · {fleet.filter(a=>a.kind==='trailer').length} släp</span></div>
      <p>{fleet.filter(a=>Object.values(config.vehicles[a.id]?.evidence??{}).some(e=>e.verifiedOn)).length} fordon med verifierade fält
        {' · '}{fleet.filter(a=>!Object.keys(config.vehicles[a.id]?.technical??{}).length).length} fordon saknar tekniska värden
        {' · '}Version {version}</p>
      <div className={styles.row}><label className={styles.check}><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> Jag har granskat ändringar och källor</label>
        <button type="button" className="primary" disabled={!pending||!confirm||busy||Object.keys(raw).length>0} onClick={()=>void save()}>Spara ändringar</button></div>
      {report&&<p role={report.error?'alert':'status'}>{report.text}</p>}
    </section>
    <section className="panel"><h2>Fordon och tekniska uppgifter</h2>
      <p>Kontrollera fordonets viktklass innan det inkluderas. Nya poster kommer från Fordonskontrollens synk.</p>
      <div className={styles.controls}>
        <label>Sök i fordonsregistret<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <label>Fordon<select value={vehicle} onChange={e=>{setVehicle(e.target.value);setRaw({});}}>
          <option value="">Välj fordon</option>{options.map(a=><option key={a.id} value={a.id}>{a.reg} · {a.make} {a.model} · {a.internal||'—'}{inScope(a,config)?'':' · Granska viktklass'}</option>)}</select></label>
      </div>
      <div className={styles.controls}>
        <label>Källtyp<select value={origin} onChange={e=>setOrigin(e.target.value as Evidence['origin'])}>
          {Object.entries(sources).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label>Källreferens<input maxLength={500} value={reference} onChange={e=>setReference(e.target.value)}/></label>
        <label className={styles.check}><input type="checkbox" checked={verify} onChange={e=>setVerify(e.target.checked)}/> Markera bekräftade värden som verifierade</label>
      </div>
      {asset&&<>
        <div className={styles.controls}>
          <label>Ingår i tunga fordonsflottan<select value={details.scope??''} onChange={e=>updateVehicle({scope:e.target.value==='include'?'include':e.target.value==='exclude'?'exclude':undefined})}>
            <option value="">Viktklass behöver granskas</option><option value="include">Ingår</option><option value="exclude">Exkluderat</option></select></label>
          {asset.kind==='truck'&&<label className={styles.check}><input type="checkbox" checked={details.noTow??false} onChange={e=>updateVehicle({noTow:e.target.checked})}/> Lastbil utan drag</label>}
          {asset.kind==='trailer'&&<label className={styles.check}><input type="checkbox" checked={details.machineOnly??false} onChange={e=>updateVehicle({machineOnly:e.target.checked})}/> Maskinsläp</label>}
        </div>
        <details><summary>Redigera tekniska uppgifter för {asset.reg}</summary>
          <p>Axlar anges framifrån och axelgrupper räknas från index 0. Ange dokumenterad tom axelvikt och lastandel för varje axel. Lastandelarna ska tillsammans bli 1.</p>
          <details><summary>Format för axelgrupper och lastprofil</summary>
            <pre>{'Axlar: [{"technicalKg":10000,"driven":false,"twin":false,"air":false}]\nAxelgrupper: [{"first":1,"count":2,"technicalKg":19000}]\nLastprofil: {"material":{"carrierKg":0,"equipmentKg":0,"emptyAxlesKg":[5500,6500],"payloadShares":[0.3,0.7]}}\nExempelsiffror. Använd fordonets egna uppgifter och källreferens.'}</pre>
          </details>
          <div className={styles.editor}>{fields.map(key=>{
            const value=raw[key]??fieldString(details.technical[key]);
            const old=details.evidence[key];
            const update=(v:string)=>setRaw(prev=>({...prev,[key]:v}));
            return <div key={key}><label>{fieldLabels[key]}
              {lists.includes(key)?<textarea rows={3} value={value} onChange={e=>update(e.target.value)}/>:
                key==='carrierIncluded'?<select value={value} onChange={e=>update(e.target.value)}><option value="">Saknas</option><option value="true">Ja</option><option value="false">Nej</option></select>:
                <input value={value} type={key==='firstRegistered'?'date':'text'} onChange={e=>update(e.target.value)}/>}</label>
              <small>{old?.reference??'Källa saknas'} {old?.verifiedOn&&` · ${old.verifiedOn}`}</small>
              <button type="button" className="secondary" disabled={raw[key]===undefined} onClick={()=>stageField(key)}>Lägg till ändring</button>
              {raw[key]!==undefined&&<button type="button" className="secondary" onClick={()=>setRaw(prev=>Object.fromEntries(Object.entries(prev).filter(([k])=>k!==key)))}>Ångra</button>}
            </div>;
          })}</div>
        </details>
      </>}
    </section>
    <section className="panel"><h2>Hämta fordonsuppgifter</h2>
      <p>Hämta tillgängliga vikter och mått för aktiva fordon i viktmodulen via den befintliga anslutningen.</p>
      <button type="button" className="secondary" disabled={busy} onClick={()=>void fetchFordonskontroll()}>Hämta från Fordonskontroll</button>
      <h3>Importera registreringsbevis</h3>
      <div className={styles.controls}>
        <label>Källtyp för import<select value={importOrigin} onChange={e=>setImportOrigin(e.target.value as typeof importOrigin)}><option value="registration">Registreringsbevis</option><option value="project">Projektunderlag</option></select></label>
        <label>PDF-filer<input type="file" accept=".pdf,application/pdf" multiple disabled={busy} onChange={e=>{
          const files=Array.from(e.target.files??[]);e.target.value='';if (files.length) void upload(files);
        }}/></label>
      </div>
      {imports.map(file=><details key={file.reference} open><summary>{file.reference.split(' · ')[0]} · {file.candidates.length} fordon</summary>
        {file.source&&<button type="button" className="secondary" disabled={busy} onClick={()=>acceptMissing(file)}>Lägg till nya uppgifter</button>}
        {file.candidates.map((row,i)=>{
          const current=config.vehicles[row.matches[0]];
          const key=`${file.reference}/${i}`;
          return <div className={styles.review} key={key}>
            <h3>{row.reg}{row.page!==undefined&&` · sida ${row.page}`}</h3>
            {row.matches.length!==1&&<p>{row.matches.length?'Flera exakta träffar i registret.':'Registreringsnumret saknas i fordonsregistret.'}</p>}
            {row.ambiguous.length>0&&<p>Flera lästa värden för {row.ambiguous.map(k=>fieldLabels[k]).join(', ')}.</p>}
            {!Object.keys(row.fields).length&&<p>Inga tekniska värden kunde läsas automatiskt.</p>}
            {Object.entries(row.fields).map(([k,value])=>{
              const field=k as Field;
              const old=current?.technical[field], evidence=current?.evidence[field];
              const conflict=old!==undefined&&fieldString(old)!==fieldString(value);
              const higher=evidence?.verifiedOn&&priority[evidence.origin]<priority[file.source??importOrigin];
              return <label className={styles.check} key={k}><input type="checkbox" disabled={row.matches.length!==1||!!higher||!validField(field,value)}
                checked={reviewed[`${key}/${k}`]??false} onChange={e=>setReviewed(prev=>({...prev,[`${key}/${k}`]:e.target.checked}))}/>
                {fieldLabels[field]}: {fieldString(value)} {conflict&&<strong> · Konflikt, sparat värde {fieldString(old)}</strong>} {higher&&' · Högre prioritet på sparad källa'}</label>;
            })}
            <button type="button" className="secondary" disabled={row.matches.length!==1||!Object.keys(reviewed).some(k=>k.startsWith(`${key}/`)&&reviewed[k])} onClick={()=>accept(file,row,i)}>Godkänn valda fält</button>
          </div>;
        })}
      </details>)}
    </section>
    <section className="panel"><h2>Lastbärare och standardvikter</h2>
      {config.carriers.map(c=><div className={styles.controls} key={c.id}>
        <label>Lastbärare<input value={c.name} maxLength={100} onChange={e=>{setConfig(prev=>({...prev,carriers:prev.carriers.map(x=>x.id===c.id?{...x,name:e.target.value}:x)}));setConfirm(false);}}/></label>
        <label>Vikt (kg)<input type="number" min="0" max="30000" value={c.kg} onChange={e=>{setConfig(prev=>({...prev,carriers:prev.carriers.map(x=>x.id===c.id?{...x,kg:e.target.valueAsNumber}:x)}));setConfirm(false);}}/></label>
        <label className={styles.check}><input type="checkbox" checked={c.assumed} disabled={c.id==='grus'} onChange={e=>{setConfig(prev=>({...prev,carriers:prev.carriers.map(x=>x.id===c.id?{...x,assumed:e.target.checked}:x)}));setConfirm(false);}}/> Standardvikt</label>
        {c.source&&<small>{c.source}</small>}
        {c.id!=='grus'&&<button className="secondary" type="button" onClick={()=>{setConfig(prev=>({...prev,carriers:prev.carriers.filter(x=>x.id!==c.id)}));setConfirm(false);}}>Ta bort</button>}
      </div>)}
      <button className="secondary" type="button" onClick={()=>{setConfig(prev=>({...prev,carriers:[...prev.carriers,{id:crypto.randomUUID(),name:'',kg:0,assumed:false}]}));setConfirm(false);}}>Lägg till lastbärare</button>
    </section>
    <section className="panel"><h2>Kombinationer och kopplingsunderlag</h2>
      <p>Ange en dokumenterad kombinationsgräns från kopplingsunderlaget. För verifiering krävs i nuvarande beräkningsmodell en koppling utan vertikal stödlast.</p>
      <div className={styles.controls}>
        <label>Lastbil<select value={pair.truck} onChange={e=>setPair(p=>({...p,truck:e.target.value,evidence:undefined}))}><option value="">Välj lastbil</option>
          {fleet.filter(a=>a.kind==='truck').map(a=><option key={a.id} value={a.id}>{a.reg}</option>)}</select></label>
        <label>Släpvagn<select value={pair.trailer} onChange={e=>setPair(p=>({...p,trailer:e.target.value,evidence:undefined}))}><option value="">Välj släp</option>
          {fleet.filter(a=>a.kind==='trailer').map(a=><option key={a.id} value={a.id}>{a.reg}</option>)}</select></label>
        <label>Regel<select value={pair.rule??''} onChange={e=>setPair(p=>({...p,rule:(e.target.value||undefined) as Pair['rule']}))}><option value="">Kopplingsuppgifter</option><option value="fixed">Fast</option><option value="blocked">Spärrad</option><option value="current">Befintlig</option></select></label>
        <label>Typ / beskrivning<input value={pair.label??''} onChange={e=>setPair(p=>({...p,label:e.target.value}))}/></label>
        {([['couplingKg','Verifierad gräns för ekipaget (kg)'],['gapMm','Mellan bilens sista och släpets första axel (mm)'],['lengthMm','Ekipagets längd (mm)']] as const).map(([k,label])=>
          <label key={k}>{label}<input type="number" min="1" value={pair[k]??''} onChange={e=>setPair(p=>({...p,[k]:asNumber(e.target.value),evidence:undefined}))}/></label>)}
        <label className={styles.check}><input type="checkbox" checked={pair.zeroVertical??false} onChange={e=>setPair(p=>({...p,zeroVertical:e.target.checked,evidence:undefined}))}/> Ingen vertikal stödlast</label>
        <label className={styles.check}><input type="checkbox" checked={pair.bk4Over64??false} onChange={e=>setPair(p=>({...p,bk4Over64:e.target.checked,evidence:undefined}))}/> Dokumenterat tekniskt godkänt över 64 ton på BK4</label>
      </div>
      <button className="secondary" type="button" disabled={!pair.truck||!pair.trailer} onClick={stagePair}>Lägg till ändring</button>
      <ul>{config.pairs.map(p=><li key={`${p.truck}/${p.trailer}`}>{names.get(p.truck)} + {names.get(p.trailer)} · {p.label||({fixed:'Fast',blocked:'Spärrad',current:'Befintlig'}[p.rule??'current'])}
        {' '}<button type="button" className="secondary" onClick={()=>setPair(p)}>Redigera</button>
        {' '}<button type="button" className="secondary" onClick={()=>{setConfig(prev=>({...prev,pairs:prev.pairs.filter(x=>x!==p)}));setConfirm(false);}}>Ta bort</button></li>)}</ul>
    </section>
  </>;
}
