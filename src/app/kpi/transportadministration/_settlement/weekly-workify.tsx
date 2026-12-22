'use client';

import {Fragment, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, Pencil} from 'lucide-react';
import PdfRowButton from './pdf-row-button';
import {saveWeeklyReview} from './weekly-actions';
import {reviewStatus, sourceLabels, weekFor, type Partner, type ReviewState, type WeeklyReport, type WeeklyRow} from './weekly-types';
import styles from './weekly-workify.module.css';

const reviewLabels = {
 approved: 'Godkänd manuellt',
 automatic: 'Matchad automatiskt',
 changed: 'Underlag ändrat',
 progress: 'Pågår',
 remaining: 'Kvar att granska',
};
const money = new Intl.NumberFormat('sv-SE', {style: 'currency', currency: 'SEK'});
const compare = new Intl.Collator('sv-SE', {numeric: true, sensitivity: 'base'});
const columns = [
 ['day', 'Datum'],
 ['registration', 'Regnummer'],
 ['workify_order', 'Workify-order'],
 ['reference', 'Referens'],
 ['article_comment', 'Artikelkommentar'],
 ['workify_amount', 'Workify-belopp'],
 ['settled_amount', 'Avräknat enligt PDF'],
 ['source_status', 'Underlag'],
 ['review', 'Avcheckning'],
] as const;
type Column = typeof columns[number][0];
type View = 'all' | 'remaining' | 'done';
const weeksPerPage = 6;
const complete = (row: WeeklyRow) => ['approved', 'automatic'].includes(reviewStatus(row));
const numeric = (column: Column) => column === 'workify_amount' || column === 'settled_amount';

function columnValue(row: WeeklyRow, column: Column) {
 if (column === 'review') return reviewLabels[reviewStatus(row)];
 if (column === 'source_status') return sourceLabels[row.source_status];
 if (column === 'registration') return row.corrected_registration ?? row.registration;
 if (column === 'reference') return row.corrected_reference ?? row.reference;
 return row[column] ?? null;
}

function SourceValue({original, corrected}: {original: string | null; corrected: string | null}) {
 return <><strong>{corrected ?? original ?? '–'}</strong>
  {corrected && <small className={styles.detail}>Original {original || 'saknas'}</small>}
 </>;
}

function Editor({row, partner, close, saved}: {row: WeeklyRow; partner: Partner; close: () => void; saved: () => void}) {
 const [error, setError] = useState('');
 const [confirmed, setConfirmed] = useState(false);
 const difference=row.settled_amount==null||row.workify_amount==null?null:row.settled_amount-row.workify_amount;
 const [saving, start] = useTransition();
 return <form className={styles.editor} onSubmit={event => {
  event.preventDefault();
  const submitter = (event.nativeEvent as SubmitEvent).submitter;
  const form = new FormData(event.currentTarget, submitter);
  const state = form.get('state') as ReviewState | null;
  if (!state || saving) return;
  const note = String(form.get('note') ?? '').trim();
  if (state === 'reviewed' && (!confirmed || !note)) {
   setError('Skriv vad du har kontrollerat och bekräfta granskningen.');
   return;
  }
  setError('');
  start(async () => {
   const issue = await saveWeeklyReview({
    partner, id: row.id, fingerprint: row.fingerprint, revision: row.revision, day: row.day, state, note,
    registration: String(form.get('registration') ?? ''), reference: String(form.get('reference') ?? ''),
   });
   if (issue) setError(issue);
   else saved();
  });
 }}>
  <p><strong>{row.workify_order ? `Workify ${row.workify_order}` : row.reference ?? 'Avräkningsrad'}</strong> · {row.day} · {sourceLabels[row.source_status]}{difference!==null&&<> · Avräknat minus Workify {money.format(difference)}</>}</p>
  {row.changed_since_review&&<p role="status">Underlaget har ändrats. Granska den aktuella raden innan du godkänner igen.</p>}
  {row.changed_since_review&&row.note&&<p>Tidigare anteckning {row.note}</p>}
  <fieldset disabled={saving}>
  <div className={styles.editorFields}>
   <label>Korrigerat regnummer<input name="registration" placeholder={row.registration ?? 'ABC12D'} maxLength={12}
    defaultValue={row.corrected_registration ?? ''}/></label>
   <label>Korrigerad referens<input name="reference" placeholder={row.reference ?? 'Ange referens'} maxLength={100}
    defaultValue={row.corrected_reference ?? ''}/></label>
   <label>Anteckning<textarea name="note" rows={2} maxLength={1000} defaultValue={row.changed_since_review ? '' : row.note ?? ''}/></label>
  </div>
   <label><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/> Jag har kontrollerat den här raden och dess underlag</label>
  </fieldset>
  {error && <p className={styles.error} role="alert">{error}</p>}
  <div className={styles.editorButtons}>
   <button type="submit" className="secondary" name="state" value="in_progress" disabled={saving}>Spara som pågår</button>
   <button type="submit" className={styles.approve} name="state" value="reviewed" disabled={saving||!confirmed}><Check size={16}/> Godkänn granskningen</button>
   {complete(row) && <button type="submit" className="secondary" name="state" value="todo" disabled={saving}>Öppna igen</button>}
   <button type="button" className="secondary" onClick={close} disabled={saving}>Stäng</button>
   {saving && <span role="status">Sparar…</span>}
  </div>
 </form>;
}

