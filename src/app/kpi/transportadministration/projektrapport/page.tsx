import Link from 'next/link';
import {Suspense} from 'react';
import {redirect} from 'next/navigation';
import {ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Building2, Tractor} from 'lucide-react';
import {createClient} from '@/lib/supabase/server';
import {KpiMarginGauge} from '@/app/_components/kpi-margin-gauge';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {projectNumberPattern} from '@/lib/hub/waste-report/lookup';
import {validGravelDate} from '@/lib/hub/gravel-report/report';
import {projectActivityPath} from '@/lib/kpi/transport-paths';
import {stockholmToday} from '@/lib/kpi/period';
import {ActivityReport, type ActivityData} from './activity-report';
import type {ProjectEconomyData} from './project-economy';
import styles from './report.module.css';

export const dynamic='force-dynamic';
export const maxDuration=60;

const departments=[
 {key:'contract',slug:'entreprenad',label:'Entreprenad',icon:Building2},
 {key:'rental',slug:'maskinuthyrning',label:'Maskinuthyrning',icon:Tractor},
] as const;
type Department=typeof departments[number];
type Block=Department['key'];
type ProjectRow={project_number:string;project_name:string|null;project_status:string|null;cost_center:string|null;last_registered_on:string|null};
type ProjectBlock={count:number;rows:ProjectRow[];project_numbers:string[]};
type Projects=Record<Block,ProjectBlock>;
const pageSize=20;
const numberFormat=new Intl.NumberFormat('sv-SE');
const money=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:0});
const fmt=(value:number)=>numberFormat.format(value);
const readPage=(value?:string)=>Math.min(1000,Math.max(1,Math.floor(Number(value)||1)));

type FinanceRow={project_number:string;rows:number;revenue:number;cost:number;result:number;margin:number|null};
async function projectOutcomes(db:Awaited<ReturnType<typeof createClient>>,tenant:string,from:string,to:string){
 return Promise.all([
  db.rpc('hub_project_master_work_hours_v1',{p_tenant:tenant,p_from:from,p_to:to}),
  db.rpc('hub_kpi_project_report_v5',{p_tenant_id:tenant,p_from:from,p_to:to}).abortSignal(AbortSignal.timeout(48_000)),
 ]);
}
type Outcomes=ReturnType<typeof projectOutcomes>;
async function ProjectOutcomes({projects,shown,data}:{
 data:Outcomes;projects:Projects;shown:readonly Department[];
}){
 const [work,finance]=await data;
 const hours=(work.data??{}) as Record<string,number>;
 const financeRows=((finance.data?.projects??[]) as FinanceRow[]).filter(row=>row.rows>0);
 const projectNumbers=new Set(shown.flatMap(d=>projects[d.key].project_numbers));
 const outcomes=(numbers:Set<string>)=>{
  const time=Object.entries(hours).filter(([project])=>numbers.has(project));
  const booked=financeRows.filter(row=>numbers.has(row.project_number));
  return {
   hours:time.length?time.reduce((sum,[,value])=>sum+value,0):null,
   revenue:booked.length?booked.reduce((sum,row)=>sum+row.revenue,0):null,
   cost:booked.length?booked.reduce((sum,row)=>sum+row.cost,0):null,
  };
 };
 const values=outcomes(projectNumbers);
 const columns=[
  {key:'hours',label:'Sammanlagd arbetstid',render:(value:number)=>fmt(value)+' tim'},
  {key:'revenue',label:'Intäkter',render:(value:number)=>money.format(value)},
  {key:'cost',label:'Kostnader',render:(value:number)=>money.format(value)},
 ] as const;
 return <section className="panel" aria-labelledby="project-outcomes">
  <h2 id="project-outcomes">Arbetstid och ekonomi</h2>
  <div className={styles.overviewMetrics}>{columns.map(({key,label,render})=><div key={key} data-tone={key==='hours'?'time':key==='revenue'?'machines':'overtime'}>
   <small>{label}</small><strong>{values[key]===null?'—':render(values[key])}</strong>
  </div>)}</div>
  {shown.length>1&&<div className={styles.scroll}>
   <table className={`${styles.table} ${styles.overviewTable}`}>
    <thead><tr><th>Avdelning</th>{columns.map(({key,label})=><th key={key}>{label}</th>)}</tr></thead>
    <tbody>{shown.map(({key,label})=>{
     const row=outcomes(new Set(projects[key].project_numbers));
     return <tr key={key}><th scope="row">{label}</th>{columns.map(({key,render})=><td key={key}>{row[key]===null?'—':render(row[key])}</td>)}</tr>;
    })}</tbody>
   </table>
  </div>}
  {work.error&&<p role="status">Arbetstiden kunde inte hämtas för perioden.</p>}
  {finance.error&&<p role="status">Intäkter och kostnader kunde inte hämtas för perioden.</p>}
  <p className={styles.note}>Arbetstid från NeXT omfattar ordinarie tid och rapporterad övertid. Belopp är exklusive moms och summeras före internavräkning mellan projekt.</p>
 </section>;
}

