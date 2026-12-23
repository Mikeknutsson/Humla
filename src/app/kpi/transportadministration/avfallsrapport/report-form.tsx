'use client';

import {useRef, useState, type FormEvent} from 'react';
import {Download, FileDown, Plus, Search, Trash2} from 'lucide-react';
import {downloadWasteReceipts, projectNumberPattern, wasteLookupPath, type WasteProject} from '@/lib/hub/waste-report/lookup';
import {wasteChoices} from '@/lib/hub/transport-document/waste-options';
import {
  blankReport, blankRow, buildWasteReport, formatKg, weightGrams, type ReportFields, type WasteRow,
} from '@/lib/hub/waste-report/report';
import {SearchField} from '../transportdokument/search-field';
import styles from '../transportdokument/workspace.module.css';
import layout from './report-form.module.css';

type InputRow = WasteRow & {id: number};
type TextField = {
  key: Exclude<keyof ReportFields,'note'>;
  label: string;
  type?: 'date';
  max?: number;
  required?: boolean;
};

const projectFields: TextField[] = [
  {key:'projectNumber',label:'Projektnummer',max:35,required:true},
  {key:'projectName',label:'Projektnamn',max:110,required:true},
  {key:'customer',label:'Beställare',max:100},
  {key:'address',label:'Arbetsplats',max:125},
  {key:'author',label:'Upprättad av',max:90,required:true},
  {key:'date',label:'Rapportdatum',type:'date',required:true},
  {key:'version',label:'Version',max:12,required:true},
  {key:'carrier',label:'Transportör',max:100,required:true},
  {key:'organisation',label:'Organisationsnummer',max:25},
];

function downloadPdf(bytes: Uint8Array, filename: string) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/pdf'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url),30_000);
}

