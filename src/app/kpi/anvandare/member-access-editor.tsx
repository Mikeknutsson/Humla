'use client';
import {useState} from 'react';
import {useFormStatus} from 'react-dom';
import {basePermissions,basesFor,basePermissionState,dashboardFeatures,featureCode,featureRequirements, type BaseCode, type FeatureId} from '@/lib/hub/dashboard-features';
import styles from './member-access-editor.module.css';

export type MemberAccess={permissions:Partial<Record<BaseCode,boolean>>;overrides:Record<string,boolean>};
const groups=['Moduler','Uppföljning','Verktyg','Rapporter','Styrning & ekonomi','Administration'] as const;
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
  const effectiveCount=basePermissions.filter(p=>basePermissionState(p.code,current,overrides).effective).length;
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
    <div className={styles.heading}>
      <div><h3>Behörigheter för användaren</h3><span>{effectiveCount} av {basePermissions.length} grundbehörigheter aktiva · {count} av {dashboardFeatures.length} funktioner tillgängliga</span></div>
      <Save dirty={!!Object.keys(changes).length}/>
    </div>
    <section className={styles.base} aria-label="Grundbehörigheter">
      <div className={styles.sectionHeading}><h3>1. Grundbehörigheter – datarättigheter</h3><span className={styles.dataBadge}>Styr åtkomst i Hubben</span></div>
      <p>Här bestämmer du vilken gemensam data användaren får läsa och ändra. Kryssrutorna ger eller tar bort grundbehörigheten för just den här användaren.</p>
      <div className={styles.baseGrid}>{basePermissions.map(p=>{
        const state=basePermissionState(p.code,current,overrides);
        const isInherited=!!state.inherited;
        const showEffective=state.canDenyInheritance&&isInherited;
        const checked=showEffective||state.direct;
        const label=isInherited?'Ingår via '+state.inherited:state.effective?(state.individuallySet?'Individuellt tillåten':'Tillåten via profil'):(state.individuallySet?'Individuellt spärrad':'Ej tilldelad');
        const kind=p.code==='kpi.manage'||p.code==='transport.workspace.manage'||p.code==='workshop.workspace.manage'?'Läsa & ändra':p.code==='kpi.read'||p.code==='fleet.read'?'Läsa':'Använda';
        return <div key={p.code} className={styles.baseCard} data-active={state.effective}>
          <div className={styles.baseCardMeta}><span>{kind}</span><span className={state.effective?styles.activeStatus:styles.inactiveStatus}>{state.effective?'Aktiv':'Inaktiv'}</span></div>
          <label className={styles.baseOption}>
            <input id={userId+'-'+p.code} type="checkbox" checked={checked} onChange={e=>setBase(p.code,e.target.checked)}/>
            <span><strong>{p.label}</strong><small>{p.description}</small></span>
          </label>
          <div className={styles.source}>{label}</div>
          {isInherited&&!state.canDenyInheritance&&<small className={styles.inheritance}>Kryssrutan styr direkt tilldelning. Den ärvda åtkomsten finns kvar så länge den överordnade rättigheten är aktiv.</small>}
          {showEffective&&<small className={styles.inheritance}>Avmarkera för att spärra viktberäkningar trots ärvd transportbehörighet.</small>}
        </div>;
      })}</div>
    </section>
    <div className={styles.sectionHeading}><h3>2. Funktioner i Humla</h3><span>{count} tillgängliga</span></div>
    <p className={styles.help}>Välj sedan vilka sidor och verktyg användaren får öppna. En grå funktion visar vilken grundbehörighet eller profil som behövs. Gemensam data följer grundbehörigheterna ovan, även om en enskild sida döljs.</p>
    <div className={styles.groups}>{groups.map(group=>{
      const features=dashboardFeatures.filter(f=>f.group===group);
      const enabled=features.filter(f=>base[f.base]);
      const selected=enabled.filter(f=>isAllowed(f.id)).length;
      return <section className={styles.group} key={group}>
        <header><h4>{group}</h4><small>{selected}/{features.length}</small></header>
        {!!enabled.length&&<div className={styles.groupActions}><button type="button" onClick={()=>setFeatures(enabled.map(f=>f.id),true)}>Markera alla</button><button type="button" onClick={()=>setFeatures(enabled.map(f=>f.id),false)}>Rensa alla</button></div>}
        {features.map(f=><label key={f.id} className={base[f.base]?styles.option:styles.disabledOption}>
          <input type="checkbox" disabled={!base[f.base]} checked={base[f.base]&&isAllowed(f.id)} onChange={e=>setFeatures([f.id],e.target.checked)}/>
          <span>{f.label}{!base[f.base]&&<small>{featureRequirements[f.base]}</small>}</span>
        </label>)}
      </section>;
    })}</div>
    <footer className={styles.footer}><span>{Object.keys(changes).length?'Du har osparade ändringar.':'Alla ändringar är sparade.'}</span><div><button type="button" className="secondary" disabled={!Object.keys(changes).length} onClick={()=>setChanges({})}>Återställ</button><Save dirty={!!Object.keys(changes).length}/></div></footer>
  </form>;
}