async function ProjectCards({rows,data,href,pending=false}:{rows:ProjectRow[];data:Outcomes|null;pending?:boolean;href:(project:string)=>string}){
 const [work,finance]=data?await data:[null,null];
 const financials=new Map(((finance?.data?.projects??[]) as FinanceRow[]).filter(row=>row.rows>0).map(row=>[row.project_number,row]));
 const hours=(work?.data??{}) as Record<string,number>;
 return <ul className={styles.projectCards}>{rows.map(row=>{
  const outcome=financials.get(row.project_number);
  const worked=hours[row.project_number];
  const result=outcome?.result;
  return <li key={row.project_number}>
   <Link href={href(row.project_number)} prefetch={false} className={styles.projectCard} data-balance={result===undefined?'unknown':result<0?'negative':result>0?'positive':'even'}>
    <div>
     <h3>{row.project_name||'Projekt'} <span>{row.project_number}</span></h3>
     <p className={styles.projectCardStatus}>{row.project_status||row.cost_center||'Projekt'}{row.last_registered_on&&<> · Senast <time dateTime={row.last_registered_on}>{row.last_registered_on}</time></>}</p>
     {outcome||worked!=null?<dl className={styles.projectCardFacts}>
      {outcome&&<><dt>Intäkter</dt><dd>{money.format(outcome.revenue)}</dd><dt>Kostnader</dt><dd>{money.format(outcome.cost)}</dd>
       <dt>Resultat</dt><dd><strong>{money.format(outcome.result)}</strong></dd></>}
      {worked!=null&&<><dt>Arbetstid</dt><dd>{fmt(worked)} tim</dd></>}
     </dl>:<p className={styles.note}>{pending?'Hämtar projektutfall…':'Utfall saknas i perioden.'}</p>}
    </div>
    <KpiMarginGauge margin={outcome?.margin} target={null} balance label={'Balans · '+(row.project_name||row.project_number)}/>
    <span className={styles.projectCardAction}>Öppna projekt <ArrowRight size={14} aria-hidden="true"/></span>
   </Link>
  </li>;
 })}</ul>;
}

async function loadProjectEconomy(db:Awaited<ReturnType<typeof createClient>>,tenant:string,id:string,from:string,to:string):Promise<ProjectEconomyData>{
 const base={from,to,trends:{}};
 if(from>to||Date.parse(to)-Date.parse(from)>1096*86400000){
  return {...base,error:'Välj en ekonomiperiod på högst tre år.'};
 }
 try {
  const {data,error}=await db.rpc('hub_kpi_project_report_v5',{
   p_tenant_id:tenant,p_from:from,p_to:to,p_project:id,
  }).abortSignal(AbortSignal.timeout(24000));
  if(!error&&data?.balance_trends)return {...base,trends:data.balance_trends as ProjectEconomyData['trends'],billing:data.billing as ProjectEconomyData['billing']};
 } catch {
  // The activity report is available independently of the financial request.
 }
 return {...base,error:'Projektets ekonomi kunde inte hämtas för perioden.'};
}

