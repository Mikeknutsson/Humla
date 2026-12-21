import Link from 'next/link';
import {redirect} from 'next/navigation';
import {ArrowDown,ArrowUp} from 'lucide-react';
import {createClient} from '@/lib/supabase/server';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {projectNumberPattern} from '@/lib/hub/waste-report/lookup';
import {validGravelDate} from '@/lib/hub/gravel-report/report';
import {ActivityReport, type ActivityData} from './activity-report';
import styles from './report.module.css';

export const dynamic='force-dynamic';
export const maxDuration=60;

const blocks=[{key:'contract',label:'Entreprenad'},{key:'rental',label:'Uthyrning'}] as const;
type Block=typeof blocks[number]['key'];
type ProjectRow={project_number:string;project_name:string|null;project_status:string|null;cost_center:string|null;last_registered_on:string|null;article_count:number};
type ProjectBlock={count:number;rows:ProjectRow[]};
const pageSize=20;
const readPage=(value?:string)=>Math.min(1000,Math.max(1,Math.floor(Number(value)||1)));
export default async function Page({searchParams}:{searchParams:Promise<{projekt?:string;fran?:string;till?:string;sok?:string;sida?:string;uthyrningssida?:string;datumordning?:string}>}){
 const db=await createClient(),{data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
 const {data:allowed}=member?await db.rpc('hub_has_permission',{p_tenant_id:member.tenant_id,p_permission:'kpi.manage'}):{data:false};
 const query=await searchParams;
 const number=typeof query.projekt==='string'?query.projekt.trim():'',from=typeof query.fran==='string'?query.fran:'',to=typeof query.till==='string'?query.till:'';
 let report:ActivityData|null=null,error='';
 const search=typeof query.sok==='string'?query.sok.trim().slice(0,100):'';
 const oldestFirst=query.datumordning==='aldsta';
 const SortArrow=oldestFirst?ArrowUp:ArrowDown;
 const dateSortLabel=oldestFirst?'Äldsta först':'Nyaste först';
 const pages:Record<Block,number>={contract:readPage(query.sida),rental:readPage(query.uthyrningssida)};
 let projects:Record<Block,ProjectBlock>|null=null;
 if(allowed&&member){
  const result=await db.rpc('hub_project_activity_list_v2',{
   p_tenant:member.tenant_id,p_search:search,p_contract_page:pages.contract,p_rental_page:pages.rental,p_oldest_first:oldestFirst,
  });
  projects=result.error?null:result.data as Record<Block,ProjectBlock>|null;
 }
 const listHref=(block?:Block,page?:number,oldest=oldestFirst)=>{
  const params=new URLSearchParams({sok:search,fran:from,till:to});
  if(oldest)params.set('datumordning','aldsta');
  if(block&&page!==undefined){
   params.set('sida',String(block==='contract'?page:pages.contract));
   params.set('uthyrningssida',String(block==='rental'?page:pages.rental));
  }
  return '?'+params.toString()+(block?'#projekt-'+block:'');
 };
 const projectHref=(project:string)=>'?' + new URLSearchParams({projekt:project,fran:from,till:to}).toString();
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
   else if(!result.data&&!error)error='Projektnumret hittades inte i NeXT-registret eller har inget verifierat underlag. Sök i projektlistan nedan.';
   else report=result.data as ActivityData;
  }
 }
 return <KpiDetailShell title="Projektrapport" query="" breadcrumb="Humla / Verktyg / Projektrapport">
 <div className={`content ${styles.content}`}>
 {!allowed?<section className="panel">Behörighet för KPI-administration krävs.</section>:<>
 <section className={`panel ${styles.noPrint}`}><h2>Hämta utfört arbete</h2>
 <form className={styles.form}><label>Projektnummer<input name="projekt" required maxLength={35} defaultValue={number} placeholder="T.ex. 12664"/></label>
 <label>Från (valfritt)<input type="date" name="fran" defaultValue={from}/></label>
 <label>Till (valfritt)<input type="date" name="till" defaultValue={to}/></label>
 <button className="primary">Hämta projektrapport</button><Link className="secondary" href={listHref()}>Visa projektlistan</Link></form>
 {error&&<p role="alert">{error}</p>}
 {!number&&<p>Utan datumbegränsning visas allt tillgängligt underlag för projektet.</p>}</section>
 {report&&<><ActivityReport report={report} from={from} to={to}/>
 <section className={`panel ${styles.noPrint}`}><h2>Fördjupning</h2><div className={styles.links}>
 <Link className="secondary" href={`/kpi/projekt?project=${encodeURIComponent(report.id)}${from&&to?'&from='+from+'&to='+to:''}`}>Projektets ekonomi</Link>
 <Link className="secondary" href="/kpi/transportadministration/avfallsrapport">Avfallsrapport och kvitton</Link>
 </div></section></>}
 <section className={`panel ${styles.noPrint} ${styles.projectList}`}><details open={!report||undefined}><summary>Projekt i NeXT med femsiffriga nummer som börjar på 1</summary>
 <p className={styles.note}>Klicka på datumrubriken för att byta sorteringsordning. Vid samma datum visas flest artikelrader först.</p>
 <form className={styles.form}><label>Sök projektnummer eller projektnamn<input name="sok" defaultValue={search} placeholder="T.ex. Sturkö eller 12664"/></label><input type="hidden" name="fran" value={from}/><input type="hidden" name="till" value={to}/>{oldestFirst&&<input type="hidden" name="datumordning" value="aldsta"/>}<button className="primary">Sök projekt</button>{search&&<Link className="secondary" href={oldestFirst?'?datumordning=aldsta':'?'}>Rensa sökning</Link>}</form>
 {!projects?<p role="alert">Projektregistret kunde inte hämtas.</p>:<>
  <nav className={styles.projectBlockNav} aria-label="Projektblock">
   {blocks.map(({key,label})=><a key={key} href={'#projekt-'+key}>{label} <strong>{projects[key].count.toLocaleString('sv-SE')}</strong></a>)}
  </nav>
  {blocks.map(({key,label})=>{
   const {count,rows}=projects[key],page=pages[key];
   return <section key={key} id={'projekt-'+key} className={styles.projectBlock} data-block={key} aria-labelledby={'projekt-rubrik-'+key}>
    <h2 id={'projekt-rubrik-'+key}>{label} <small>{count.toLocaleString('sv-SE')} projekt</small></h2>
    {!rows.length?<p>Inga projekt på den här sidan.</p>:<div className={styles.scroll}>
     <table className={styles.table}><thead><tr><th>Projekt</th><th>Namn</th><th>Status</th><th>KST</th><th scope="col" aria-sort={oldestFirst?'ascending':'descending'}><Link className={styles.dateSort}
       href={listHref(key,undefined,!oldestFirst)} aria-label={`Senast registrerat, ${dateSortLabel.toLowerCase()}. Visa ${oldestFirst?'nyaste':'äldsta'} först`}>
       Senast registrerat <SortArrow size={14} aria-hidden="true"/>
      </Link></th><th>Artikelrader</th><th></th></tr></thead><tbody>
      {rows.map(row=><tr key={row.project_number}><td>{row.project_number}</td><td>{row.project_name||'—'}</td><td>{row.project_status||'—'}</td><td>{row.cost_center||'—'}</td><td>{row.last_registered_on?<time dateTime={row.last_registered_on}>{row.last_registered_on}</time>:'—'}</td><td><strong>{row.article_count.toLocaleString('sv-SE')}</strong></td><td><Link prefetch={false} href={projectHref(row.project_number)}>Öppna rapport</Link></td></tr>)}
     </tbody></table>
    </div>}
    {(count>pageSize||page>1)&&<nav className={styles.pagination} aria-label={'Sidor för '+label}>
     {page>1?<Link className="secondary" href={listHref(key,page-1)}>Föregående</Link>:<span/>}
     <span>Sida {page} av {Math.max(1,Math.ceil(count/pageSize))}</span>
     {page*pageSize<count?<Link className="secondary" href={listHref(key,page+1)}>Nästa</Link>:<span/>}
    </nav>}
   </section>;
  })}
 </>}
 </details></section>
 </>}
 </div></KpiDetailShell>;
}