export function WasteReportForm({today,profileName}: {today: string; profileName: string}) {
  const [fields,setFields] = useState(() => blankReport(today,profileName));
  const [rows,setRows] = useState<InputRow[]>(() => [{...blankRow(),id:1}]);
  const nextId = useRef(2);
  const [busy,setBusy] = useState(false);
  const [projectQuery,setProjectQuery] = useState('');
  const [matches,setMatches] = useState<{project_number:string;project_name:string}[]>([]);
  const [searching,setSearching] = useState(false);
  const [project,setProject] = useState<WasteProject>();
  const [lookupError,setLookupError] = useState('');
  const [editing,setEditing] = useState(false);
  const [message,setMessage] = useState<{error:boolean; text:string}>();
  const total = rows.reduce((sum,row) => sum+(weightGrams(row.weight) ?? 0),0);

  function updateRow(id: number, patch: Partial<WasteRow>) {
    setRows(current => current.map(row => row.id === id ? {...row,...patch} : row));
  }

  function addRow() {
    const id = nextId.current++;
    setRows(current => [...current,{...blankRow(),date:current.at(-1)?.date ?? '',id}]);
  }

  function applyProject(data: WasteProject) {
    const next = {...blankReport(today,profileName),...data.fields};
    next.author ||= profileName;
    const items = data.rows.length ? data.rows : [blankRow()];
    setFields(next);
    setRows(items.map(row => ({...row,id:nextId.current++})));
    setProject(data);
    setEditing(false);
    setMatches([]);
    setProjectQuery(data.fields.projectNumber);
  }

  async function lookup(query: string, selected = false) {
    const term = query.trim();
    if (!term) return;
    setSearching(true);
    setLookupError('');
    setMessage(undefined);
    setMatches([]);
    setProject(undefined);
    setEditing(false);
    try {
      if (projectNumberPattern.test(term)) {
        const response = await fetch(`${wasteLookupPath}?${new URLSearchParams({projekt:term})}`,{cache:'no-store'});
        const data = await response.json() as WasteProject & {error?:string};
        if (response.ok) {
          applyProject(data);
          return;
        }
        if (response.status !== 404 || selected) throw new Error(data.error ?? 'Projektet kunde inte hämtas.');
      }
      if (term.length < 2) throw new Error('Ange minst två tecken för att söka på namn.');
      const response = await fetch(`${wasteLookupPath}?${new URLSearchParams({sok:term})}`,{cache:'no-store'});
      const data = await response.json() as {matches?:typeof matches;error?:string};
      if (!response.ok) throw new Error(data.error ?? 'Projektsökningen kunde inte genomföras.');
      if (!data.matches?.length) throw new Error('Inga matchande projekt hittades.');
      setMatches(data.matches);
    } catch (error) {
      setLookupError(error instanceof Error ? error.message : 'Projektet kunde inte hämtas.');
    } finally {
      setSearching(false);
    }
  }

  function startManual() {
    setProject(undefined);
    setFields(blankReport(today,profileName));
    setRows([{...blankRow(),id:nextId.current++}]);
    setMessage(undefined);
    setEditing(true);
  }

  async function generate(template = false) {
    setBusy(true);
    setMessage(undefined);
    try {
      const archive = !template && project?.receipts ? project : null;
      if (archive?.receipts?.preliminary) {
        const original = await downloadWasteReceipts(archive);
        if (!original) throw new Error('Den preliminära rapporten kunde inte hämtas.');
        const number = archive.fields.projectNumber.replace(/[^\p{L}\p{N}_-]+/gu,'-');
        downloadPdf(original.bytes,`Avfallsrapport_${number}_preliminar.pdf`);
        setMessage({error:false,text:'Den preliminära rapporten med kvitton har laddats ned.'});
        return;
      }
      const report = template ? null : buildWasteReport(fields,rows,archive?.rows);
      const [{renderWasteReport},receipts] = await Promise.all([
        import('@/lib/hub/waste-report/pdf'),
        archive ? downloadWasteReceipts(archive) : null,
      ]);
      const fileNumber = report?.fields.projectNumber.replace(/[^\p{L}\p{N}_-]+/gu,'-');
      downloadPdf(await renderWasteReport(report,receipts),fileNumber ? `Avfallsrapport_${fileNumber}.pdf` : 'Mall_Avfallsrapport_Elleholms.pdf');
      setMessage({error:false,text:template ? 'Den tomma PDF-mallen har laddats ned.' : 'Avfallsrapporten har laddats ned.'});
    } catch (error) {
      setMessage({error:true,text:error instanceof Error ? error.message : 'PDF-filen kunde inte skapas.'});
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void generate();
  }

  const locked = busy || searching;
  const complete = project && project.rows.length > 0 && project.missing === 0;
  const preliminary = project?.receipts?.preliminary === true;
  const canDownload = preliminary || (complete && Boolean(fields.author));
  const projectTotal = project?.rows.reduce((sum,row) => sum+(weightGrams(row.weight) ?? 0),0) ?? 0;
  const status = message && <p className={message.error ? layout.error : undefined} role={message.error ? 'alert' : 'status'}>{message.text}</p>;

  return <div className="content">
    <div className={styles.form}>
      <section className={`panel ${styles.first}`}>
        <div className={layout.heading}>
          <div>
            <h2>Hämta avfallsrapport</h2>
            <p>Sök på projektnamn eller projektnummer.</p>
          </div>
          <button type="button" className="secondary" disabled={locked} onClick={() => void generate(true)}>
            <Download size={16}/>Hämta tom PDF-mall
          </button>
        </div>
        <form className={layout.lookup} onSubmit={(event: FormEvent<HTMLFormElement>) => {event.preventDefault(); void lookup(projectQuery);}} aria-busy={searching}>
          <label>Projektnamn eller projektnummer
            <input required disabled={locked} maxLength={110} value={projectQuery}
              onChange={event => {setProjectQuery(event.target.value); setMatches([]); setLookupError('');}}/>
          </label>
          <button type="submit" className="primary" disabled={locked}><Search size={16}/>{searching ? 'Hämtar projekt…' : 'Hämta avfallsrapport'}</button>
        </form>
        {!!matches.length && <div className={layout.result}>
          <h3>Välj projekt</h3>
          <ul>{matches.map(match => <li key={match.project_number}>
            <button type="button" className="secondary" disabled={locked} onClick={() => void lookup(match.project_number,true)}>
              {match.project_number} – {match.project_name}
            </button>
          </li>)}</ul>
          {matches.length === 25 && <p>Visar upp till 25 träffar. Sök mer exakt för att begränsa listan.</p>}
        </div>}
        {lookupError && <p role="alert" className={layout.error}>{lookupError}</p>}
        {project && <div className={layout.result}>
          <h3>{project.fields.projectNumber} – {project.fields.projectName}</h3>
          {project.source === 'archive'
            ? <p>{project.rows.length} avfallsposter · {formatKg(projectTotal)} kg enligt rapportunderlaget från Rivningar.</p>
            : <p>{project.rows.length ? `${project.rows.length} projektkopplade vägningar hittades. ${project.missing ? `${project.missing} vägningar behöver kompletteras med avfallskod eller mottagningsuppgift.` : 'Kontrollera att alla mottagningsunderlag för projektet finns med.'}` : 'Projektet finns i Humla, men det saknas verifierade våg- eller mottagningsunderlag kopplade till projektnumret.'}</p>}
          {preliminary && <p><strong>Preliminär rapport.</strong> {project.fields.note}</p>}
          {project.receipts
            ? <p>{project.receipts.count} originalkvitton ingår i PDF:en.</p>
            : project.rows.length > 0 && <p>Originalkvitton finns inte bifogade i Humla för det här projektet.</p>}
          <div className={layout.buttons}>
            {canDownload && !editing && <button type="button" className="primary" disabled={locked} onClick={() => void generate()}>
              <FileDown size={16}/>{preliminary ? 'Ladda ned preliminär PDF med kvitton' : project.receipts ? 'Skapa PDF med kvitton' : 'Skapa PDF'}
            </button>}
            {project.originalUrl && !preliminary && <a className="secondary" href={project.originalUrl} target="_blank" rel="noreferrer">
              <FileDown size={16}/>Öppna tidigare rapport med originalbilagor
            </a>}
            {!editing && !preliminary && <button type="button" className="secondary" disabled={locked} onClick={() => setEditing(true)}>
              {complete ? 'Granska och redigera' : 'Komplettera underlaget'}
            </button>}
          </div>
        </div>}
        {!project && !editing && <button type="button" className={`secondary ${styles.fit}`} disabled={locked} onClick={startManual}>Fyll i manuellt</button>}
        {!editing && status}
      </section>
    </div>
    {editing && <form className={styles.form} onSubmit={submit} aria-busy={locked}>
      <section className="panel">
        <h2>Projektuppgifter</h2>
        <fieldset className={`${styles.grid} ${layout.plain}`} disabled={locked} aria-label="Projektuppgifter">
          {projectFields.map(({key,label,type,max,required}) => <label key={key}>{label}
            <input type={type ?? 'text'} maxLength={max} required={required} readOnly={key === 'projectNumber' && Boolean(project)} value={fields[key]}
              onChange={event => setFields(current => ({...current,[key]:event.target.value}))}/>
          </label>)}
          <label className={layout.full}>Kontrollnotering (valfritt)
            <textarea maxLength={850} rows={2} placeholder="Till exempel en förklaring av en avvikelse mot faktura"
              value={fields.note} onChange={event => setFields(current => ({...current,note:event.target.value}))}/>
          </label>
        </fieldset>
      </section>

      <section className="panel">
        <div className={layout.heading}>
          <div>
            <h2>Transport- och mottagningsunderlag</h2>
            <p>Lägg till en rad per avfallspost och ange den invägda nettovikten i kg.</p>
          </div>
          <strong aria-live="polite">{formatKg(total)} kg totalt</strong>
        </div>
        {rows.map((row,index) => <fieldset key={row.id} className={styles.fieldset} disabled={locked}>
          <legend>Rad {index+1}</legend>
          <div className={styles.grid}>
            <label>Underlagsdatum
              <input type="date" required max={fields.date || undefined} value={row.date}
                onChange={event => updateRow(row.id,{date:event.target.value})}/>
            </label>
            <SearchField label="Avfallskod" value={row.code} choices={wasteChoices(row.date || fields.date || today)} required
              onSelect={choice => updateRow(row.id,{code:choice.value,fraction:row.fraction || choice.name})}/>
            <label>Avfallsfraktion
              <input required maxLength={140} value={row.fraction} onChange={event => updateRow(row.id,{fraction:event.target.value})}/>
            </label>
            <label>Invägd nettovikt (kg)
              <input required inputMode="decimal" maxLength={20} value={row.weight}
                onChange={event => updateRow(row.id,{weight:event.target.value})}/>
            </label>
            <label>Mottagningsanläggning
              <input required maxLength={120} value={row.receiver} onChange={event => updateRow(row.id,{receiver:event.target.value})}/>
            </label>
            <label>Registreringsnummer (valfritt)
              <input maxLength={20} value={row.registration} onChange={event => updateRow(row.id,{registration:event.target.value})}/>
            </label>
            <label>Våg- eller följesedelsnummer
              <input required maxLength={65} value={row.reference} onChange={event => updateRow(row.id,{reference:event.target.value})}/>
            </label>
            <label>Bilaga (PDF, JPG eller PNG)
              <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={event => updateRow(row.id,{attachment:event.target.files?.[0] ?? null})}/>
            </label>
          </div>
          <button type="button" className="secondary" disabled={rows.length === 1}
            onClick={() => setRows(current => current.filter(item => item.id !== row.id))}
            aria-label={`Ta bort rad ${index+1}`}><Trash2 size={16}/>Ta bort rad</button>
        </fieldset>)}
        <button type="button" className={`secondary ${styles.fit}`} disabled={locked} onClick={addRow}><Plus size={16}/>Lägg till rad</button>
      </section>

      <div className={styles.actions}>
        <button type="submit" className="primary" disabled={locked}><FileDown size={16}/>{busy ? 'Skapar PDF…' : 'Skapa avfallsrapport som PDF'}</button>
        {status}
      </div>
    </form>}
  </div>;
}