export default async function Page({searchParams}:{searchParams:Promise<{projekt?:string;avdelning?:string;fran?:string;till?:string;sok?:string;sida?:string;uthyrningssida?:string;datumordning?:string}>}){
 const db=await createClient(),{data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
 const {data:allowed}=member?await db.rpc('hub_has_permission',{p_tenant_id:member.tenant_id,p_permission:'kpi.manage'}):{data:false};
 const query=await searchParams;
 const number=typeof query.projekt==='string'?query.projekt.trim():'',from=typeof query.fran==='string'?query.fran:'',to=typeof query.till==='string'?query.till:'';
 const today=stockholmToday();
 const currentDate=`${today.year}-${String(today.month).padStart(2,'0')}-${String(today.day).padStart(2,'0')}`;
 const outcomeFrom=from||`${today.month>=9?today.year:today.year-1}-09-01`,outcomeTo=to||currentDate;
 const validOutcomePeriod=validGravelDate(outcomeFrom)&&validGravelDate(outcomeTo)&&outcomeFrom<=outcomeTo
  && Date.parse(outcomeTo)-Date.parse(outcomeFrom)<=1096*86400000;
 const department=departments.find(d=>d.slug===query.avdelning);
 const shown=department?[department]:departments;
 const search=typeof query.sok==='string'?query.sok.trim().slice(0,100):'';
 const oldestFirst=query.datumordning==='aldsta';
 const SortArrow=oldestFirst?ArrowUp:ArrowDown;
 const dateSortLabel=oldestFirst?'Äldsta först':'Nyaste först';
 const pages:Record<Block,number>={contract:readPage(query.sida),rental:readPage(query.uthyrningssida)};
 let projects:Projects|null=null,report:ActivityData|null=null,error='';
 if(allowed&&member&&!number){
  const result=await db.rpc('hub_project_activity_list_v2',{
   p_tenant:member.tenant_id,p_search:search,p_contract_page:pages.contract,p_rental_page:pages.rental,p_oldest_first:oldestFirst,
  });
  projects=result.error?null:result.data as Projects|null;
 }
 function href(options:{area?:Department;project?:string;term?:string;oldest?:boolean;keepPages?:boolean;pageBlock?:Block;page?:number;allDates?:boolean}={}){
  const {area,project,term=search,oldest=oldestFirst,keepPages=false,pageBlock,page,allDates=false}=options;
  const params=new URLSearchParams();
  if(area)params.set('avdelning',area.slug);
  if(project)params.set('projekt',project);
  if(term)params.set('sok',term);
  if(from&&!allDates)params.set('fran',from);
  if(to&&!allDates)params.set('till',to);
  if(oldest)params.set('datumordning','aldsta');
  if(keepPages||pageBlock){
   const contract=pageBlock==='contract'?page:pages.contract,rental=pageBlock==='rental'?page:pages.rental;
   if(contract&&contract>1)params.set('sida',String(contract));
   if(rental&&rental>1)params.set('uthyrningssida',String(rental));
  }
  return projectActivityPath+(params.size?'?'+params.toString():'')+(pageBlock?'#projekt-'+pageBlock:'');
 }
 const projectHref=(project:string)=>href({area:department,project,keepPages:true});
 if(allowed&&member&&number){
  if(!projectNumberPattern.test(number)||(from&&!validGravelDate(from))||(to&&!validGravelDate(to))||(from&&to&&from>to))error='Ange ett giltigt projektnummer och datumintervall.';
  else{
   let result=await db.rpc('hub_project_activity_report_v1',{p_tenant:member.tenant_id,p_number:number,p_from:from||null,p_to:to||null}).abortSignal(AbortSignal.timeout(25000));
   if(!result.error&&!result.data){
    const identity=await db.rpc('hub_project_report_register_identity_v1',{p_tenant:member.tenant_id,p_number:number});
    if(identity.data==='created'||identity.data==='matched')result=await db.rpc('hub_project_activity_report_v1',{p_tenant:member.tenant_id,p_number:number,p_from:from||null,p_to:to||null}).abortSignal(AbortSignal.timeout(25000));
    else if(identity.error||identity.data==='review')error='Projektidentiteten behöver granskas. Välj ett annat projekt eller kontakta administratören.';
   }
   if(result.error)error='Projektunderlaget kunde inte hämtas. Försök igen.';
   else if(!result.data&&!error)error='Projektet hittades inte i NeXT-registret eller har inget verifierat underlag.';
   else report=result.data as ActivityData;
  }
 }
 const financeTo=to||currentDate;
 const financeEndYear=Number(financeTo.slice(0,4)),financeEndMonth=Number(financeTo.slice(5,7));
 const financeFrom=from||`${financeEndMonth>=9?financeEndYear:financeEndYear-1}-09-01`;
 const economy=report&&member?loadProjectEconomy(db,member.tenant_id,report.id,financeFrom,financeTo):null;
 const outcomes=projects&&member&&validOutcomePeriod?projectOutcomes(db,member.tenant_id,outcomeFrom,outcomeTo):null;
 const title=number?'Projektrapport':department?.label??'Projektöversikt';
 return <KpiDetailShell title={title} query="" breadcrumb={`Humla / Projektrapport${department?' / '+department.label:''}`}>
  <div className={`content ${styles.content}`}>
   {!allowed?<section className="panel">Behörighet för KPI-administration krävs.</section>:<>
    <nav className={`panel ${styles.noPrint} ${styles.masterNav}`} aria-label="Projektrapportens nivåer">
     <Link href={href()} aria-current={!department&&!number?'page':undefined}>Alla projekt</Link>
     {departments.map(d=><Link key={d.key} href={href({area:d})} aria-current={department===d&&!number?'page':undefined}>{d.label}</Link>)}
     {number&&<span aria-current="page">Projekt {number}</span>}
    </nav>
    {number?<div className={styles.detailLayout}>
     <section className={`panel ${styles.noPrint}`}>
      <Link className={styles.backLink} href={href({area:department,keepPages:true})}><ArrowLeft size={16}/>Tillbaka till {department?.label??'alla projekt'}</Link>
      <form className={styles.form} action={projectActivityPath}>
       <input type="hidden" name="projekt" value={number}/>
       {department&&<input type="hidden" name="avdelning" value={department.slug}/>}
       {search&&<input type="hidden" name="sok" value={search}/>}
       {oldestFirst&&<input type="hidden" name="datumordning" value="aldsta"/>}
       {pages.contract>1&&<input type="hidden" name="sida" value={pages.contract}/>}
       {pages.rental>1&&<input type="hidden" name="uthyrningssida" value={pages.rental}/>}
       <label>Från<input type="date" name="fran" defaultValue={from}/></label>
       <label>Till<input type="date" name="till" defaultValue={to}/></label>
       <button className="primary">Visa period</button>
       {(from||to)&&<Link className="secondary" href={href({area:department,project:number,keepPages:true,allDates:true})}>Alla datum</Link>}
      </form>
      {error&&<p role="alert">{error}</p>}
     </section>
     {report&&economy&&<><ActivityReport key={JSON.stringify([report.number,from,to])} report={report} from={from} to={to} economy={economy}/>
      <section className={`panel ${styles.noPrint}`}><h2>Fördjupning</h2><div className={styles.links}>
       <Link className="secondary" href={`/kpi/projekt?project=${encodeURIComponent(report.id)}&from=${financeFrom}&to=${financeTo}`}>Projektets ekonomi</Link>
       <Link className="secondary" href="/kpi/transportadministration/avfallsrapport">Avfallsrapport och kvitton</Link>
      </div></section>
     </>}
    </div>:<div className={styles.masterLayout}>
     {projects&&<aside className={`panel ${styles.projectTree}`} aria-labelledby="project-tree">
      <h2 id="project-tree">Projektträd</h2>
      {departments.map(d=><details key={d.key} open={department===d||!department||undefined}>
       <summary data-department={d.key}>{d.label} <small>{fmt(projects[d.key].count)}</small></summary>
       <ul><li><Link href={href({area:d})}>Visa avdelningen <ArrowRight size={13}/></Link></li>
        {projects[d.key].rows.slice(0,6).map(row=><li key={row.project_number}>
         <Link prefetch={false} href={href({area:d,project:row.project_number,keepPages:true})}>{row.project_number} · {row.project_name||'Projekt'}</Link>
        </li>)}
       </ul>
      </details>)}
     </aside>}
     <div className={styles.masterMain}>
      <section className="panel" aria-labelledby="project-list-title">
       <h2 id="project-list-title">{department?.label??'Alla projekt'}</h2>
       <form className={styles.form} action={projectActivityPath}>
        {department&&<input type="hidden" name="avdelning" value={department.slug}/>}
        <label>Från<input type="date" name="fran" defaultValue={outcomeFrom}/></label>
        <label>Till<input type="date" name="till" defaultValue={outcomeTo}/></label>
        {oldestFirst&&<input type="hidden" name="datumordning" value="aldsta"/>}
        <label>Sök projektnummer eller projektnamn<input name="sok" type="search" defaultValue={search} maxLength={100} placeholder="12664 eller Sturkö"/></label>
        <button className="primary">Visa urval</button>{search&&<Link className="secondary" href={href({area:department,term:''})}>Rensa sökning</Link>}
       </form>
       <details className={styles.directProject}><summary>Öppna med projektnummer</summary>
        <form className={styles.form} action={projectActivityPath}>
         {department&&<input type="hidden" name="avdelning" value={department.slug}/>}
         <label>Projektnummer<input name="projekt" required maxLength={35} placeholder="12664"/></label>
         <button className="secondary">Öppna rapport</button>
        </form>
       </details>
      </section>
      {!projects?<section className="panel"><p role="alert">Projektregistret kunde inte hämtas.</p></section>:<>
       {!department&&<div className={styles.departmentCards}>
        {departments.map(d=><Link key={d.key} className={`metric-card ${styles.departmentCard}`} data-department={d.key} href={href({area:d})}>
         <span><d.icon size={19} aria-hidden="true"/>{d.label}</span>
         <strong>{fmt(projects[d.key].count)} <small>{search?'träffar':'projekt'}</small></strong>
         <span>Öppna avdelning <ArrowRight size={15}/></span>
        </Link>)}
       </div>}
       {outcomes?<Suspense key={JSON.stringify([outcomeFrom,outcomeTo,search,department?.key])}
        fallback={<section className="panel" aria-live="polite"><h2>Arbetstid och ekonomi</h2><p>Hämtar projektutfall…</p></section>}>
        <ProjectOutcomes data={outcomes} projects={projects} shown={shown}/>
       </Suspense>:<section className="panel" role="alert">Ange en giltig period på högst tre år.</section>}
       {shown.map(d=>{
        const {key,label}=d,{count,rows}=projects[key],page=pages[key];
        return <section key={key} id={'projekt-'+key} className={`panel ${styles.projectBlock} ${styles.projectList}`} data-block={key} aria-labelledby={'projekt-rubrik-'+key}>
         <div className={styles.blockHeader}>
          <div><h2 id={'projekt-rubrik-'+key}>{department?'Projekt':label} <small>{fmt(count)} {search?'träffar':'projekt'}</small></h2></div>
          {!department&&<Link className="secondary" href={href({area:d})}>Öppna {label.toLocaleLowerCase('sv-SE')} <ArrowRight size={15}/></Link>}
         </div>
         {!rows.length?<p>{search?'Inga projekt matchar sökningen.':'Inga projekt på den här sidan.'}</p>:<>
          <div className={styles.projectCardSort}>
           <Link className={styles.dateSort} href={href({area:department,oldest:!oldestFirst})}
            aria-label={`Senast registrerat, ${dateSortLabel.toLowerCase()}. Visa ${oldestFirst?'nyaste':'äldsta'} först`}>
            Senast registrerat · {dateSortLabel} <SortArrow size={14} aria-hidden="true"/>
           </Link>
          </div>
          <Suspense fallback={<ProjectCards rows={rows} data={null} href={projectHref} pending={!!outcomes}/>}>
           <ProjectCards rows={rows} data={outcomes} href={projectHref}/>
          </Suspense>
         </>}
         {(count>pageSize||page>1)&&<nav className={styles.pagination} aria-label={'Sidor för '+label}>
          {page>1?<Link className="secondary" href={href({area:department,pageBlock:key,page:page-1})}>Föregående</Link>:<span/>}
          <span>Sida {page} av {Math.max(1,Math.ceil(count/pageSize))}</span>
          {page*pageSize<count?<Link className="secondary" href={href({area:department,pageBlock:key,page:page+1})}>Nästa</Link>:<span/>}
         </nav>}
        </section>;
       })}
      </>}
     </div>
    </div>}
   </>}
  </div>
 </KpiDetailShell>;
}
