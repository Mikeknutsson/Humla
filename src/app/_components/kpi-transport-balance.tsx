import {ForemanMonthlyResults,type MonthlyResultPair} from './foreman-monthly-results';
import {ForemanTime} from './foreman-time';
import {ForemanMileage} from './foreman-mileage';
import Link from 'next/link';
import type {DailyRevenueTarget} from '@/lib/hub/daily-revenue-target';
import type {TransportScorecard, TransportMetrics, TransportBreakdown, TransportCardAnalysis, TransportCostBreakdown, TransportMileage, TransportTime} from '@/lib/kpi/transport-leader';
import {KpiMarginGauge} from './kpi-margin-gauge';
import styles from './kpi-margin-gauge.module.css';

const currency = new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:0});
const number = new Intl.NumberFormat('sv-SE',{maximumFractionDigits:1});
const money = (n:number|null|undefined) => n == null ? 'Underlag saknas' : currency.format(n);
const pct = (n:number|null|undefined) => n == null ? '–' : `${number.format(n)} %`;
const labels:Record<string,string> = {management:'Arbetsledning',overhead:'Övrig overhead',transport:'Transport',material:'Material / ballast',tipp:'Tippavgifter',tipp_deponi:'Tippavgifter / deponi',other:'Övrigt',unclassified:'Ej klassificerat',personnel:'Personal',fuel:'Bränsle',service_repair:'Service & reparation',fixed:'Fasta kostnader',depreciation:'Avskrivning',hired:'Inhyrda resurser'};

const costCategories=['personnel','fuel','service_repair','fixed','depreciation','hired','management','overhead','material','tipp_deponi','other','unclassified'];
const costCategoryOrder=(category:string)=>{const index=costCategories.indexOf(category);return index<0?costCategories.length:index;};

type AreaTrendMetrics = Pick<TransportMetrics, 'margin_percent' | 'result'>;

function AreaTrendComparison({label,current,reference,accumulated=false}:{
 label:string;current:AreaTrendMetrics;reference?:AreaTrendMetrics;accumulated?:boolean;
}) {
 const change=current.margin_percent==null||reference?.margin_percent==null
  ?null:Math.round((current.margin_percent-reference.margin_percent)*10)/10;
 const result=reference?.result;
 const difference=result==null||current.result==null?null:current.result-result;
 return <><dt>{label}</dt><dd>
  {change==null?'Marginal saknas':<>{change>0?'↑':change<0?'↓':'→'} {change>0?'+':''}{number.format(change)} pp ({pct(reference?.margin_percent)})</>}
  <br/>
  {accumulated
   ? <>Ackumulerat resultat {money(result)}</>
   : difference==null?'Resultat saknas':<>Resultat {difference>0?'+':''}{money(difference)}</>}
 </dd></>;
}

function foremanCardStatus(metrics?: TransportMetrics) {
 if(metrics?.result!=null&&metrics.result<0)return 'loss';
 if(metrics?.deviation_pp!=null&&metrics.deviation_pp>=0)return 'on-target';
 return 'neutral';
}

