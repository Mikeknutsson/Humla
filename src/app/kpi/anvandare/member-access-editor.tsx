'use client';
import {useState} from 'react';
import {useFormStatus} from 'react-dom';
import {basePermissions,basesFor,dashboardFeatures,featureCode, type BaseCode, type FeatureId} from '@/lib/hub/dashboard-features';
import styles from './member-access-editor.module.css';

export type MemberAccess={permissions:Partial<Record<BaseCode,boolean>>;overrides:Record<string,boolean>};
const groups=['Uppföljning','Verktyg','Rapporter','Styrning & ekonomi','Administration'] as const;
function Save({dirty}:{dirty:boolean}){
  const {pending}=useFormStatus();
  return <button type="submit" className="primary" disabled={!dirty||pending}>{pending?'Sparar…':'Spara behörigheter'}</button>;
}
export function MemberAccessEditor({userId,role,initial,action}:{userId:string;role:string;initial:MemberAccess;action:(data:FormData)=>Promise<void>}){
  const [changes,setChanges]=useState<Record<string,boolean>>({});
  const current={...initial.permissions,...Object.fromEntries(basePermissions.filter(p=>Object.hasOwn(changes,p.code)).map(p=>[p.code,changes[p.code]]))};
  const overrides={...initial.overrides,...changes};
  const base=basesFor(role,current,overrides);
  const isAllowed=(id:FeatureId)=>overrides[featureCode(id)]!==false;
  const count=dashboardFeatures.filter(f=>base[f.base]&&isAllowed(f.id)).length;
  function setBase(code:BaseCode,value:boolean){
    setChanges(prev=>{
      const next={...prev};
      if(value===!!initial.permissions[code]&&!(code==='vehicle_weights.use'&&initial.overrides[code]===undefined))delete next[code];
      else next[code]=value;
      if(code==='kpi.manage'&&value&&!current['kpi.read'])next['kpi.read']=true;
      if(code==='kpi.read'&&!value&&current['kpi.manage'])next['kpi.manage']=false;
      return next;
    });
  }
  function setFeatures(ids:FeatureId[],value:boolean){
    setChanges(prev=>{
      const next={...prev};
      for(const id of ids){const code=featureCode(id);if(value===(initial.overrides[code]!==false))delete next[code];else next[code]=value;}
      return next;
    });
  }
  return <form action={action} className={styles.editor}>
    <input type="hidden" name="id" value={userId}/>
    <input type="hidden" name="changes" value={JSON.stringify(changes)}/>
    <div className={styles.heading}><div><h3>Åtkomst till Humla</h3><span>{count} av {dashboardFeatures.length} funktioner tillgängliga</span></div></div>
    <details className={styles.base}><summary>Grundbehörigheter till data</summary>
      <p>Aktivera en grundbehörighet om en funktion är gråmarkerad. Dessa rättigheter styr tillgången till gemensamma data i Hubben och kan ge åtkomst till flera funktioner. Områdestilldelningar hanteras separat.</p>
      <div className={styles.baseGrid}>{basePermissions.map(p=><label key={p.code} className={styles.baseOption}>
        <input type="checkbox" checked={!!current[p.code]} onChange={e=>setBase(p.code,e.target.checked)}/>
        <span><strong>{p.label}</strong><small>{p.description}</small></span>
      </label>)}</div>
    </details>
    <p className={styles.help}>Kryssa i funktioner som användaren ska kunna öppna i Humla. Avmarkerade funktioner döljs i menyn och spärras vid direkt navigering. Gemensamma data följer grundbehörigheten ovan.</p>
    <div className={styles.groups}>{groups.map(group=>{
      const features=dashboardFeatures.filter(f=>f.group===group);
      const enabled=features.filter(f=>base[f.base]);
      const selected=enabled.filter(f=>isAllowed(f.id)).length;
      return <section className={styles.group} key={group}>
        <header><h4>{group}</h4><small>{selected}/{features.length}</small></header>
        {!!enabled.length&&<div className={styles.groupActions}><button type="button" onClick={()=>setFeatures(enabled.map(f=>f.id),true)}>Markera alla</button><button type="button" onClick={()=>setFeatures(enabled.map(f=>f.id),false)}>Rensa alla</button></div>}
        {features.map(f=><label key={f.id} className={base[f.base]?styles.option:styles.disabledOption}>
          <input type="checkbox" disabled={!base[f.base]} checked={base[f.base]&&isAllowed(f.id)} onChange={e=>setFeatures([f.id],e.target.checked)}/>
          <span>{f.label}{!base[f.base]&&<small>{f.base==='route'||f.base==='foreman'?'Kräver en kompatibel användarprofil':'Grundbehörighet saknas'}</small>}</span>
        </label>)}
      </section>;
    })}</div>
    <footer className={styles.footer}><span>{Object.keys(changes).length?'Du har osparade ändringar.':'Alla ändringar är sparade.'}</span><div><button type="button" className="secondary" disabled={!Object.keys(changes).length} onClick={()=>setChanges({})}>Återställ</button><Save dirty={!!Object.keys(changes).length}/></div></footer>
  </form>;
}
