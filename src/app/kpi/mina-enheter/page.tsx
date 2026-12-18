import {ForemanBudgetComparison} from '@/app/kpi/budget/foreman-comparison';
import { KpiDriverCount, type DriverCount } from '@/app/_components/kpi-driver-count';
import Link from 'next/link';
import {Suspense} from 'react';
import {unitDailyRevenueTargets,productiveDayBasis} from '@/lib/hub/daily-revenue-target';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {stockholmToday,previousYearDate} from '@/lib/kpi/period';
import {isTransportReviewBucket,transportReviewBuckets,validTransportDate,type TransportScorecard} from '@/lib/kpi/transport-leader';
import {TransportBalanceCards} from '@/app/_components/kpi-transport-balance';
import {buildTransportCardAnalyses} from '@/lib/hub/transport-card-analysis';
import {ForemanSawBreakdown,type SawBreakdown} from '@/app/_components/foreman-saw-breakdown';
import {ForemanAreaKpis,type AreaKpis} from '@/app/_components/foreman-area-kpis';
import {ForemanResultTrend} from '@/app/_components/foreman-result-trend';
import type {ForemanTrend} from '@/lib/kpi/foreman-trend';
import {ForemanPeriodPicker} from '@/app/_components/foreman-period-picker';
import {foremanFiscalYear,resolveForemanPeriod,foremanPeriodQuery,foremanMonthsContiguous} from '@/lib/kpi/foreman-period';
import {KpiRefresh} from '@/app/_components/kpi-refresh';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';

export const dynamic='force-dynamic';
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:0});

type YardSectionRow={section:'storage'|'gravel'|'external'|'shared';unit_name:string;revenue:number;cost:number;rows:number};
const yardSections=[
 ['storage','Lagerplatser'],
 ['gravel','Grusmaterial - Lager'],
 ['external','Externa Uppdrag'],
] as const;
const yardPercent=(revenue:number,cost:number)=>revenue>0?new Intl.NumberFormat('sv-SE',{maximumFractionDigits:1,minimumFractionDigits:1}).format((revenue-cost)/revenue*100)+' %':'–';

function YardSectionTable({rows}:{rows:YardSectionRow[]}){
 const revenue=rows.reduce((sum,row)=>sum+row.revenue,0),cost=rows.reduce((sum,row)=>sum+row.cost,0);
 return <div className="monthly-scroll"><table>
  <thead><tr><th>Enhet</th><th>Intäkter</th><th>Kostnader</th><th>Resultat</th><th>Marginal</th></tr></thead>
  <tbody>{rows.map(row=><tr key={row.unit_name}><td>{row.unit_name}</td><td>{money.format(row.revenue)}</td><td>{money.format(row.cost)}</td><td>{money.format(row.revenue-row.cost)}</td><td>{yardPercent(row.revenue,row.cost)}</td></tr>)}</tbody>
  <tfoot><tr><th scope="row">Totalt</th><th>{money.format(revenue)}</th><th>{money.format(cost)}</th><th>{money.format(revenue-cost)}</th><th>{yardPercent(revenue,cost)}</th></tr></tfoot>
 </table></div>;
}

function SortergardenSections({rows}:{rows:YardSectionRow[]}){
 const shared=rows.filter(row=>row.section==='shared');
 return <>
 {yardSections.map(([key,label])=>{
  const items=rows.filter(row=>row.section===key);
  return <section className="panel" key={key}>
   <h2>{label}</h2>
   {key==='external'&&<p>Projekt 5460 och hjullastaruppdrag, inklusive registrerad intern debitering på hjullastaren.</p>}
   {items.length?<YardSectionTable rows={items}/>:<p>Inga poster i vald period.</p>}
   {key==='gravel'&&items.some(row=>row.revenue>0&&row.cost===0)&&<p role="status">Kostnader saknas för delar av underlaget; marginalen kan vara missvisande.</p>}
  </section>;
 })}
 {shared.length>0&&<section className="panel"><details><summary><strong>Gemensamt / ej fördelat</strong> · {money.format(shared.reduce((sum,row)=>sum+row.revenue-row.cost,0))} i resultat</summary><p>Ingår i Sortergårdens total men har inte lagts på ett av de tre avsnitten utan stöd i underlaget.</p><YardSectionTable rows={shared}/></details></section>}
 </>;
}

function ForemanDashboard({owner=false,query='',children}:{owner?:boolean;query?:string;children:React.ReactNode}){
 const title=owner?'Arbetsledarvyer':'Mina enheter';
 return <>
  {owner&&<Suspense fallback={null}><KpiRefresh foremanOwner/></Suspense>}
  <KpiDetailShell title={title} breadcrumb={'Humla Dashboard / '+title} query={query}>
   {children}
  </KpiDetailShell>
 </>;
}