function BalanceCard({label,href,metrics,previous,analysis,costBreakdown,foremanMode=false,hideVehicleMetrics=false,dailyTarget,mileage,timeMetrics,monthlyResults}:{label:string;href?:string;metrics:TransportMetrics;previous?:TransportMetrics;analysis?:TransportCardAnalysis;costBreakdown?:TransportCostBreakdown[];foremanMode?:boolean;hideVehicleMetrics?:boolean;dailyTarget?:DailyRevenueTarget;mileage?:TransportMileage;timeMetrics?:TransportTime;monthlyResults?:MonthlyResultPair[]}) {
 const status=foremanMode?foremanCardStatus(metrics):metrics.deviation_pp==null?"unknown":metrics.deviation_pp<0?"below":"on-target";
 return <article className={styles.card} data-target-status={status}><div className={styles.cardTop}><h3>{href?<Link prefetch={false} href={href}>{label}</Link>:label}</h3>
 <KpiMarginGauge label={label} margin={metrics.margin_percent} target={metrics.target_margin_percent}/></div>
 <dl className={styles.facts}>
 <dt>Intäkter</dt><dd>{money(metrics.revenue)}</dd><dt>Kostnader</dt><dd>{money(metrics.cost)}</dd>
 {foremanMode && (costBreakdown == null ? <><dt>Kostnadsfördelning</dt><dd>Underlag saknas</dd></> : [...costBreakdown].sort((a,b)=>costCategoryOrder(a.category)-costCategoryOrder(b.category)||a.category.localeCompare(b.category,'sv')).map(row=><div key={row.category} className={styles.costRow}><dt>{labels[row.category]??row.category}</dt><dd>{money(row.amount)}</dd></div>))}
 <dt><strong>Resultat</strong></dt><dd className={styles.resultValue} data-negative={metrics.result!=null&&metrics.result<0}><strong>{money(metrics.result)}</strong></dd>
 {foremanMode&&dailyTarget&&<><dt>Intäkt som krävs / arbetsdag</dt><dd><strong>{dailyTarget.required==null?dailyTarget.reason:money(dailyTarget.required)}</strong></dd><dt>Snittintäkt / arbetsdag (schablon)</dt><dd>{money(dailyTarget.actual)}</dd><dt>Över / under dagsbehov</dt><dd>{dailyTarget.gap==null?'–':(dailyTarget.gap>=0?'+':'')+money(dailyTarget.gap)}</dd></>}
 <dt>Avvikelse mot mål</dt><dd className={styles.targetDeviation} data-negative={metrics.deviation_pp!=null&&metrics.deviation_pp<0}>{metrics.deviation_pp==null?'Mål saknas':`${number.format(metrics.deviation_pp)} pp`}</dd>
 <dt>Fg. år · marginal</dt><dd>{pct(previous?.margin_percent)}</dd>
 <dt>Fg. år · resultat</dt><dd>{money(previous?.result)}</dd>
 </dl>
 {monthlyResults&&<ForemanMonthlyResults label={label} months={monthlyResults}/>}
 {foremanMode&&!hideVehicleMetrics&&<><ForemanMileage value={mileage}/><ForemanTime value={timeMetrics}/></>}
 {analysis&&analysis.insights.length>0&&<details className={styles.explanation} aria-label={`Avvikelse – ${label}`}>
 <summary>{analysis.insights[0].title} · Visa jämförelse</summary>{analysis.insights[0].evidence.map(e=><p key={e}>{e}</p>)}
 </details>}
 </article>;
}

