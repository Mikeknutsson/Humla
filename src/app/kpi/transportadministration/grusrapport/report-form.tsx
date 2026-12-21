'use client';

import {useState,type FormEvent} from 'react';
import {FileDown, Search} from 'lucide-react';
import {downloadReceiptBundle} from '@/lib/hub/waste-report/lookup';
import {formatTonnes} from '@/lib/hub/waste-report/report';
import {
  buildGravelReport, gravelApiPath, prepareGravelDeliveries, type GravelSource, type Weighing,
} from '@/lib/hub/gravel-report/report';
import styles from '../transportdokument/workspace.module.css';
import layout from '../avfallsrapport/report-form.module.css';

type Lookup = {project:GravelSource; from:string; to:string; params:URLSearchParams};

async function loadAttachments({project,params}: Lookup) {
  const {PDFDocument} = await import('pdf-lib');
  const files = new Map<string,File>();
  const archives = new Map<string,Awaited<ReturnType<typeof PDFDocument.load>>>();
  const attachments = new Map<Weighing,File>();
  for (const row of project.weighings) {
    const ref = row.archive ? `${row.archive.libraryId}/${row.archive.page}` : row.documentId;
    if (!ref) continue;
    const fileKey = row.archive ? ref : row.receiptKey || ref;
    let file = files.get(fileKey);
    if (!file && row.archive) {
      const {bundle,libraryId,page} = row.archive;
      let original = archives.get(libraryId);
      if (!original) {
        const {bytes,pages} = await downloadReceiptBundle(project.number,{...bundle,libraryId});
        original = await PDFDocument.load(bytes);
        if (original.getPageCount() !== pages) throw new Error('Det arkiverade kvittounderlaget är ofullständigt.');
        archives.set(libraryId,original);
      }
      const receipt = await PDFDocument.create();
      const [copy] = await receipt.copyPages(original,[page]);
      receipt.addPage(copy);
      file = new File([new Uint8Array(await receipt.save())],`Vågsedel_${row.reference}.pdf`,{type:'application/pdf'});
    }
    if (!file) {
      const options = new URLSearchParams(params);
      options.set('kvitto',ref);
      const response = await fetch(`${gravelApiPath}?${options}`,{cache:'no-store'});
      if (!response.ok) throw new Error(`Kvitto ${row.reference} kunde inte hämtas.`);
      const blob = await response.blob();
      file = new File([blob],`Vågsedel_${row.reference}`,{type:blob.type});
    }
    files.set(fileKey,file);
    attachments.set(row,file);
  }
  return attachments;
}