export default async function MyUnits({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}) {
 const q=await searchParams,today=stockholmToday();
 if(q.widget==='month'||q.widget==='ytd'){
  const period=new URLSearchParams({period_mode:q.widget==='month'?'month':'revenue'});
  if(q.user_id)period.set('user_id',q.user_id);
  redirect('/kpi/mina-enheter?'+period);
 }
 const db=await createClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id,role,display_name').eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
 if(!member)return <ForemanDashboard><div className="content"><h2>Ingen aktiv arbetsyta</h2></div></ForemanDashboard>;
 const owner=member.role==='owner';
 const periodQuery=q;
 let fiscalYear:number;
 try{fiscalYear=foremanFiscalYear(periodQuery.fiscal_year,today);}catch{return <ForemanDashboard owner={owner}><div className="content"><p>Ogiltigt verksamhetsår.</p><Link href="/kpi/mina-enheter">Återställ</Link></div></ForemanDashboard>;}
 const [people,cutoff]=await Promise.all([
  owner?db.rpc('hub_foreman_profiles_v1',{p_tenant:member.tenant_id}):Promise.resolve({data:[],error:null}),
  db.rpc('hub_foreman_revenue_cutoff_v1',{p_tenant:member.tenant_id,p_fiscal_year:fiscalYear}),
 ]);
 const profileRows=(people.data??[]) as {user_id:string;display_name:string|null;role:string}[];
 let chosen:ReturnType<typeof resolveForemanPeriod>;
 try{chosen=resolveForemanPeriod({...periodQuery,period_mode:periodQuery.period_mode===undefined||periodQuery.period_mode==='ytd'?'revenue':periodQuery.period_mode},cutoff.error?null:cutoff.data?.revenue_through??null,today);}catch{return <ForemanDashboard owner={owner}><div className="content"><p>Ogiltigt periodval.</p><Link href="/kpi/mina-enheter">Återställ</Link></div></ForemanDashboard>;}
 const {from,to}=chosen;
 const continuous=foremanMonthsContiguous(chosen);
 const target=owner?(q.user_id??null):user.id;
 const period=new URLSearchParams({from,...(to?{to}:{}),...(chosen.mode==='months'?{fiscal_year:String(chosen.fiscalYear),months:chosen.months.join(',')}:{})});
 const combinedTransport=owner&&target==='transport';
 const controls=<ForemanPeriodPicker period={chosen} userId={owner?target:null} cutoffError={Boolean(cutoff.error)}/>;
 const profiles=owner&&<section className="panel">{!target&&<><h2>Välj arbetsledarvy</h2><p>Förhandsvisa det underlag respektive läsprofil får se.</p></>}<Link prefetch={false} className={target?'secondary':'metric-card'} aria-current={combinedTransport?'page':undefined} href={'/kpi/mina-enheter?'+foremanPeriodQuery(chosen,'transport')}><strong>Transport</strong>{!target&&<span>Marcus, Ola och Pierre</span>}</Link>{people.error?<p role="alert">Profilerna kunde inte hämtas. Försök igen.</p>:<div className={target?undefined:"metrics-grid"} style={target?{display:"flex",flexWrap:"wrap",gap:8}:undefined}><Link prefetch={false} className={target?"secondary":"metric-card"} href={"/kpi/verkstad?"+foremanPeriodQuery(chosen.mode==='revenue'?{...chosen,mode:'ytd'}:chosen)}><strong>Verkstaden</strong>{!target&&<><span>KST 40 · Ekonomi och verkstadstid</span><small>Visa arbetsledarvy →</small></>}</Link>{profileRows.map(p=><Link key={p.user_id} prefetch={false} className={target?"secondary":"metric-card"} aria-current={target===p.user_id?'page':undefined} style={{textDecoration:'none',border:target===p.user_id?'2px solid #e1ad27':undefined}} href={'/kpi/mina-enheter?'+foremanPeriodQuery(chosen,p.user_id)}><strong>{p.display_name??'Arbetsledare'}</strong>{!target&&<><span>Läsåtkomst</span><small>Visa arbetsledarvy →</small></>}</Link>)}</div>}{!people.error&&!profileRows.length&&<p>Inga arbetsledarprofiler finns att förhandsvisa.</p>}</section>;
 if(owner&&!target)return <ForemanDashboard owner query={period.toString()}><div className="content">{profiles}<section className="panel">{controls}</section></div></ForemanDashboard>;
 if(!target)return <ForemanDashboard owner={owner}><div className="content"><p>Ingen profil vald.</p></div></ForemanDashboard>;
 if(to===null){const empty=<div className="content">{profiles}<section className="panel">{controls}<p>Giltigt intäktsunderlag saknas. Välj en annan period.</p></section></div>;return <ForemanDashboard owner={owner}>{empty}</ForemanDashboard>;}
 if(!validTransportDate(from)||!validTransportDate(to)||from>to||Date.parse(to)-Date.parse(from)>366*86400000||(!combinedTransport&&!/^[0-9a-f-]{36}$/i.test(target)))return <ForemanDashboard owner={owner}><div className="content"><p>Ogiltigt urval.</p><Link href="/kpi/mina-enheter">Återställ</Link></div></ForemanDashboard>;
 const args={p_tenant:member.tenant_id,p_from:from,p_to:to,p_user:combinedTransport?'00000000-0000-0000-0000-000000000030':target,...(chosen.mode==='months'?{p_months:chosen.months}:{})};
 if(owner&&!combinedTransport&&!profileRows.some(p=>p.user_id===target))return <ForemanDashboard owner><div className="content">{profiles}<p role="alert">Välj en av arbetsledarprofilerna ovan.</p></div></ForemanDashboard>;
 const todayText=`${today.year}-${String(today.month).padStart(2,'0')}-${String(today.day).padStart(2,'0')}`;
 const historyTo=to<todayText?to:todayText;
 const yearFrom=`${chosen.fiscalYear}-09-01`;
 const revenueThrough=cutoff.error?null:cutoff.data?.revenue_through as string|null|undefined;
 const yearTo=revenueThrough&&validTransportDate(revenueThrough)
  ? (revenueThrough<historyTo?revenueThrough:historyTo)
  : null;
 const areaYear=yearTo&&yearTo>=yearFrom?{from:yearFrom,to:yearTo}:null;
 // Show published financial results before calculating time and mileage.
 const current=await db.rpc('hub_foreman_comparison_v1',args);
 if(current.error)console.error('foreman_report_failed',{rpc:'hub_foreman_comparison_v1',code:current.error.code,from,to});
 const report=current.data as TransportScorecard|null;
 const name=combinedTransport?'Transport':owner?profileRows.find(p=>p.user_id===target)?.display_name:member.display_name;
 const yardRows=(report as (TransportScorecard & {yard_sections?:YardSectionRow[]|null})|null)?.yard_sections;
 const isYard=Array.isArray(yardRows);
 const olaView=/^ola(?:\s|$)/i.test(name?.trim()??'');
 const groupUnits=combinedTransport||olaView;
 const base=new URLSearchParams({from,to,user_id:target,...(chosen.mode==='months'?{fiscal_year:String(chosen.fiscalYear),months:chosen.months.join(',')}:{})}).toString();
 const view=<div className="content">{profiles}
 <header className="panel"><h2>{owner?name??'Arbetsledarvy':'Mitt område'}</h2><p>{name??'Arbetsledare'} · Läsåtkomst · {from}–{to}</p>
 {owner&&<p role="status"><strong>Förhandsvisning som ägare.</strong> {combinedTransport?'Du ser Marcus, Olas och Pierres tilldelade underlag.':'Du ser profilens avgränsade underlag.'} <Link href="/transport-styrning/admin">Hantera ansvar →</Link></p>}
 {controls}
 {combinedTransport&&<nav aria-label="Detaljuppföljning"><Link prefetch={false} href={'/kpi/transportledare?'+new URLSearchParams({activity:'saw',from,to,...(chosen.mode==='months'?{fiscal_year:String(chosen.fiscalYear),months:chosen.months.join(',')}:{})})}>Sågningen – intäkter och kostnader →</Link></nav>}
 </header>
 {current.error||!report?<section className="panel" role="alert"><h2>Underlaget kunde inte hämtas</h2><p>{current.error?.code==='57014'?'Hämtningen tog för lång tid. Uppdatera vyn med samma period.':'Underlaget kunde inte hämtas. Uppdatera vyn med samma period.'} Saknade belopp visas inte som noll.</p></section>:!report.units.length?<section className="panel"><h2>Inga tilldelade enheter i perioden</h2><p>Ansvar behöver mappas innan siffror kan visas. Kontakta Mike.</p></section>:<>

 <section className="metrics-grid">{(['revenue','cost','result']as const).map((key,i)=><article className="metric-card" key={key}><span>{['Intäkter','Kostnader','Resultat'][i]}</span><strong>{report.summary[key]==null?'Underlag saknas':money.format(report.summary[key]!)}</strong></article>)}<article className="metric-card"><span>Resultat %</span><strong>{report.summary.margin_percent==null?'–':new Intl.NumberFormat('sv-SE',{maximumFractionDigits:1}).format(report.summary.margin_percent)+' %'}</strong></article></section>
 {combinedTransport&&<TransportReview report={report} args={args} fiscalYear={chosen.fiscalYear}/>}
 {!combinedTransport&&<Suspense fallback={null}><ForemanBudgetComparison tenant={member.tenant_id} user={target} year={chosen.fiscalYear} from={from} to={to} months={args.p_months} query={base}/></Suspense>}
 {!combinedTransport&&<ForemanSawBreakdown value={(report as TransportScorecard &{saw_breakdown?:SawBreakdown|null}).saw_breakdown}/>}
 {isYard&&<SortergardenSections rows={yardRows!}/>}
 {isYard?<details className="panel"><summary><strong>Visa befintliga enhetsdetaljer</strong></summary><Suspense fallback={<p>Hämtar enheter och nyckeltal …</p>}><ForemanDetails db={db} args={args} overview={report} base={base} continuous={continuous} historyTo={historyTo} groupUnits={groupUnits} areaYear={areaYear} hideSoldVehicle={olaView}/></Suspense></details>:<Suspense key={base+report.generation} fallback={<section className="panel" role="status"><h2>Enheternas balans</h2><p>Hämtar enheter och nyckeltal …</p></section>}>
  <ForemanDetails db={db} args={args} overview={report} base={base} continuous={continuous} historyTo={historyTo} groupUnits={groupUnits} areaYear={areaYear} hideSoldVehicle={olaView}/>
 </Suspense>}
 <p>{combinedTransport?'Tilldelade enheter för Marcus, Ola och Pierre på de datum ansvaret gäller.':'Endast dina tilldelade enheter och de datum ansvaret gäller.'} Kostnadsfördelningen visas direkt på varje enhetskort. Inga uppgifter kan ändras i denna vy.</p>
 </>}
 </div>;
 return <ForemanDashboard owner={owner} query={period.toString()}>{view}</ForemanDashboard>;
}

