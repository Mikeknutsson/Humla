import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {stockholmToday} from '@/lib/kpi/period';
import {validGravelDate} from '@/lib/hub/gravel-report/report';
import {saveOvertime} from './actions';
import {overtimeAccess} from './access';
import styles from './overtime.module.css';
import {TranspaWeekPanel,type TranspaWeek} from './transpa-week';
import {TranspaYearPanel,type TranspaYear} from './transpa-year';

export const dynamic='force-dynamic';
type Rule={agreement:string;year_hours:number;month_hours:number|null;rolling_hours:number|null};
type Entry={date:string;minutes:number;source:string};
type Person={person_id:string;name:string|null;employee_number:string|null;active:boolean;year_minutes:number|null;month_minutes:number|null;rolling_minutes:number|null;peak_month:number|null;peak_rolling:number|null;latest:string|null;entries:Entry[]};
const hours=(minutes:number|null)=>minutes==null?'—':new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2}).format(minutes/60)+' tim';

function status(person:Person,rule:Rule|null){
 const ratios=[
  person.year_minutes==null?0:person.year_minutes/(60*(rule?.year_hours??200)),
  rule?.month_hours&&person.peak_month!=null?person.peak_month/(60*rule.month_hours):0,
  rule?.rolling_hours&&person.peak_rolling!=null?person.peak_rolling/(60*rule.rolling_hours):0,
 ];
 const high=Math.max(...ratios);
 if(person.year_minutes==null)return {high:0,label:'Underlag saknas',tone:'neutral'};
 if(high>=1)return {high,label:high>1?'Över gräns':'Vid gräns',tone:'red'};
 if(high>=.8)return {high,label:'Nära gräns',tone:'amber'};
 return {high,label:'Följ upp underlaget',tone:'neutral'};
}

