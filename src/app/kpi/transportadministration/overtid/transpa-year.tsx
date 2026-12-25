import Link from 'next/link';
import {hours} from './transpa-week';
import styles from './overtime.module.css';

type DriverYear = {
  person_id: string;
  name: string | null;
  active: boolean;
  minutes: number;
  approved_minutes: number;
  days: number;
  weeks_with_time: number | null;
  weeks_above: number | null;
  average_minutes: number | null;
  excess_minutes: number | null;
  peak_minutes: number | null;
  peak_week: string | null;
};

export type TranspaYear = {
  year: number;
  through_date: string;
  latest_report_date: string | null;
  unmatched_reports: number;
  people: DriverYear[];
  months: {month: number; minutes: number}[];
};

const monthName = new Intl.DateTimeFormat('sv-SE', {month: 'short', timeZone: 'UTC'});
const displayHours = (minutes: number | null) => minutes === null ? '—' : hours(minutes);

export function TranspaYearPanel({data, year, currentYear, until, week}: {
  data: TranspaYear | null;
  year: number;
  currentYear: number;
  until: string;
  week: string | null;
}) {
  const people = data?.people ?? [];
  const total = people.reduce((sum, person) => sum + person.minutes, 0);
  const approved = people.reduce((sum, person) => sum + person.approved_minutes, 0);
  const above = people.filter(person => (person.weeks_above ?? 0) > 0).length;
  const maxMonth = Math.max(1, ...(data?.months ?? []).map(month => month.minutes));

  return <section className="panel" id="transpa-ar">
    <div className={styles.heading}>
      <div><h2>Arbetstid per kalenderår</h2>{data && <p>TransPA · {year}-01-01 till {data.through_date}{data.latest_report_date && ` · Senaste registrerade arbetsdag ${data.latest_report_date}`}</p>}</div>
      <form className={styles.form} action="#transpa-ar">
        <input type="hidden" name="until" value={until}/>
        {week && <input type="hidden" name="week" value={week}/>}
        <label>Kalenderår<input type="number" name="year" min={2000} max={currentYear} defaultValue={year} required/></label>
        <button className="secondary">Visa år</button>
      </form>
    </div>
    {!data ? <p>Årssammanställningen kunde inte hämtas.</p> : people.length ? <>
      <div className={styles.metrics}>
        <div><small>Registrerad arbetstid</small><strong>{hours(total)}</strong><small>{people.length} chaufförer med underlag</small></div>
        <div><small>Godkänd arbetstid</small><strong>{hours(approved)}</strong><small>{hours(total - approved)} väntar på godkännande</small></div>
        <div><small>Chaufförer med någon vecka över 40 tim</small><strong>{above}</strong><small>{people.reduce((sum, person) => sum + (person.weeks_above ?? 0), 0)} tillfällen totalt</small></div>
      </div>
      <details className={styles.detailSection}>
      <summary>Visa månader och uppföljning per chaufför</summary>
      <h3>Registrerad arbetstid per månad</h3>
      <ul className={styles.months}>
        {data.months.map(month => <li key={month.month}>
          <span>{monthName.format(new Date(Date.UTC(year, month.month - 1, 1)))}</span>
          <meter min={0} max={maxMonth} value={month.minutes} aria-label={`Registrerad tid i ${monthName.format(new Date(Date.UTC(year, month.month - 1, 1)))}`}/>
          <strong>{hours(month.minutes)}</strong>
        </li>)}
      </ul>
      <p className={styles.note}>Veckomåtten gäller avslutade måndag–söndag-veckor som ryms helt i kalenderåret och har rapporterad tid. Timmar över 40 summeras för varje sådan vecka. Veckor under 40 kvittas inte mot veckor över och avvikelsen räknas inte som avtalsövertid.</p>
      <div className="table-wrap"><table className="data-table">
        <thead><tr><th>Chaufför</th><th>Registrerat</th><th>Godkänt</th><th>Rapporterade dagar</th><th>Avslutade veckor med tid</th><th>Snitt per sådan vecka</th><th>Veckor över 40 tim</th><th>Timmar över 40 totalt</th><th>Högsta veckan</th></tr></thead>
        <tbody>{people.map(person => <tr key={person.person_id}>
          <th scope="row">{person.name ?? 'Chaufför'}{!person.active && ' · Inaktiv'}</th>
          <td>{hours(person.minutes)}</td><td>{hours(person.approved_minutes)}</td><td>{person.days}</td>
          <td>{person.weeks_with_time ?? '—'}</td><td>{displayHours(person.average_minutes)}</td><td>{person.weeks_above ?? '—'}</td>
          <td><strong>{displayHours(person.excess_minutes)}</strong></td>
          <td>{person.peak_week ? <Link href={`?year=${year}&week=${person.peak_week}&until=${until}#transpa-vecka`} title={`Visa veckan som börjar ${person.peak_week}`}>{displayHours(person.peak_minutes)}</Link> : '—'}</td>
        </tr>)}</tbody>
      </table></div>
      </details>
    </> : <p>Det finns ingen kopplad arbetstid för kalenderåret.</p>}
    {!!data?.unmatched_reports && <p className={styles.warning}>{data.unmatched_reports} rapporter för året saknar koppling till chaufförsregistret och ingår inte i årsbeloppen.</p>}
  </section>;
}