export function TransportBalanceCards({report,prior,base,selectedUnit,selectedGroup,analyses,hideGroups=false,foremanMode=false,groupUnits=false,hideVehicleMetrics=false,dailyTargets,dailyPeriod,areaYear,areaByUnit,areaOrder}:{report:TransportScorecard;prior:TransportScorecard|null;base:string;selectedUnit:string|null;selectedGroup:string|null;analyses?:{units:Record<string,TransportCardAnalysis>;groups:Record<string,TransportCardAnalysis>};hideGroups?:boolean;foremanMode?:boolean;groupUnits?:boolean;hideVehicleMetrics?:boolean;dailyTargets?:Record<string,DailyRevenueTarget>;dailyPeriod?:{from:string;to:string;days:number;workdays:number;vacationDays:number};areaYear?:TransportScorecard|null;areaByUnit?:Record<string,string>;areaOrder?:string[]}) {
 const link = (key:string,value:string) => {const p=new URLSearchParams(base);p.set(key,value);return '/kpi/transportledare?'+p;};
 const all=new URLSearchParams(base);all.delete('group');
 const monthlyByUnit=new Map<string|null,Map<string,number>>();
 const previousByUnit=new Map<string|null,Map<string,number>>();
 if(foremanMode) {
  for(const [rows,byUnit] of [[report.monthly_unit_results,monthlyByUnit],[prior?.monthly_unit_results,previousByUnit]] as const) {
   for(const {unit_id,month_start,result} of rows??[]) {
    const values=byUnit.get(unit_id)??new Map<string,number>();
    values.set(month_start,result);
    byUnit.set(unit_id,values);
   }
  }
 }
 const months:string[]=[];
 if(monthlyByUnit.size||previousByUnit.size) {
  const selectedMonths=all.get('months')?.split(',').map(Number);
  const month=new Date(report.from.slice(0,7)+'-01T00:00:00Z');
  while(month.toISOString().slice(0,10)<=report.to) {
   if(!selectedMonths||selectedMonths.includes(month.getUTCMonth()+1))months.push(month.toISOString().slice(0,10));
   month.setUTCMonth(month.getUTCMonth()+1);
  }
 }
 const unitMonths=(id:string|null)=>months.map(month=>({
  month,
  current:monthlyByUnit.get(id)?.get(month)??null,
  previous:previousByUnit.get(id)?.get(`${Number(month.slice(0,4))-1}${month.slice(4)}`)??null,
 }));
 const unitGroups=new Map<string,TransportScorecard['units']>();
 if(groupUnits){
  for(const group of areaOrder??[])unitGroups.set(group,[]);
  const memberships=new Map<string,Set<string>>();
  for(const {unit_id,business_group} of report.analysis_inputs??[]){
   const group=business_group.trim();
   if(!group||group==='Ej klassificerat')continue;
   const groups=memberships.get(unit_id)??new Set<string>();
   groups.add(group);
   memberships.set(unit_id,groups);
  }
  for(const unit of report.units){
   const groups=memberships.get(unit.unit_id??'');
   const group=areaByUnit?.[unit.unit_id??'']??(groups?.size===1?Array.from(groups)[0]:groups?.size?'Flera verksamhetsområden':'Utan verksamhetsområde');
   const units=unitGroups.get(group)??[];
   units.push(unit);
   unitGroups.set(group,units);
  }
 }
 const renderUnit=(u:TransportScorecard['units'][number])=><BalanceCard key={u.unit_id??'unassigned'} label={u.unit_name??'Ej kopplat till enhet'} metrics={u} previous={prior?.units.find(p=>p.unit_id===u.unit_id)} analysis={analyses?.units[u.unit_id??'unassigned']} dailyTarget={dailyTargets?.[u.unit_id??'']} costBreakdown={u.cost_breakdown} monthlyResults={months.length?unitMonths(u.unit_id):undefined} mileage={u.mileage} timeMetrics={u.time_metrics} foremanMode={foremanMode} hideVehicleMetrics={hideVehicleMetrics} href={!foremanMode&&u.unit_id?link('unit',u.unit_id):undefined}/>;
 return <>
 {!hideGroups&&<section className="panel"><h2>{selectedGroup??'Verksamhetsområden'}</h2>
 {selectedGroup&&<Link href={'/kpi/transportledare?'+all}>← Alla verksamhetsområden</Link>}
 <div className={styles.cards}>{report.groups.map(g=><BalanceCard key={g.business_group} label={g.business_group} metrics={g} previous={prior?.groups.find(p=>p.business_group===g.business_group)} analysis={analyses?.groups[g.business_group]} href={selectedUnit?undefined:link('group',g.business_group)}/>)}</div>
 </section>}
 <section className="panel"><h2>Enheternas balans</h2>{foremanMode&&dailyPeriod&&<p>Arbetsdagar: {number.format(dailyPeriod.days)} · {dailyPeriod.from}–{dailyPeriod.to}</p>}{foremanMode&&dailyPeriod&&<details className={styles.explanation}><summary>Beräkning av dagsbehov</summary><p>{dailyPeriod.workdays} arbetsdagar efter avdrag för helger, röda dagar samt jul-, nyårs- och midsommarafton. Därefter dras {number.format(dailyPeriod.vacationDays)} dagar av för semester: bilen antas stå 25 arbetsdagar per kalenderår. Semesteravdraget fördelas proportionellt över årets arbetsdagar eftersom faktiska semesterdatum saknas. Dagar utan registrerad intäkt ingår i underlaget. Intäktsbehov = periodens nettokostnad inklusive fördelad overhead ÷ (1 − målmarginal) ÷ arbetsdagar efter semesteravdrag. Alla periodens intäkter ingår. Historiskt riktvärde vid samma kostnadsnivå; ingen prognos för återstående dagar. Periodens intäktsvägda mål används. Kortare ansvarstid eller ofullständiga importer kan påverka snittet.</p></details>}{foremanMode&&!dailyPeriod&&<details className={styles.explanation}><summary>Dagsbehov saknar underlag</summary><p>Dagsbehovets historiska underlag kunde inte hämtas.</p></details>}{groupUnits?<div className={styles.areaList}>
 <label className={styles.areaFilter}><input type="checkbox"/> Visa bara områden under mål</label>
 <p className={styles.areaFilterEmpty}>Inga områden ligger under mål i perioden.</p>
 {Array.from(unitGroups,([group,units])=>{
  const totals=report.groups.find(area=>area.business_group===(group==='Utan verksamhetsområde'?'Ej klassificerat':group));
  const previousArea=prior?.groups.find(area=>area.business_group===totals?.business_group);
  const yearArea=areaYear?.groups.find(area=>area.business_group===totals?.business_group);
  const deviation=totals?.deviation_pp;
  const underTarget=deviation!=null&&deviation<0;
  return <details key={group} className={styles.area} data-under-target={underTarget} data-target-status={foremanCardStatus(totals)}>
   <summary className={styles.card+' '+styles.areaSummary}>
    <div>
     <h3>{group}</h3>
     {deviation!=null&&<p className={styles.areaStatus}>{deviation===0?'På mål':(underTarget?'Under mål':'Över mål')+' · '+(deviation>0?'+':'')+number.format(deviation)+' procentenheter'}</p>}
     {totals?<dl className={styles.facts}>
      <dt>Intäkter</dt><dd>{money(totals.revenue)}</dd>
      <dt>Kostnader</dt><dd>{money(totals.cost)}</dd>
      <dt><strong>Resultat</strong></dt><dd><strong>{money(totals.result)}</strong></dd>
      <dt><strong>Marginal</strong></dt><dd><strong>{pct(totals.margin_percent)}</strong></dd>
      {foremanMode&&<>
       <AreaTrendComparison label="Samma period i fjol" current={totals} reference={previousArea}/>
       <AreaTrendComparison label={areaYear&&yearArea?`Året hittills t.o.m. ${areaYear.to}`:'Året hittills'} current={totals} reference={yearArea} accumulated/>
      </>}
     </dl>:group==='Flera verksamhetsområden'?<p>Intäkter och kostnader redovisas i respektive område.</p>:null}
     <span className={styles.areaAction}>
      <span className={styles.areaOpen}>▸ Visa enheter ({units.length})</span>
      <span className={styles.areaClose}>▾ Dölj enheter</span>
     </span>
    </div>
    {totals&&<KpiMarginGauge label={group} margin={totals.margin_percent} target={totals.target_margin_percent}/>}
   </summary>
   <div className={styles.cards}>{units.length?units.map(renderUnit):<p>Inga poster i vald period.</p>}</div>
  </details>;
 })}</div>:<div className={styles.cards}>{report.units.map(renderUnit)}</div>}</section>
 </>;
}

