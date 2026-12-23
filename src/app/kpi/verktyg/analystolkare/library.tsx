'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import type { LabAnalysis } from '@/lib/hub/lab-analysis';
import type { ComparisonSample } from './lab-report-pdf';
import ExtendedAnalysis from './extended-analysis';
import AnalysisReader, { downloadLabReport, savedLabReport } from './analysis-reader';

export type LibraryEntry = {
  id: string;
  sample_date: string;
  origin: string;
  lot: string;
  report_ref: string;
  material: string;
  filename: string;
  parameters: string;
};

const route = '/kpi/verktyg/analystolkare';

export default function LabLibrary({ tenant, entries, children }: { tenant: string; entries: LibraryEntry[]; children?: ReactNode }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<(ComparisonSample & { original: Blob | string })[]>([]);
  const [project, setProject] = useState('');
  const [exporting, setExporting] = useState(false);

  function include(sample: ComparisonSample & { original: Blob | string }) {
    setSelected(current => [...current.filter(item => item.ref !== sample.ref), sample]);
  }

  async function exportComparison() {
    setError('');
    setExporting(true);
    try {
      const { makeComparisonPdf, appendLabOriginals } = await import('./lab-report-pdf');
      const reportPdf = await makeComparisonPdf(selected, project.trim());
      const bytes = await appendLabOriginals(reportPdf, selected.map(sample => ({ ref: sample.ref, source: sample.original })));
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Elleholms-samlad-analysrapport.pdf';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Sammanställningen kunde inte hämtas.');
    } finally {
      setExporting(false);
    }
  }

  async function save(file: File, data: LabAnalysis, multi: boolean) {
    if (!data.date) throw new Error('Provdatum kunde inte läsas ur PDF-filen.');
    const db = createClient();
    const parameters = savedLabReport(data);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
    const hash = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
    const { data: existing, error: existingError } = await db.from('hub_fill_analyses')
      .select('id').eq('tenant_id', tenant).is('site_id', null)
      .eq('report_ref', data.sample).eq('parameters', parameters).limit(1);
    if (existingError) throw new Error('Analysbiblioteket kunde inte kontrolleras.');
    if (existing.length) return;

    const id = crypto.randomUUID();
    const path = tenant + '/general/' + id + '.pdf';
    const bucket = db.storage.from('fill-analyses');
    const { error: uploadError } = await bucket.upload(path, file, { contentType: 'application/pdf', upsert: false });
    if (uploadError) throw new Error('Originalfilen kunde inte sparas.');
    const { error: saveError } = await db.from('hub_fill_analyses').insert({
      id, tenant_id: tenant, storage_path: path, source_sha256: multi ? null : hash, filename: file.name.slice(0, 255),
      origin: data.location.slice(0, 500) || 'Ursprung saknas i analysrapporten',
      sample_date: data.date, report_ref: data.sample, material: data.matrix,
      lot: data.marked, lab: data.lab ?? 'Okänt laboratorium', accredited: false, sampler: '', method: '',
      parameters, result: 'unreviewed', consultation_ref: '', notes: (data.dateKind === 'arrival' ? 'Ankomstdatum, ej provtagningsdatum. ' : '') + (multi ? 'Originalfilens SHA-256: ' + hash : ''),
    });
    if (saveError) {
      await bucket.remove([path]);
      if (saveError.code === '23505') { router.refresh(); return; }
      throw new Error('Analysen kunde inte registreras i biblioteket.');
    }
    router.refresh();
  }

  return <>
    <p>Släpp en eller flera PDF:er här. Eurofins (ett prov per PDF) kan även mejlas till <a href="mailto:humlaimport@gmail.com?subject=Analystolkare">humlaimport@gmail.com</a> med ämnet <strong>Analystolkare</strong>.</p>
    <AnalysisReader endpoint={route + '/tolka'} save={save} onImported={(data, original) => include({
      ref: data.sample, date: data.date, material: data.matrix, label: data.marked, report: savedLabReport(data), original,
    })}/>
    <ExtendedAnalysis/>
    <section aria-label="Samlad analysrapport" style={{ margin: '1rem 0', display: 'grid', gap: '0.5rem' }}>
      <h2>Samlad analysrapport</h2>
      <p>Välj minst två prov. Originalrapporterna bifogas sist i PDF:en.</p>
      <label>Projekt eller plats <input value={project} onChange={event => setProject(event.target.value)} maxLength={120}/></label>
      {!!selected.length && <ul>{selected.map(sample => <li key={sample.ref}>
        {sample.label && sample.label + ' · '}{sample.ref}{' '}
        <button type="button" className="secondary" onClick={() => setSelected(current => current.filter(item => item.ref !== sample.ref))}>Ta bort</button>
      </li>)}</ul>}
      <div><button type="button" disabled={selected.length < 2 || exporting} onClick={() => void exportComparison()}>
        {exporting ? 'Skapar rapport…' : 'Hämta samlad PDF (' + selected.length + ' prov)'}
      </button></div>
    </section>
    {error && <p role="alert">{error}</p>}
    <details>
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Analysbibliotek</summary>
      <div style={{ marginTop: '0.75rem' }}>
    {entries.length ? <div style={{ overflowX: 'auto' }}>
      <table>
        <thead><tr><th>Välj prov</th><th>Datum (prov/ankomst)</th><th>Provnummer och material</th><th>Ursprung</th><th>Haltklassning</th><th>Dokument</th></tr></thead>
        <tbody>{entries.map(entry => <tr key={entry.id}>
          <td><input type="checkbox" aria-label={'Välj prov ' + entry.report_ref} checked={selected.some(item => item.ref === entry.report_ref && item.report === entry.parameters)} onChange={event => {
            if (event.target.checked) include({ ref: entry.report_ref, date: entry.sample_date, material: entry.material, label: entry.lot, report: entry.parameters, original: route + '/original/' + entry.id });
            else setSelected(current => current.filter(item => item.ref !== entry.report_ref));
          }}/></td>
          <td>{entry.sample_date}</td>
          <td><strong>{entry.report_ref}</strong><br/>{entry.material}</td>
          <td>{entry.origin}</td>
          <td><strong>{entry.parameters.match(/^Haltklassning: ([^\r\n]+)/)?.[1] ?? '–'}</strong></td>
          <td>
            <a href={route + '/original/' + entry.id} target="_blank" rel="noopener noreferrer" aria-label={'Öppna originalfilen ' + entry.filename}>Original</a>{' '}
            <button type="button" className="secondary" onClick={() => {
              setError('');
              void downloadLabReport(entry.parameters, entry.report_ref, route + '/original/' + entry.id, { origin: entry.origin, lot: entry.lot }).catch(failure => setError(failure instanceof Error ? failure.message : 'Rapporten kunde inte hämtas.'));
            }}>Klassningsrapport</button>
          </td>
        </tr>)}</tbody>
      </table>
    </div> : <p>Inga analyser på den här sidan.</p>}
        {children}
      </div>
    </details>
  </>;
}
