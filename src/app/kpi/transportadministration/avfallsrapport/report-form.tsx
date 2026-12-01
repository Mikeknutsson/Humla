'use client';

import {useRef, useState, type FormEvent} from 'react';
import {Download, FileDown, Plus, Trash2} from 'lucide-react';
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
  const [message,setMessage] = useState<{error:boolean; text:string}>();
  const total = rows.reduce((sum,row) => sum+(weightGrams(row.weight) ?? 0),0);

  function updateRow(id: number, patch: Partial<WasteRow>) {
    setRows(current => current.map(row => row.id === id ? {...row,...patch} : row));
  }

  function addRow() {
    const id = nextId.current++;
    setRows(current => [...current,{...blankRow(),date:current.at(-1)?.date ?? '',id}]);
  }

  async function generate(template = false) {
    setBusy(true);
    setMessage(undefined);
    try {
      const report = template ? null : buildWasteReport(fields,rows);
      const {renderWasteReport} = await import('@/lib/hub/waste-report/pdf');
      const project = report?.fields.projectNumber.replace(/[^\p{L}\p{N}_-]+/gu,'-');
      downloadPdf(await renderWasteReport(report),project ? `Avfallsrapport_${project}.pdf` : 'Mall_Avfallsrapport_Elleholms.pdf');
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

  return <div className="content">
    <form className={styles.form} onSubmit={submit} aria-busy={busy}>
      <section className={`panel ${styles.first}`}>
        <div className={layout.heading}>
          <div>
            <h2>Projektuppgifter</h2>
            <p>Skapa en PDF för beställaren med nettovikter, mottagningsuppgifter och bilagor.</p>
          </div>
          <button type="button" className="secondary" disabled={busy} onClick={() => void generate(true)}>
            <Download size={16}/>Hämta tom PDF-mall
          </button>
        </div>
        <fieldset className={`${styles.grid} ${layout.plain}`} disabled={busy} aria-label="Projektuppgifter">
          {projectFields.map(({key,label,type,max,required}) => <label key={key}>{label}
            <input type={type ?? 'text'} maxLength={max} required={required} value={fields[key]}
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
        {rows.map((row,index) => <fieldset key={row.id} className={styles.fieldset} disabled={busy}>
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
        <button type="button" className={`secondary ${styles.fit}`} disabled={busy} onClick={addRow}><Plus size={16}/>Lägg till rad</button>
      </section>

      <div className={styles.actions}>
        <button type="submit" className="primary" disabled={busy}><FileDown size={16}/>{busy ? 'Skapar PDF…' : 'Skapa avfallsrapport som PDF'}</button>
        {message && <p className={message.error ? layout.error : undefined} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      </div>
    </form>
  </div>;
}