export function TransportBreakdowns({report,prior}:{report:TransportScorecard;prior:TransportScorecard|null}) {
 const currentAvailable=report.summary.rows>0;
 const previousAvailable=prior!=null&&prior.summary.rows>0;
 const find=(rows:TransportBreakdown[]|undefined,kind:string,category:string)=>rows?.find(r=>r.kind===kind&&r.category===category);
 return <section className="panel"><h2>Intäkter och kostnader</h2>
 <div className={styles.breakdowns}>{(['revenue','cost']as const).map(kind=>{
 const categories=[...new Set([...report.breakdown,...(prior?.breakdown??[])].filter(r=>r.kind===kind).map(r=>r.category))];
 return <div key={kind}><h3>{kind==='revenue'?'Intäkter':'Kostnader'}</h3><div className="monthly-scroll"><table><thead><tr><th>Post</th><th>Utfall</th><th>Fg. år</th><th>Skillnad kr</th><th>Andel</th><th>Δ andel</th></tr></thead><tbody>{categories.map(category=>{
 const c=find(report.breakdown,kind,category),p=find(prior?.breakdown,kind,category);
 const value=currentAvailable?(c?.amount??0):null,old=previousAvailable?(p?.amount??0):null;
 const share=currentAvailable&&report.summary.revenue!=null&&report.summary.revenue>0?(c?.share_of_revenue??0):null;
 const oldShare=previousAvailable&&prior?.summary.revenue!=null&&prior.summary.revenue>0?(p?.share_of_revenue??0):null;
 return <tr key={category}><th scope="row">{labels[category]??category}</th><td>{money(value)}</td><td>{money(old)}</td><td>{value!=null&&old!=null?money(value-old):'–'}</td><td>{pct(share)}</td><td>{share!=null&&oldShare!=null?`${number.format(share-oldShare)} pp`:'–'}</td></tr>;
 })}</tbody><tfoot><tr><th>Totalt</th><td>{money(report.summary[kind==='revenue'?'revenue':'cost'])}</td><td>{money(prior?.summary[kind==='revenue'?'revenue':'cost'])}</td><td colSpan={3}/></tr></tfoot></table></div></div>;
 })}</div></section>;
}
