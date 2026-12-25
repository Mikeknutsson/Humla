import Link from 'next/link';
import styles from './overtime.module.css';

type Day = {date: string; minutes: number; pending_reports: number};
type Driver = {
  person_id: string;
  name: string | null;
  active: boolean;
  minutes: number | null;
  difference_minutes: number | null;
  pending_reports: number;
  days: Day[];
};

export type TranspaWeek = {
  week_start: string;
  week_end: string;
  through_date: string;
  week_number: number;
  ongoing: boolean;
  reference_minutes: number;
  previous_week: string;
  next_week: string | null;
  unmatched_reports: number;
  people: Driver[];
};

const firstDate = '2000-01-03';
const formatHours = new Intl.NumberFormat('sv-SE', {maximumFractionDigits: 2});
const weekday = new Intl.DateTimeFormat('sv-SE', {weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC'});

function hours(minutes: number) {
  return `${formatHours.format(minutes / 60)} tim`;
}

export function TranspaWeekPanel({data, today, until}: {data: TranspaWeek | null; today: string; until: string}) {
  if (!data) return <section className="panel"><h2>Arbetstid i TransPA</h2><p>Veckans TransPA-underlag kunde inte hämtas.</p></section>;

  const reported = data.people.filter(person => person.minutes !== null);
  const above = reported.filter(person => (person.difference_minutes ?? 0) > 0);
  const pending = reported.reduce((sum, person) => sum + person.pending_reports, 0);
  const weekLink = (date: string) => `?week=${date}&until=${until}#transpa-vecka`;

  return <section className="panel" id="transpa-vecka">
    <div className={styles.heading}>
      <div>
        <h2>Arbetstid i TransPA</h2>
        <p>Vecka {data.week_number} · {data.week_start} till {data.week_end}</p>
      </div>
      <form className={styles.form} action="#transpa-vecka">
        <input type="hidden" name="until" value={until}/>
        <label>Välj datum i veckan<input type="date" name="week" defaultValue={data.week_start} min={firstDate} max={today} required/></label>
        <button className="secondary">Visa vecka</button>
      </form>
    </div>
    <nav className={styles.weeks} aria-label="Bläddra mellan veckor">
      {data.previous_week >= firstDate && <Link href={weekLink(data.previous_week)}>← Föregående vecka</Link>}
      {data.next_week && <Link href={weekLink(data.next_week)}>Nästa vecka →</Link>}
    </nav>
    {data.ongoing && <p className={styles.warning}>Pågående vecka. Visar registrerad tid till och med {data.through_date}.</p>}
    <div className={styles.metrics}>
      <div><small>Veckomått</small><strong>{hours(data.reference_minutes)}</strong></div>
      <div><small>Chaufförer med registrerad tid</small><strong>{reported.length} av {data.people.length}</strong></div>
      <div><small>Chaufförer över veckomåttet</small><strong>{above.length}</strong></div>
    </div>
    <p className={styles.note}>Registrerad arbetstid måndag–söndag. Inskickade och godkända rapporter ingår. Differensen visar avvikelsen mot 40 timmar. Avtalsövertid följs upp i avsnittet nedan.</p>
    {pending > 0 && <p className={styles.note}>{pending} inskickade rapporter väntar på godkännande.</p>}
    {data.unmatched_reports > 0 && <p className={styles.warning}>{data.unmatched_reports} TransPA-rapporter saknar koppling till chaufförsregistret och ingår inte i personernas summor.</p>}
    <div className="table-wrap"><table className="data-table">
      <thead><tr><th>Chaufför</th><th>Registrerad arbetstid</th><th>Mot {hours(data.reference_minutes)}</th><th>Status</th></tr></thead>
      <tbody>{data.people.map(person => <tr key={person.person_id}>
        <th scope="row">{person.days.length ? <details>
          <summary>{person.name ?? 'Chaufför'}{!person.active && ' · Inaktiv'}</summary>
          <ul className={styles.entries}>{person.days.map(day => <li key={day.date}>
            {weekday.format(new Date(day.date))} · {hours(day.minutes)}{day.pending_reports > 0 && ' · Väntar delvis eller helt på godkännande'}
          </li>)}</ul>
        </details> : person.name ?? 'Chaufför'}</th>
        <td>{person.minutes === null ? '—' : hours(person.minutes)}</td>
        <td>{person.difference_minutes === null ? '—' : <strong>{person.difference_minutes > 0 && '+'}{hours(person.difference_minutes)}</strong>}</td>
        <td><span className={styles.status} data-tone={(person.difference_minutes ?? 0) > 0 ? 'amber' : 'neutral'}>{
          person.minutes === null ? 'Underlag saknas' : person.pending_reports > 0 ? 'Väntar på godkännande' : 'Godkänd tid'
        }</span></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}