type ForemanClient=Awaited<ReturnType<typeof createClient>>;
type ForemanArgs={p_tenant:string;p_from:string;p_to:string;p_user:string;p_months?:number[]};

function TransportReview({report,args,fiscalYear}:{
 report:TransportScorecard;args:ForemanArgs;fiscalYear:number;
}) {
 const rows=transportReviewBuckets.flatMap(bucket=>{
  const unit=report.units.find(unit=>unit.unit_id===bucket.unitId);
  return unit?[{...bucket,unit}]:[];
 });
 if(!rows.length)return null;
 const params=new URLSearchParams({from:args.p_from,to:args.p_to,user_id:args.p_user});
 if(args.p_months){
  params.set('fiscal_year',String(fiscalYear));
  params.set('months',args.p_months.join(','));
 }
 return <section className="panel">
  <details>
   <summary><strong>Poster att följa upp</strong></summary>
   <p>Beloppen ingår i Transports resultat för vald period.</p>
   <div className="monthly-scroll"><table>
    <thead><tr><th>Underlag</th><th>Intäkter</th><th>Kostnader</th><th>Rader</th></tr></thead>
    <tbody>{rows.map(({unitId,label,unit})=>{
     const detail=new URLSearchParams(params);
     detail.set('unit',unitId);
     return <tr key={unitId}>
      <td><Link prefetch={false} href={'/kpi/transportledare?'+detail}>{label} →</Link></td>
      <td>{money.format(unit.revenue)}</td><td>{money.format(unit.cost)}</td><td>{unit.rows}</td>
     </tr>;
    })}</tbody>
   </table></div>
  </details>
 </section>;
}