export function GravelReportForm({today,profileName,initialNumber='',initialFrom='',initialTo=''}: {today:string;profileName:string;initialNumber?:string;initialFrom?:string;initialTo?:string}) {
  const [number,setNumber] = useState(initialNumber);
  const [from,setFrom] = useState(initialFrom);
  const [to,setTo] = useState(initialTo);
  const [lookup,setLookup] = useState<Lookup>();
  const [busy,setBusy] = useState<'lookup'|'pdf'>();
  const [error,setError] = useState('');
  const [saved,setSaved] = useState(false);
  const result = lookup && prepareGravelDeliveries(lookup.project);

  function clearResult() {
    setLookup(undefined);
    setError('');
    setSaved(false);
  }

  async function search(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearResult();
    setBusy('lookup');
    const params = new URLSearchParams({projekt:number.trim(),fran:from,till:to});
    try {
      const response = await fetch(`${gravelApiPath}?${params}`,{cache:'no-store'});
      const data = await response.json() as GravelSource & {error?:string};
      if (!response.ok) throw new Error(data.error ?? 'Leveranserna kunde inte hämtas.');
      setLookup({project:data,from,to,params});
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Leveranserna kunde inte hämtas.');
    } finally {setBusy(undefined);}
  }

  async function download() {
    if (!lookup) return;
    setError('');
    setSaved(false);
    setBusy('pdf');
    try {
      const [{renderWasteReport},attachments] = await Promise.all([
        import('@/lib/hub/waste-report/pdf'),loadAttachments(lookup),
      ]);
      const report = buildGravelReport(lookup.project,today,profileName,lookup.from,lookup.to,attachments);
      const bytes = await renderWasteReport(report,null,'gravel');
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/pdf'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = `Leveransrapport_grus_${lookup.project.number.replace(/[^\w-]/g,'-')}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url),30_000);
      setSaved(true);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'PDF-filen kunde inte skapas.');
    } finally {setBusy(undefined);}
  }

  return <div className="content"><div className={styles.form}>
    <section className={`panel ${styles.first}`}>
      <h2>Hämta leveranser</h2>
      <form className={layout.lookup} onSubmit={search}>
        <label>Projektnummer<input required value={number} maxLength={35} disabled={!!busy}
          onChange={event => {setNumber(event.target.value);clearResult();}}/></label>
        <label>Från datum<input type="date" value={from} max={to || undefined} disabled={!!busy}
          onChange={event => {setFrom(event.target.value);clearResult();}}/></label>
        <label>Till datum<input type="date" value={to} min={from || undefined} disabled={!!busy}
          onChange={event => {setTo(event.target.value);clearResult();}}/></label>
        <button type="submit" className="primary" disabled={!!busy}><Search size={16}/>{busy==='lookup'?'Hämtar…':'Hämta leveranser'}</button>
      </form>
      <p>Tomma datumfält söker i hela projektet.</p>
      {error && <p className={layout.error} role="alert">{error}</p>}
      {saved && <p role="status">Leveransrapporten har laddats ned.</p>}
    </section>
    {lookup && result && <section className="panel">
      <h2>{lookup.project.number} – {lookup.project.name}</h2>
      {result.rows.length ? <>
        <p><strong>{formatTonnes(result.total)} ton</strong> från {result.rows.length} leveransposter.</p>
        <div className="table-wrap"><table>
          <thead><tr><th>Datum</th><th>Material</th><th>Mängd (ton)</th><th>Order</th><th>Underlag</th></tr></thead>
          <tbody>{result.rows.map((row,index) => <tr key={index}>
            <td>{row.date}</td><td>{row.material}</td><td>{formatTonnes(row.grams)}</td><td>{row.order ?? '–'}</td><td>{row.evidence}</td>
          </tr>)}</tbody>
        </table></div>
        <button type="button" className={`primary ${styles.fit}`} disabled={!!busy} onClick={() => void download()}>
          <FileDown size={16}/>{busy==='pdf'?'Skapar PDF…':'Ladda ned PDF med underlag'}
        </button>
      </> : <p>{result.registered.length ? 'Det finns registrerade mängder. Kopplade kvitton eller fakturerade materialrader saknas för perioden.'
        : 'Inga leveranser av grusmaterial med tillgängligt underlag för den valda perioden.'}</p>}
      {!!result.registered.length && <>
        <h3>Registrerat i Workify, för avstämning</h3>
        <p><strong>{formatTonnes(result.registeredTotal)} ton</strong> på {result.registered.length} orderrader som behöver stämmas av mot kvitton och fakturor.</p>
        <div className="table-wrap"><table>
          <thead><tr><th>Datum</th><th>Material</th><th>Mängd (ton)</th><th>Order</th><th>Status</th></tr></thead>
          <tbody>{result.registered.map((row,index) => <tr key={index}>
            <td>{row.date}</td><td>{row.material}</td><td>{formatTonnes(row.grams)}</td><td>{row.order ?? '–'}</td>
            <td>{row.status === 'readyforinvoicing' ? 'Klar för fakturering' : 'Rapporterad'}</td>
          </tr>)}</tbody>
        </table></div>
      </>}
      {result.warnings.map(warning => <p key={warning} role="status">{warning}</p>)}
    </section>}
  </div></div>;
}
