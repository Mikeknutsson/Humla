import Link from 'next/link';
import {
  budgetMatches,categories,centers,finance,kinds,monthsFor,percent,referenceShares,seasonShares,totals,
  type BudgetDetail,type BudgetLine,
} from '@/lib/budget/model';
import {changeBudget} from './actions';
import {BudgetExport} from './export';
import styles from './budget.module.css';

type Search = Record<string,string|undefined>;
type Props = {detail:BudgetDetail; search:Search};
const directionLabel = {external:'Extern', internal:'Intern'};
const mutable = (detail:BudgetDetail) => ['working','scenario'].includes(detail.kind);
const pct = (n:number|null) => n===null ? '–' : percent.format(n)+' %';

function ActionFields({action,detail,search}: Props & {action:string}) {
  return <>
    <input type="hidden" name="action" value={action}/>
    <input type="hidden" name="id" value={detail.id}/>
    <input type="hidden" name="revision" value={detail.revision}/>
    {['tab','center','group','unit','month','direction','sort'].map(key=>search[key] && <input key={key} type="hidden" name={key} value={search[key]}/>)}
  </>;
}

export function GenerateBudget({sample}: {sample?:BudgetDetail['basis']['one_offs']}) {
  return <details>
    <summary>Generera budgetförslag för 2026/27</summary>
    <form action={changeBudget} className={styles.form}>
      <input type="hidden" name="action" value="generate"/>
      <label>Namn<input name="name" required maxLength={100} defaultValue="Historisk referens 2026/27"/></label>
      <fieldset><legend>Jämförelseår</legend>
        <label className={styles.check}><input name="history" type="checkbox" value="2024" defaultChecked/>2024/25</label>
        <label className={styles.check}><input name="history" type="checkbox" value="2025" defaultChecked/>2025/26</label>
        <p>Från 2026/27 ingår september och oktober. Kostnadsunderlag för 2024/25 saknas i det publicerade underlaget.</p>
      </fieldset>
      {sample?.length ? <fieldset><legend>Engångsposter att granska</legend>
        {sample.map(item=><label key={item.fact_id} className={styles.check}>
          <input type="checkbox" name="exclude" value={item.fact_id} defaultChecked={item.excluded}/>
          Exkludera {item.occurred_on} · KST {item.cost_center} · konto {item.account} · {finance.format(item.amount)}
        </label>)}
      </fieldset> : null}
      <button type="submit">Generera och spara referensbudget</button>
    </form>
  </details>;
}