async function ResultTrend({db,args,generation}:{db:ForemanClient;args:ForemanArgs;generation:TransportScorecard['generation']}) {
 const {p_tenant,p_from,p_to,p_user}=args;
 const {data,error}=await db.rpc('hub_foreman_result_trend_v1',{p_tenant,p_from,p_to,p_user});
 const trend=data as ForemanTrend|null;
 if(!error&&trend&&trend.generation===generation&&trend.from===p_from&&trend.to===p_to)return <ForemanResultTrend trend={trend}/>;
 return <section className="panel"><h2>Resultatets utveckling</h2><p role="status">Trenden kunde inte hämtas. Försök uppdatera vyn.</p></section>;
}

type ForemanDetailsProps = {
 db: ForemanClient;
 args: ForemanArgs;
 overview: TransportScorecard;
 base: string;
 continuous: boolean;
 historyTo: string;
 areaYear: {from:string;to:string}|null;
 groupUnits: boolean;
 hideSoldVehicle: boolean;
};

async function ForemanDetails({db,args,overview,base,continuous,historyTo,areaYear,groupUnits,hideSoldVehicle}:ForemanDetailsProps) {
 const {data,error}=await db.rpc('hub_transport_leader_scorecard_v4',args);
 const details=data as (TransportScorecard & {area_kpis?:AreaKpis;driver_count?:DriverCount})|null;
 const current=details?.generation===overview.generation?details:null;
 if(error)console.warn('foreman_details_failed',{code:error.code,from:args.p_from,to:args.p_to});
 const report=current??overview;

 return <>
  {current
   ? <><ForemanAreaKpis kpis={current.area_kpis}/><KpiDriverCount data={current.driver_count}/></>
   : <section className="panel" role="status"><p>Tid, körsträcka och chaufförsantal kunde inte hämtas. Ekonomin visas för vald period.</p></section>}
  {continuous
   ? <Suspense fallback={<section className="panel" role="status"><h2>Resultatets utveckling</h2><p>Hämtar trenden …</p></section>}>
      <ResultTrend db={db} args={args} generation={report.generation}/>
     </Suspense>
   : <section className="panel"><h2>Resultatets utveckling</h2><p>Trenddiagrammet visas inte för ett urval av separata månader.</p></section>}
  <Suspense fallback={<section className="panel" role="status"><h2>Enheternas balans</h2><p>Hämtar jämförelse …</p></section>}>
   <UnitCards db={db} args={args} report={report} base={base} continuous={continuous} historyTo={historyTo} areaYear={areaYear} groupUnits={groupUnits} hideSoldVehicle={hideSoldVehicle}/>
  </Suspense>
 </>;
}

