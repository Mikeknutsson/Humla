import Link from 'next/link';
import {redirect} from 'next/navigation';
import {ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Building2, Tractor} from 'lucide-react';
import {createClient} from '@/lib/supabase/server';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {projectNumberPattern} from '@/lib/hub/waste-report/lookup';
import {validGravelDate} from '@/lib/hub/gravel-report/report';
import {projectActivityPath} from '@/lib/kpi/transport-paths';
import {ActivityReport, type ActivityData} from './activity-report';
import styles from './report.module.css';

export const dynamic='force-dynamic';
export const maxDuration=60;

const departments=[
 {key:'contract',slug:'entreprenad',label:'Entreprenad',icon:Building2},
 {key:'rental',slug:'maskinuthyrning',label:'Maskinuthyrning',icon:Tractor},
] as const;
type Department=typeof departments[number];
type Block=Department['key'];
type ProjectRow={project_number:string;project_name:string|null;project_status:string|null;cost_center:string|null;last_registered_on:string|null;article_count:number};
type ProjectBlock={count:number;rows:ProjectRow[];active_projects:number;latest_registration:string|null;weekly:{week:string;rows:number}[]};
type Projects=Record<Block,ProjectBlock>;
const pageSize=20;
const numberFormat=new Intl.NumberFormat('sv-SE');
const weekDate=new Intl.DateTimeFormat('sv-SE',{day:'numeric',month:'short',timeZone:'UTC'});
const fmt=(value:number)=>numberFormat.format(value);
const readPage=(value?:string)=>Math.min(1000,Math.max(1,Math.floor(Number(value)||1)));

function ActivityChart({projects,shown}:{projects:Projects;shown:readonly Department[]}){
 const weeks=projects[shown[0].key].weekly;
 const max=Math.max(1,...shown.flatMap(({key})=>projects[key].weekly.map(w=>w.rows)));
 return <section className={`panel ${styles.masterChart}`} aria-labelledby="project-trend">
  <h2 id="project-trend">Artikelregistreringar per vecka</h2>
  <p className={styles.note}>NeXT · senaste åtta veckorna enligt fältet Skapad.</p>
  <div className={styles.chartLegend}>{shown.map(({key,label})=><span key={key} data-department={key}>{label}</span>)}</div>
  <ul className={styles.weekChart}>
   {weeks.map(({week},index)=>{
    const date=weekDate.format(new Date(week+'T00:00:00Z'));
    return <li key={week}>
     <div className={styles.weekBars}>{shown.map(({key,label})=>{
      const amount=projects[key].weekly[index].rows;
      return <div key={key} data-department={key} title={`${label} · ${fmt(amount)} artikelrader · vecka från ${date}`}
       aria-label={`${label}, ${fmt(amount)} artikelrader`}>
       <span>{fmt(amount)}</span><i style={{height:amount/max*100+'%'}}/>
      </div>;
     })}</div>
     <time dateTime={week}>{date}</time>
    </li>;
   })}
  </ul>
 </section>;
}

export default async function Page({searchParams}:{searchParams:Promise<{projekt?:string;avdelning?:string;fran?:string;till?:string;sok?:string;sida?:string;uthyrningssida?:string;datumordning?:string}>}){
 const db=await createClient(),{data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
 const {data:allowed}=member?await db.rpc('hub_has_permission',{p_tenant_id:member.tenant_id,p_permission:'kpi.manage'}):{data:false};
 const query=await searchParams;
 const number=typeof query.projekt==='string'?query.projekt.trim():'',from=typeof query.fran==='string'?query.fran:'',to=typeof query.till==='string'?query.till:'';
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
     {report&&<><ActivityReport key={report.number} report={report} from={from} to={to}/>
      <section className={`panel ${styles.noPrint}`}><h2>Fördjupning</h2><div className={styles.links}>
       <Link className="secondary" href={`/kpi/projekt?project=${encodeURIComponent(report.id)}${from&&to?'&from='+from+'&to='+to:''}`}>Projektets ekonomi</Link>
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
        {from&&<input type="hidden" name="fran" value={from}/>}
        {to&&<input type="hidden" name="till" value={to}/>}
        {oldestFirst&&<input type="hidden" name="datumordning" value="aldsta"/>}
        <label>Sök projektnummer eller projektnamn<input name="sok" type="search" defaultValue={search} maxLength={100} placeholder="12664 eller Sturkö"/></label>
        <button className="primary">Sök projekt</button>{search&&<Link className="secondary" href={href({area:department,term:''})}>Rensa sökning</Link>}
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
         <small>{fmt(projects[d.key].active_projects)} med artikelregistrering senaste 30 dagarna</small>
         {projects[d.key].latest_registration&&<small>Senast registrerat {projects[d.key].latest_registration}</small>}
         <span>Öppna avdelning <ArrowRight size={15}/></span>
        </Link>)}
       </div>}
       <ActivityChart projects={projects} shown={shown}/>
       {shown.map(d=>{
        const {key,label}=d,{count,rows}=projects[key],page=pages[key];
        return <section key={key} id={'projekt-'+key} className={`panel ${styles.projectBlock} ${styles.projectList}`} data-block={key} aria-labelledby={'projekt-rubrik-'+key}>
         <div className={styles.blockHeader}>
          <div><h2 id={'projekt-rubrik-'+key}>{department?'Projekt':label} <small>{fmt(count)} {search?'träffar':'projekt'}</small></h2></div>
          {!department&&<Link className="secondary" href={href({area:d})}>Öppna {label.toLocaleLowerCase('sv-SE')} <ArrowRight size={15}/></Link>}
         </div>
         {!rows.length?<p>{search?'Inga projekt matchar sökningen.':'Inga projekt på den här sidan.'}</p>:<div className={styles.scroll}>
          <table className={styles.table}><thead><tr><th>Projekt</th><th>Status</th><th>KST</th>
           <th scope="col" aria-sort={oldestFirst?'ascending':'descending'}><Link className={styles.dateSort}
            href={href({area:department,oldest:!oldestFirst})} aria-label={`Senast registrerat, ${dateSortLabel.toLowerCase()}. Visa ${oldestFirst?'nyaste':'äldsta'} först`}>
            Senast registrerat <SortArrow size={14} aria-hidden="true"/></Link></th><th>Artikelrader</th>
          </tr></thead><tbody>{rows.map(row=><tr key={row.project_number}>
           <th scope="row"><Link className={styles.projectLink} prefetch={false} href={projectHref(row.project_number)}>
            <span>{row.project_name||'Projekt'}</span><small>{row.project_number}</small>
           </Link></th>
           <td>{row.project_status||'—'}</td><td>{row.cost_center||'—'}</td>
           <td>{row.last_registered_on?<time dateTime={row.last_registered_on}>{row.last_registered_on}</time>:'—'}</td><td><strong>{fmt(row.article_count)}</strong></td>
          </tr>)}</tbody></table>
         </div>}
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