export function VersionTools({detail,search}: Props) {
  return <details>
    <summary>Hantera version · {kinds[detail.kind]}</summary>
    <form action={changeBudget} className={styles.controls}>
      <ActionFields action="copy" detail={detail} search={search}/>
      <label>Namn på kopian<input name="name" maxLength={100} required/></label>
      <label>Typ<select name="kind"><option value="working">Arbetsbudget</option><option value="scenario">Scenario</option></select></label>
      <button className="secondary">Skapa ny version</button>
    </form>
    {detail.kind==='working' && <form action={changeBudget} className={styles.controls}>
      <ActionFields action="approve" detail={detail} search={search}/>
      <label className={styles.check}><input type="checkbox" required/>Jag vill fastställa och låsa den här versionen</label>
      <button>Fastställ budget</button>
    </form>}
    <details><summary>Ändringshistorik</summary>
      <ul>{detail.changes.map(c=><li key={c.revision}>Revision {c.revision} · {actionName[c.action]??c.action} · {new Date(c.changed_at).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm'})}
        {typeof c.details.note==='string' && <> · {c.details.note}</>}
        {typeof c.details.result_effect==='number' && <> · resultateffekt {finance.format(c.details.result_effect)}</>}
        {typeof c.details.unallocated==='number' && <> · ofördelat {finance.format(c.details.unallocated)}</>}
      </li>)}</ul>
    </details>
  </details>;
}

const actionName: Record<string,string> = {
  generate:'Genererade referensbudget',copy:'Kopierade version',edit:'Ändrade budgetpost',approve:'Fastställde budget',
  allocate:'Fördela omsättningsmål',assumption:'Ändrade förutsättning',investment:'Lade till investering',
  manual:'Lade till budgetpost',forecast:'Skapade prognos',
};

function MetricCards({lines}: {lines:BudgetLine[]}) {
  const t=totals(lines);
  const data = [
    ['Intäkter',finance.format(t.revenue)],['Kostnader',finance.format(t.cost)],
    ['Resultat före overhead',finance.format(t.beforeOverhead)],['Resultat',finance.format(t.result)],['Marginal',pct(t.margin)],
  ];
  return <div className="metrics-grid">{data.map(([label,value])=><div key={label} className="metric-card"><span>{label}</span><strong>{value}</strong></div>)}</div>;
}

function SummaryTable({lines,query,byUnit=false}: {lines:BudgetLine[];query:URLSearchParams;byUnit?:boolean}) {
  const grouped = Map.groupBy(lines,line=>byUnit ? (line.object_id??line.unit_name) : (line.cost_center+' · '+line.business_group));
  const sort = query.get('sort');
  const groups = [...grouped].map(([key,rows])=>({key,rows,t:totals(rows)}));
  groups.sort((a,b)=>{
    if (sort==='revenue'||sort==='cost') return b.t[sort]-a.t[sort];
    if (sort==='result') return a.t.result-b.t.result;
    if (sort==='margin') return (a.t.margin??Infinity)-(b.t.margin??Infinity);
    return (byUnit?a.rows[0].unit_name:a.key).localeCompare(byUnit?b.rows[0].unit_name:b.key,'sv');
  });
  return <div className={styles.scroll}><table>
    <thead><tr><th>{byUnit?'Ekonomisk enhet':'Verksamhetsgrupp'}</th><th>Intäkter</th><th>Kostnader</th><th>Resultat</th><th>Marginal</th><th>Marginalmål</th><th>Omsättning vid mål</th></tr></thead>
    <tbody>{groups.map(({key,rows,t})=>{
      const unit=rows[0];
      const targets=[...new Set(rows.map(r=>r.margin_target).filter((n):n is number=>typeof n==='number'))];
      const target=targets.length===1 ? targets[0] : null;
      const required=target!==null && target<100 && t.revenue>0 ? t.cost/(1-target/100) : null;
      return <tr key={key}><th scope="row">{byUnit&&unit.object_id
        ? <Link prefetch={false} href={'/kpi/budget?'+new URLSearchParams({...Object.fromEntries(query),tab:'units',unit:unit.object_id})}>{unit.unit_name}</Link>
        : byUnit ? unit.unit_name : <details><summary>{key}</summary>
          {[...new Map(rows.map(r=>[r.object_id??r.unit_name,r])).values()].sort((a,b)=>a.unit_name.localeCompare(b.unit_name,'sv')).map(r=>
            <div key={r.object_id??r.unit_name}>{r.object_id ? <Link prefetch={false} href={'/kpi/budget?'+new URLSearchParams({
              ...Object.fromEntries(query),tab:'units',unit:r.object_id,
            })}>{r.unit_name}</Link>:r.unit_name}</div>)}
        </details>}</th><td>{finance.format(t.revenue)}</td><td>{finance.format(t.cost)}</td>
        <td className={t.result<0?styles.bad:styles.good}>{finance.format(t.result)}</td>
        <td className={target!==null&&t.margin!==null&&t.margin<target?styles.bad:undefined}>{pct(t.margin)}</td><td>{pct(target)}</td>
        <td>{required===null?'–':finance.format(required)}</td></tr>;
    })}</tbody>
  </table></div>;
}

function UnitDetails({detail,lines,search}: Props & {lines:BudgetLine[]}) {
  const canEdit=mutable(detail);
  return <section className="panel"><h2>Budgetposter</h2>
    {!lines.length && <p>Inga budgetposter i urvalet. Vid saknad historik kan du lägga in en post manuellt i en arbetsbudget.</p>}
    {lines.length>0 && <div className={styles.scroll}><table>
      <thead><tr><th>Månad</th><th>Kategori</th><th>Typ</th><th>Belopp</th></tr></thead>
      <tbody>{lines.map(line=><tr key={line.id}><td>{line.period.slice(0,7)}</td><td>{categories[line.category]??line.category}{line.note&&<> · {line.note}</>}</td>
        <td>{line.kind==='revenue'?'Intäkt':'Kostnad'} · {directionLabel[line.direction]}</td>
        <td>{canEdit ? <form action={changeBudget} className={styles.controls}>
          <ActionFields action="edit" detail={detail} search={search}/><input type="hidden" name="line" value={line.id}/>
          <input name="amount" inputMode="decimal" required defaultValue={line.amount} aria-label={'Belopp för '+line.period+' '+line.category}/>
          <button className="secondary">Spara</button>
        </form> : finance.format(line.amount)}</td>
      </tr>)}</tbody>
    </table></div>}
    {canEdit && <NewLine detail={detail} search={search}/>}
  </section>;
}

function NewLine({detail,search,investment=false}: Props & {investment?:boolean}) {
  const units=[...new Map(detail.basis.units.filter(u=>u.object_id&&u.cost_center).map(u=>[u.object_id!,u])).values()]
    .sort((a,b)=>a.unit_name.localeCompare(b.unit_name,'sv'));
  const investmentCategories=['depreciation','fixed','service_repair','other'];
  return <details open={investment || undefined}>
    <summary>{investment?'Registrera investeringskostnad':'Lägg till budgetpost'}</summary>
    <form action={changeBudget} className={styles.form}>
      <ActionFields action={investment?'investment':'manual'} detail={detail} search={search}/>
      <div className={styles.controls}>
        <label>Enhet<select name="object_id" defaultValue={search.unit??''} required>
          <option value="">Välj enhet</option>
          {units.map(u=><option key={u.object_id} value={u.object_id!}>{u.unit_name}</option>)}
        </select></label>
        <label>Kostnadsställe<select name="line_center" defaultValue={search.center??''} required>
          <option value="">Välj kostnadsställe</option>
          {Object.entries(centers).map(([code,name])=><option key={code} value={code}>{code} · {name}</option>)}
        </select></label>
        <label>Månad<select name="period" required>{monthsFor(detail.fiscal_year).map(m=><option key={m.period} value={m.period}>{m.label}</option>)}</select></label>
        {investment?<><input type="hidden" name="kind" value="cost"/><input type="hidden" name="line_direction" value="external"/></>
          :<><label>Typ<select name="kind"><option value="cost">Kostnad</option><option value="revenue">Intäkt</option></select></label>
            <label>Uppdrag<select name="line_direction"><option value="external">Externt</option><option value="internal">Internt</option></select></label></>}
        <label>Kategori<select name="category">{Object.entries(categories).filter(([key])=>investment?investmentCategories.includes(key):key!=='unclassified')
          .map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label>Belopp i kr<input name="amount" inputMode="decimal" required/></label>
      </div>
      <label>Beskrivning<input name="note" maxLength={200} required/></label>
      <button>Spara budgetpost</button>
    </form>
  </details>;
}

function Seasons({detail,lines}: {detail?: BudgetDetail;lines:BudgetLine[]}) {
  const months=monthsFor(detail?.fiscal_year??2026);
  const seasonPercent=new Intl.NumberFormat('sv-SE',{minimumFractionDigits:2,maximumFractionDigits:2});
  const columns = [['30',''],['20',''],['30','external'],['20','external'],['30','internal'],['20','internal']];
  const calculated=columns.map(([center,direction])=>seasonShares(months.map(m=>totals(lines.filter(l=>
    l.period===m.period&&l.cost_center===center&&(!direction||l.direction===direction))).revenue)));
  function table(preliminary:boolean) {
    const descriptors=preliminary?columns.slice(0,4):columns;
    return <div className={styles.scroll}><table>
      <thead><tr><th>Månad</th>{descriptors.map(([center,direction])=><th key={center+direction}>{centers[center]} · {direction==='internal'?'interna':direction?'exkl. interna':'inkl. interna'}</th>)}</tr></thead>
      <tbody>{months.map(({period,label},m)=><tr key={period}><th scope="row">{label}</th>
        {descriptors.map(([center,direction],i)=><td key={center+direction}>{preliminary?referenceShares[m][i]+' %':calculated[i]?seasonPercent.format(calculated[i]![m]/100)+' %':'–'}</td>)}
      </tr>)}</tbody>
      <tfoot><tr><th>Totalt</th>{descriptors.map(([center,direction],i)=><td key={center+direction}>
        {preliminary?referenceShares.reduce((sum,row)=>sum+row[i],0)+' %':calculated[i]?'100 %':'–'}
      </td>)}</tr></tfoot>
    </table></div>;
  }
  return <section className="panel"><h2>Preliminära referensvärden</h2>{table(true)}
    {detail && <><h2>Säsongsprofil för vald version</h2>
      <p>Intäktsandelar baserade på budgetposterna. Vid gles enhetshistorik används verksamhetsgruppens profil när den finns.</p>
      {table(false)}
    </>}
  </section>;
}

function Forecast({detail,search,lines}:Props & {lines:BudgetLine[]}) {
  const months=monthsFor(detail.fiscal_year).filter(m=>!search.month||search.month===m.period||search.month==='ytd'&&m.period<=detail.basis.closed_through);
  const history=budgetMatches(detail.basis.closed_through,{...search,month:undefined});
  return <section className="panel"><h2>Rullande prognos</h2>
    {detail.kind==='forecast' ? <p>Utfall till och med {detail.basis.closed_through}. Senare månader visar prognos.</p>
      : <p>{detail.kind==='approved'?'Skapa en prognos med den fastställda budgeten som grund.':'Välj en fastställd budget för att skapa en prognos, eller öppna en sparad prognos.'}</p>}
    {detail.kind==='approved' && <form className={styles.controls} action={changeBudget}>
      <ActionFields action="forecast" detail={detail} search={search}/>
      <label>Prognosnamn<input name="name" required maxLength={100} defaultValue="Rullande prognos"/></label>
      <label>Senaste stängda månad<input name="closed_through" type="date" defaultValue={detail.basis.closed_through} required/></label>
      <label>Motivering vid ny stängd månad<input name="note" maxLength={200}/></label>
      <button>Skapa prognos</button>
    </form>}
    {detail.kind==='forecast' && <>{lines.length>0 ? <MetricCards lines={lines}/> : <p>Inga prognosposter i urvalet.</p>}<div className={styles.scroll}><table>
      <thead><tr><th>Månad</th><th>Underlag</th><th>Intäkter</th><th>Kostnader</th><th>Resultat</th><th>Resultat föregående år</th></tr></thead>
      <tbody>{months.map(m=>{
        const rows=lines.filter(line=>line.period===m.period);
        const t=totals(rows);
        const lastYear=detail.basis.monthly.filter(f=>f.fiscal_year===detail.fiscal_year-1&&f.period.slice(5)===m.period.slice(5)&&history(f));
        const lastResult=lastYear.some(f=>f.kind==='cost')&&lastYear.some(f=>f.kind==='revenue')
          ?totals(lastYear.map(f=>({...f,amount:f.actual}))).result:null;
        return <tr key={m.period}><th scope="row">{m.label}</th><td>{!rows.length?'Saknas':rows.some(line=>line.actual)?'Utfall':'Prognos'}</td>
          <td>{rows.length?finance.format(t.revenue):'–'}</td><td>{rows.length?finance.format(t.cost):'–'}</td><td>{rows.length?finance.format(t.result):'–'}</td>
          <td>{lastResult===null?'–':finance.format(lastResult)}</td></tr>;
      })}</tbody>
    </table></div></>}
  </section>;
}

function ActualComparison({detail,lines,search}: Props & {lines:BudgetLine[]}) {
  const match=budgetMatches(detail.basis.closed_through,search);
  const closed=detail.basis.closed_through;
  const months=monthsFor(detail.fiscal_year).filter(m=>!search.month||search.month===m.period||search.month==='ytd'&&m.period<=closed);
  const actual=detail.basis.monthly.filter(line=>line.fiscal_year===detail.fiscal_year&&match(line));
  return <section className="panel"><h2>Budget mot utfall</h2>
    <p>Utfall från den sparade KPI-generationen. Stängda månader till och med {closed}.</p>
    <MonthlyChart months={months} budget={lines} actual={actual} closed={closed}/>
    <div className={styles.scroll}><table>
      <thead><tr><th>Månad</th><th>Budget intäkt</th><th>Utfall intäkt</th><th>Budget kostnad</th><th>Utfall kostnad</th><th>Budget resultat</th><th>Utfall resultat</th><th>Avvikelse kr</th><th>Avvikelse %</th><th>Marginalavvikelse</th></tr></thead>
      <tbody>{months.map(m=>{
        const budget=totals(lines.filter(l=>l.period===m.period));
        const facts=actual.filter(l=>l.period===m.period);
        const covered=m.period<=closed&&facts.length>0;
        const outcome=totals(facts.map(f=>({...f,amount:f.actual})));
        const difference=outcome.result-budget.result;
        return <tr key={m.period}><th scope="row">{m.label}</th><td>{finance.format(budget.revenue)}</td><td>{covered?finance.format(outcome.revenue):'–'}</td>
          <td>{finance.format(budget.cost)}</td><td>{covered?finance.format(outcome.cost):'–'}</td>
          <td>{finance.format(budget.result)}</td><td>{covered?finance.format(outcome.result):'–'}</td>
          <td className={covered?(difference<0?styles.bad:styles.good):undefined}>{covered?finance.format(difference):'–'}</td>
          <td>{covered&&budget.result!==0?pct(100*difference/Math.abs(budget.result)):'–'}</td>
          <td>{covered&&outcome.margin!==null&&budget.margin!==null?percent.format(outcome.margin-budget.margin)+' pp':'–'}</td></tr>;
      })}</tbody>
    </table></div>
  </section>;
}

function MonthlyChart({months,budget,actual,closed}: {
  months:ReturnType<typeof monthsFor>;budget:BudgetLine[];
  actual:BudgetDetail['basis']['monthly'];closed:string;
}) {
  const values=months.map(({period,label})=>{
    const facts=actual.filter(line=>line.period===period);
    return {
      period,label,planned:totals(budget.filter(line=>line.period===period)).revenue,
      actual:period<=closed&&facts.length?totals(facts.map(line=>({...line,amount:line.actual}))).revenue:null,
    };
  });
  const max=Math.max(1,...values.flatMap(value=>[value.planned,value.actual??0]));
  return <figure className={styles.chart}>
    <figcaption>Intäkter per månad · <span className={styles.plannedKey}>Budget</span> · <span className={styles.actualKey}>Utfall</span></figcaption>
    <div role="presentation" className={styles.chartMonths}>
      {values.map(value=><div key={value.period} title={value.label+' · '+finance.format(value.planned)+(value.actual===null?'':' / '+finance.format(value.actual))}>
        <div className={styles.bars}><span style={{height:Math.max(0,value.planned)*100/max+'%'}}/>
          {value.actual!==null&&<span style={{height:Math.max(0,value.actual)*100/max+'%'}}/>}</div>
        <span>{value.label}</span>
      </div>)}
    </div>
  </figure>;
}

function Assumptions({detail,search}:Props) {
  return <section className="panel"><h2>Budgetförutsättningar</h2>
    <p>Procentjustering av befintliga budgetposter. Förändringen och resultateffekten sparas i versionshistoriken.</p>
    {mutable(detail)?<form action={changeBudget} className={styles.form}>
      <ActionFields action="assumption" detail={detail} search={search}/>
      <div className={styles.controls}>
        <label>Kategori<select name="category"><option value="revenue">Intäkter</option>
          {Object.entries(categories).filter(([key])=>!['unclassified','transport'].includes(key)).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Omfattning<select name="scope"><option value="all">Hela versionen</option><option value="cost_center">Kostnadsställe</option>
          <option value="business_group">Verksamhetsgrupp</option><option value="object_id">Ekonomisk enhet</option>
        </select></label>
        <label>Kod, namn eller Humla-ID<input name="scope_value" defaultValue={search.unit??search.center??''}/></label>
        <label>Förändring i procent<input name="percent" inputMode="decimal" required/></label>
      </div>
      <label>Förutsättning<input name="note" maxLength={200} required placeholder="Till exempel löneökning eller dieselpris"/></label>
      <button>Beräkna och spara</button>
    </form>:<p>Skapa en arbetsbudget eller ett scenario för att justera förutsättningarna.</p>}
  </section>;
}

function Simulation({detail,search}:Props) {
  const units=[...new Map(detail.budget.filter(u=>u.object_id&&u.kind==='revenue').map(u=>[u.object_id!,u])).values()]
    .sort((a,b)=>a.unit_name.localeCompare(b.unit_name,'sv'));
  return <section className="panel"><h2>Fördela omsättningsmål</h2>
    <p>Årsmålet för valt kostnadsställe fördelas enligt budgetposternas intäktsandelar. Låsta enheter behåller sina belopp.</p>
    {mutable(detail)?<form action={changeBudget} className={styles.form}>
      <ActionFields action="allocate" detail={detail} search={search}/>
      <div className={styles.controls}>
        <label>Kostnadsställe<select name="target_center" defaultValue={search.center??'30'}>{Object.entries(centers).map(([code,name])=>
          <option key={code} value={code}>{code} · {name}</option>)}</select></label>
        <label>Omsättningsmål i kr<input name="target" inputMode="decimal" required/></label>
      </div>
      <fieldset><legend>Lås enheter i omfördelningen</legend><div className={styles.locked}>
        {units.map(u=><label key={u.object_id} className={styles.check}><input name="locked" value={u.object_id!} type="checkbox"/>
          {u.unit_name} · KST {u.cost_center}</label>)}
      </div></fieldset>
      <button>Fördela och spara</button>
    </form>:<p>Skapa en arbetsbudget eller ett scenario för att fördela ett mål.</p>}
  </section>;
}

export function BudgetView({tab,detail,search,query}: {
  tab:string;detail?:BudgetDetail;search:Props['search'];query:URLSearchParams;
}) {
  if(tab==='versions')return null;
  const lines=detail?.budget.filter(budgetMatches(detail.basis.closed_through,search))??[];
  if (tab==='season') return <Seasons detail={detail} lines={detail?.budget.filter(line=>budgetMatches(detail.basis.closed_through,{...search,month:undefined,direction:undefined})(line) && (!search.group||line.business_group===search.group))??[]}/>;
  if (!detail) return <section className="panel"><p>Generera en referensbudget för att börja.</p></section>;
  const units=[...new Map(detail.basis.units.map(u=>[u.unit_id,u])).values()];
  const covered=new Set(detail.budget.map(l=>l.object_id).filter(Boolean));
  const uncoupled=units.filter(u=>!u.object_id||!u.cost_center||!covered.has(u.object_id));
  if (tab==='actual') return <ActualComparison detail={detail} lines={lines} search={search}/>;
  if (tab==='forecast') return <Forecast detail={detail} search={search} lines={lines}/>;
  if (tab==='assumptions') return <Assumptions detail={detail} search={search}/>;
  if (tab==='simulation') return <Simulation detail={detail} search={search}/>;
  if (tab==='investments') return <section className="panel"><h2>Investeringar och avskrivningar</h2>
    {mutable(detail)?<NewLine detail={detail} search={search} investment/>:<p>Skapa en arbetsbudget för att lägga till investeringsposter.</p>}
    <ul>{detail.changes.filter(c=>c.action==='investment').map(c=><li key={c.revision}>
      {String(c.details.period).slice(0,7)} · {String(c.details.note)} · {finance.format(Number(c.details.amount))}
    </li>)}</ul>
  </section>;
  if (tab==='units'&&search.unit) return <>
    <MetricCards lines={lines}/>
    <Link href={'/kpi/budget?'+new URLSearchParams({id:detail.id,tab:'units'})}>Alla ekonomiska enheter</Link>
    <UnitDetails detail={detail} lines={lines} search={{...search,tab}}/>
  </>;
  return <>
    <MetricCards lines={lines}/>
    {!search.direction&&!search.center&&<p className={styles.notice}>Summerat före eliminering av interna överföringar. Välj Exklusive interna för att visa externa poster.</p>}
    <section className="panel">
      <div className={styles.toolbar}><h2>{tab==='units'?'Ekonomiska enheter':'Affärsområden'}</h2><BudgetExport lines={lines} title={detail.name}/></div>
      <SummaryTable lines={lines} query={query} byUnit={tab==='units'}/>
    </section>
    {tab==='units'&&uncoupled.length>0&&<section className="panel"><h2>Enheter att komplettera</h2>
      <ul>{uncoupled.map(u=><li key={u.unit_id}>{u.object_id
        ? <Link prefetch={false} href={'/kpi/budget?'+new URLSearchParams({id:detail.id,tab:'units',unit:u.object_id})}>{u.unit_name}</Link>
        : u.unit_name}
        {' · '}{!u.object_id?'Saknar bekräftat Humla-ID':!u.cost_center?'Saknar entydigt kostnadsställe':'Saknar jämförbart budgetunderlag'}</li>)}</ul>
    </section>}
    {tab==='overview'&&<details className="panel"><summary>Underlag och avstämning</summary>
      <p>Publicerat KPI-underlag från {new Date(detail.basis.synced_at).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm'})}.
        Stängda månader till och med {detail.basis.closed_through}.</p>
      <div className={styles.scroll}><table>
        <thead><tr><th>År</th><th>Kostnadsställe</th><th>Intäktsmånader</th><th>Kostnadsmånader</th><th>Publicerad intäkt</th><th>Publicerad kostnad</th></tr></thead>
        <tbody>{[...detail.basis.history_years,detail.fiscal_year].flatMap(year=>Object.entries(centers).map(([code,center])=>{
          const start=year+'-09-01',end=(year+1)+'-08-31';
          const rows=detail.basis.coverage.filter(c=>c.cost_center===code&&c.period>=start&&c.period<=end);
          const revenueMonths=rows.filter(c=>c.kind==='revenue').length, costMonths=rows.filter(c=>c.kind==='cost').length;
          const all=totals(detail.basis.monthly.filter(f=>f.fiscal_year===year&&f.cost_center===code).map(f=>({...f,amount:f.actual})));
          return <tr key={year+code}><th scope="row">{year}/{String(year+1).slice(-2)}</th><td>{center}</td>
            <td>{revenueMonths}</td><td>{costMonths}</td><td>{revenueMonths?finance.format(all.revenue):'Saknas'}</td>
            <td>{costMonths?finance.format(all.cost):'Saknas'}</td></tr>;
        }))}</tbody>
      </table></div>
    </details>}
  </>;
}