async function UnitCards({db,args,report,base,continuous,historyTo,areaYear,groupUnits,hideSoldVehicle}:{db:ForemanClient;args:ForemanArgs;report:TransportScorecard;base:string;continuous:boolean;historyTo:string;areaYear:ForemanDetailsProps['areaYear'];groupUnits:boolean;hideSoldVehicle:boolean}) {
 const sameYearPeriod=areaYear&&continuous&&args.p_from===areaYear.from&&args.p_to===areaYear.to;
 const reuseHistory=areaYear&&continuous&&args.p_from===areaYear.from&&args.p_to>historyTo&&areaYear.to===historyTo;
 const [old,history,year]=await Promise.all([
  db.rpc('hub_foreman_comparison_v1',{...args,p_from:previousYearDate(args.p_from),p_to:previousYearDate(args.p_to)}),
  continuous&&args.p_to>historyTo&&args.p_from<=historyTo
   ?db.rpc('hub_foreman_comparison_v1',{...args,p_to:historyTo})
   :Promise.resolve(null),
  groupUnits&&areaYear&&!sameYearPeriod&&!reuseHistory
   ?db.rpc('hub_foreman_comparison_v1',{p_tenant:args.p_tenant,p_user:args.p_user,p_from:areaYear.from,p_to:areaYear.to})
   :Promise.resolve(null),
 ]);
 const yearReport=sameYearPeriod?report:((reuseHistory?history:year)?.data as TransportScorecard|null);
 const areaYearReport=yearReport?.generation===report.generation?yearReport:null;
 const previous=old.data as TransportScorecard|null;
 const prior=previous?.generation===report.generation?previous:null;
 const dailyReport=!continuous||args.p_from>historyTo?null:
  history?(history.error||history.data?.generation!==report.generation?null:history.data as TransportScorecard):report;
 const dailyTargets=dailyReport?unitDailyRevenueTargets(dailyReport):undefined;
 const dailyPeriod=dailyReport?{from:dailyReport.from,to:dailyReport.to,...productiveDayBasis(dailyReport.from,dailyReport.to)}:undefined;
 const displayedReport={...report,units:report.units.filter(unit=>
  !isTransportReviewBucket(unit.unit_id)&&(!hideSoldVehicle||unit.unit_name!=='RKO309')
 )};
 return <TransportBalanceCards report={displayedReport} prior={prior} base={base} selectedUnit={null} selectedGroup={null} analyses={buildTransportCardAnalyses(displayedReport,prior)} hideGroups foremanMode groupUnits={groupUnits} areaYear={areaYearReport} dailyTargets={dailyTargets} dailyPeriod={dailyPeriod}/>;
}