export default async function Page({searchParams}:{searchParams:Promise<{until?:string;week?:string;year?:string;notice?:string;error?:string}>}){
 const selection=await searchParams;
 const now=stockholmToday();
 const today=`${now.year}-${String(now.month).padStart(2,'0')}-${String(now.day).padStart(2,'0')}`;
 const until=selection.until&&validGravelDate(selection.until)&&selection.until>= '2000-01-01'&&selection.until<=today?selection.until:today;
 const access=await overtimeAccess();
 const week=selection.week&&validGravelDate(selection.week)&&selection.week>='2000-01-03'&&selection.week<=today?selection.week:null;
 const requestedYear=Number(selection.year);
 const reportingYear=Number.isInteger(requestedYear)&&requestedYear>=2000&&requestedYear<=now.year?requestedYear:now.year;
 const [result,transpa,annual]=access?await Promise.all([
  access.db.rpc('hub_transport_overtime_report',{t:access.tenant,p_until:until}),
  access.db.rpc('hub_transport_transpa_weekly_hours',{t:access.tenant,p_day:week}),
  access.db.rpc('hub_transport_transpa_annual_hours',{t:access.tenant,p_year:reportingYear}),
 ]):[null,null,null];
 const data=result?.data as {rule:Rule|null;people:Person[]}|null;
 const rule=data?.rule??null;
 const people=(data?.people??[]).map(person=>({person,...status(person,rule)})).sort((a,b)=>b.high-a.high||Number(b.person.active)-Number(a.person.active)||(a.person.name??'').localeCompare(b.person.name??'','sv'));
 const year=until.slice(0,4);
 const count=people.filter(row=>row.person.year_minutes!=null).length;
 return <KpiDetailShell title="Övertid" breadcrumb="Humla / Transportledning" query="">
 <div className={`content ${styles.content}`}>
 {!data?<section className="panel"><p>{!access||result?.error?.code==='42501'?'Du saknar behörighet för övertidsuppföljningen.':'Övertidsunderlaget kunde inte hämtas.'}</p></section>:<>
  {selection.notice&&<p role="status">{selection.notice}</p>}
  {selection.error&&<p role="alert">{selection.error}</p>}
  <TranspaWeekPanel data={transpa?.data as TranspaWeek|null} today={today} until={until} year={reportingYear}/>
  <TranspaYearPanel data={annual?.data as TranspaYear|null} year={reportingYear} currentYear={now.year} until={until} week={week}/>
  <details className={styles.detailSection} open={Boolean(selection.notice||selection.error||selection.until&&selection.until!==today)}>
   <summary>Registrerad avtalsövertid och avtalsgränser</summary>
   <div className={styles.content}>
  <section className="panel">
   <div className={styles.heading}>
    <div><h2>Övertid per chaufför</h2><p>{rule?`${rule.agreement} · ${year}`:`Referens för allmän övertid · ${year}`}</p></div>
    <form className={styles.form}><label>Beräknat t.o.m.<input type="date" name="until" defaultValue={until} max={today} min="2000-01-01" required/></label><button className="secondary">Visa</button></form>
   </div>
   <div className={styles.metrics}>
    <div><small>Övertid registrerad i år</small><strong>{count?hours(people.reduce((sum,row)=>sum+(row.person.year_minutes??0),0)):'—'}</strong></div>
    <div><small>Nära, vid eller över gräns</small><strong>{people.filter(row=>row.high>=.8).length}</strong></div>
    <div><small>Personer med registrerat årsunderlag</small><strong>{count} av {people.length}</strong></div>
   </div>
   {!rule&&<p className={styles.warning}>Avtalsgränser saknas för {year}. Vyn använder 200 tim per kalenderår som lagreferens för allmän övertid vid vägtransportarbete. Spara gränserna för ert avtal nedan. <a href="https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-2005395-om-arbetstid-vid-visst_sfs-2005-395/" target="_blank" rel="noreferrer">Vägarbetstidslagen, 7 §</a></p>}
   <p className={styles.note}>Summorna bygger på registrerade dagsrader. Stäm av att hela perioden finns med. Varning vid 80 % är ett planeringsstöd.</p>
   <div className="table-wrap"><table className="data-table">
    <thead><tr><th>Chaufför</th><th>Kalenderår</th><th>Kvar till årsgräns</th><th>Vald kalendermånad</th><th>Senaste 28 dagar</th><th>Högst månad / 28 dagar i år</th><th>Uppföljning</th></tr></thead>
    <tbody>{people.map(({person,label,tone})=><tr key={person.person_id}>
     <th scope="row"><details><summary>{person.name??'Chaufför'}{!person.active&&' · Inaktiv'}</summary>
      <small>{person.employee_number?'Anställningsnr '+person.employee_number:'Anställningsnummer saknas'}</small>
      {person.entries.length?<ul className={styles.entries}>{person.entries.map(entry=><li key={entry.date}>{entry.date} · {hours(entry.minutes)} · {entry.source}</li>)}</ul>:<p>Inga dagsrader registrerade i år.</p>}
     </details></th>
     <td>{hours(person.year_minutes)} / {rule?.year_hours??200} tim</td><td>{hours(person.year_minutes==null?null:60*(rule?.year_hours??200)-person.year_minutes)}</td>
     <td>{hours(person.month_minutes)}{rule?.month_hours?' / '+rule.month_hours+' tim':''}</td>
     <td>{hours(person.rolling_minutes)}{rule?.rolling_hours?' / '+rule.rolling_hours+' tim':''}</td>
     <td>{hours(person.peak_month)} / {hours(person.peak_rolling)}</td>
     <td><span className={styles.status} data-tone={tone}>{label}</span>{person.latest&&<small>Senast {person.latest}</small>}</td>
    </tr>)}</tbody>
   </table></div>
  </section>
  <div className={styles.controls}>
   <section className="panel"><h2>Lägg till övertid</h2>
    <form action={saveOvertime} className={styles.form}><input type="hidden" name="mode" value="manual"/><input type="hidden" name="until" value={until}/>
     <label>Chaufför<select name="person" required><option value="">Välj</option>{people.map(({person})=><option key={person.person_id} value={person.person_id}>{person.name??'Chaufför'}{person.employee_number?' · '+person.employee_number:''}</option>)}</select></label>
     <label>Arbetsdatum<input name="date" type="date" required max={today} defaultValue={until}/></label>
     <label>Timmar<input name="hours" inputMode="decimal" required placeholder="1,5"/></label>
     <button className="primary">Spara dagsvärde</button>
    </form>
    <p className={styles.note}>Samma person och datum uppdaterar dagens värde. Använd 0 vid rättelse till noll.</p>
   </section>
   <section className="panel"><h2>Importera dagsrader</h2>
    <p>Excel eller CSV med <strong>Anställningsnummer</strong>, <strong>Arbetsdatum</strong> och <strong>Övertid timmar</strong>. En totalrad per person och arbetsdag. Datum i format ÅÅÅÅ-MM-DD.</p>
    <form action={saveOvertime} className={styles.form}><input type="hidden" name="mode" value="import"/><input type="hidden" name="until" value={until}/>
     <label>Övertidsunderlag<input type="file" name="file" accept=".xlsx,.xls,.csv" required/></label><button className="primary">Importera</button>
    </form>
    <p className={styles.note}>Använd faktiskt arbetade övertidstimmar från det avstämda underlaget.</p>
   </section>
  </div>
  <section className="panel"><h2>Avtalsgränser för {year}</h2>
   <p>Spara de gränser som gäller för chaufförerna. Lämna kortare perioder tomma om de saknar egen gräns i ert avtal.</p>
   <form action={saveOvertime} className={styles.form}><input type="hidden" name="mode" value="rule"/><input type="hidden" name="until" value={until}/>
    <label>Avtal eller lokal överenskommelse<input name="agreement" required maxLength={160} defaultValue={rule?.agreement??''}/></label>
    <label>Tim per kalenderår<input type="number" name="year_hours" min={1} max={1000} defaultValue={rule?.year_hours??200} required/></label>
    <label>Tim per kalendermånad<input type="number" name="month_hours" min={1} max={744} defaultValue={rule?.month_hours??''}/></label>
    <label>Tim under 28 dagar<input type="number" name="rolling_hours" min={1} max={672} defaultValue={rule?.rolling_hours??''}/></label><button className="primary">Spara avtalsgränser</button>
   </form>
  </section>
   </div>
  </details>
 </>}
 </div></KpiDetailShell>;
}