export default function WeeklyWorkify({data, partner}: {data: WeeklyReport | null; partner: Partner}) {
 const router = useRouter();
 const [view, setView] = useState<View>('all');
 const [search, setSearch] = useState('');
 const [onlyChanged, setOnlyChanged] = useState(false);
 const [source, setSource] = useState<WeeklyRow['source_status'] | ''>('');
 const [column, setColumn] = useState<Column>('day');
 const [direction, setDirection] = useState<'ascending' | 'descending'>('descending');
 const [page, setPage] = useState(0);
 const [edit, setEdit] = useState('');
 const [feedback, setFeedback] = useState('');
 const [refreshing, refresh] = useTransition();

 if (!data) return <p role="alert">Veckokontrollen kunde inte hämtas. Ladda om sidan.</p>;
 if (!data.ready) return <p>Publicerat Workify-underlag krävs för att visa veckokontrollen.</p>;

 const query = search.trim().toLocaleLowerCase('sv-SE');
 const filtered = data.rows.filter(row => (!onlyChanged || row.changed_since_review) && (!source || row.source_status === source) &&
  (!query || [row.day, row.registration, row.corrected_registration, row.reference, row.corrected_reference,
   row.workify_order, row.invoice, row.article_comment].join(' ').toLocaleLowerCase('sv-SE').includes(query)));
 const checked = filtered.filter(complete).length;
 const visible = (row: WeeklyRow) => view === 'all' || (view === 'done' ? complete(row) : !complete(row));
 const grouped = new Map<string, {week: ReturnType<typeof weekFor>; rows: WeeklyRow[]}>();
 for (const row of filtered) {
  const week = weekFor(row.day);
  const existing = grouped.get(week.monday);
  if (existing) existing.rows.push(row);
  else grouped.set(week.monday, {week, rows: [row]});
 }
 const weekGroups = [...grouped.values()].filter(group => group.rows.some(visible))
  .sort((a, b) => column === 'day' && direction === 'ascending'
   ? a.week.monday.localeCompare(b.week.monday)
   : b.week.monday.localeCompare(a.week.monday));
 const currentPage = Math.min(page, Math.max(0, Math.ceil(weekGroups.length / weeksPerPage) - 1));

 function sortRows(a: WeeklyRow, b: WeeklyRow) {
  const first = columnValue(a, column);
  const second = columnValue(b, column);
  if (first === null || second === null) return Number(first === null) - Number(second === null);
  const result = typeof first === 'number' && typeof second === 'number'
   ? first - second : compare.compare(String(first), String(second));
  return (direction === 'ascending' ? result : -result) || compare.compare(a.id, b.id);
 }

 return <section className={`panel ${styles.panel}`} aria-labelledby="weekly-workify-title">
  <header className={styles.header}>
   <h2 id="weekly-workify-title">Workify vecka för vecka</h2>
   <p>En körning visas som avräknad först när den har verifierats mot en avräknings-PDF från Gmail.</p>
   {partner === 'bjorklunds-grus' && <p>Kontrollen följer CXS239 och andra fordon med tidigare matchad avräkning. Ordrar med status Fakturerad i Workify undantas.</p>}
   {partner === 'flexilast' && <p>Kontrollen gäller Workify-ordrar till Flexilast med timartiklar.</p>}
  </header>
  <div className={styles.totals} role="group" aria-label="Avcheckning">
   {([['all', 'Alla körningar', filtered.length], ['remaining', 'Kvar att granska', filtered.length - checked],
    ['done', 'Avcheckade', checked]] as const).map(([key, title, count]) =>
    <button type="button" key={key} data-view={key} aria-pressed={view === key} onClick={() => {setView(key); setPage(0);}}>
     <span>{title}</span><strong>{count}</strong>
    </button>)}
  </div>
  <div className={styles.filters}>
   <label>Sök körning<input type="search" value={search} placeholder="Regnummer, order eller referens"
    onChange={event => {setSearch(event.target.value); setPage(0);}}/></label>
   <label>Underlag<select value={source} onChange={event => {setSource(event.target.value as typeof source); setPage(0);}}>
    <option value="">Alla underlag</option>{Object.entries(sourceLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
   </select></label>
   <label><input type="checkbox" checked={onlyChanged} onChange={event=>{setOnlyChanged(event.target.checked);setView('all');setPage(0);}}/> Ändrat sedan granskning</label>
  </div>
  <p role="status" className={styles.feedback}>{refreshing ? 'Uppdaterar veckokontrollen…' : feedback}</p>
  {!weekGroups.length && <p className={styles.empty}>Inga körningar i urvalet.</p>}
  {weekGroups.slice(currentPage * weeksPerPage, (currentPage + 1) * weeksPerPage).map(({week, rows}, index) => {
   const done = rows.filter(complete).length;
   const verified = rows.filter(row => row.pdf_verified).length;
   const manual = rows.filter(row => reviewStatus(row) === 'approved').length;
   const pending = rows.length - done;
   return <details className={styles.week} key={week.monday} open={index === 0 || undefined} data-complete={!pending}>
    <summary className={styles.weekHeading}>
     <ChevronDown size={20} aria-hidden="true"/>
     <span><strong>{week.label}</strong><small>{week.monday} – {week.sunday}</small></span>
     <span className={styles.weekCounts}><b data-tone="approved">{done} avcheckade</b><b data-tone={pending ? 'remaining' : 'approved'}>{pending} kvar</b>
      <small>{verified} PDF-verifierade</small>{!!manual && <small>{manual} manuellt godkända</small>}</span>
     <progress max={rows.length} value={done} aria-label={`${week.label}: ${done} av ${rows.length} avcheckade`}/>
    </summary>
    <div className={styles.scroll}>
     <table className={styles.table}>
      <thead><tr>{columns.map(([key, title]) => {
       const Icon = column !== key ? ArrowUpDown : direction === 'ascending' ? ArrowUp : ArrowDown;
       return <th scope="col" key={key} aria-sort={column === key ? direction : undefined} data-number={numeric(key)}>
        <button type="button" onClick={() => {
         setDirection(column === key && direction === 'ascending' ? 'descending' : 'ascending');
         setColumn(key);
         if (key === 'day') setPage(0);
        }}>{title}<Icon size={14} aria-hidden="true"/></button>
       </th>;
      })}<th scope="col">Åtgärd</th></tr></thead>
      <tbody>{rows.filter(visible).sort(sortRows).map(row => {
       const status = reviewStatus(row);
       return <Fragment key={row.id}>
        <tr>
         <td className={styles.date}>{row.day}</td>
         <td><SourceValue original={row.registration} corrected={row.corrected_registration}/></td>
         <th scope="row">{row.workify_order ?? '–'}</th>
         <td><SourceValue original={row.reference} corrected={row.corrected_reference}/></td>
         <td className={styles.comment}>{row.article_comment || '–'}</td>
         <td className={styles.amount}>{row.workify_amount == null ? '–' : money.format(row.workify_amount)}</td>
         <td className={styles.amount}>{row.settled_amount == null ? '–' : money.format(row.settled_amount)}</td>
         <td><span className={styles.badge} data-tone={row.source_status}>{sourceLabels[row.source_status]}</span>
          {(row.invoice || row.coverage) && <small className={styles.detail}>{row.invoice || row.coverage}</small>}
          {row.pdf_verified && row.reference &&
           <PdfRowButton partner={partner} reference={row.reference} day={row.day} registration={row.registration}
            invoice={partner === 'stena' ? row.invoice?.match(/^(\d{5,16})\.pdf$/i)?.[1] : row.invoice}/>}</td>
         <td><span className={styles.badge} data-tone={status}>{reviewLabels[status]}</span>
          {row.note && <small className={styles.detail}>{row.note}</small>}</td>
         <td><button className={styles.edit} type="button" disabled={refreshing} aria-expanded={edit === row.id}
          onClick={() => {setEdit(edit === row.id ? '' : row.id); setFeedback('');}}><Pencil size={14} aria-hidden="true"/> Ändra</button></td>
        </tr>
        {edit === row.id && <tr><td className={styles.editorCell} colSpan={columns.length + 1}>
         <Editor key={row.revision + row.fingerprint} row={row} partner={partner} close={() => setEdit('')} saved={() => {
          setEdit(''); setFeedback('Granskningen sparades. PDF-statusen följer källunderlaget.'); refresh(() => router.refresh());
         }}/>
        </td></tr>}
       </Fragment>;
      })}</tbody>
     </table>
    </div>
   </details>;
  })}
  {weekGroups.length > weeksPerPage && <nav className={styles.pager} aria-label="Veckor">
   <button className="secondary" type="button" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Föregående</button>
   <span>Veckor {currentPage * weeksPerPage + 1}–{Math.min((currentPage + 1) * weeksPerPage, weekGroups.length)} av {weekGroups.length}</span>
   <button className="secondary" type="button" disabled={(currentPage + 1) * weeksPerPage >= weekGroups.length}
    onClick={() => setPage(currentPage + 1)}>Nästa</button>
  </nav>}
 </section>;
}
