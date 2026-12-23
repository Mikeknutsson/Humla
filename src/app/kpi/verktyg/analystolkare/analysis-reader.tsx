'use client';

import { useId, useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { labBadge, labCells, labColumns, labLimitNote, labSources, savedLabReport, labSummary, type LabAnalysis } from '@/lib/hub/lab-analysis';

export { savedLabReport };

export async function downloadLabReport(report: string, name: string, original: Blob | string, context?: { origin?: string; lot?: string }) {
  const { makeLabReportPdf, appendLabOriginals } = await import('./lab-report-pdf');
  const reportPdf = await makeLabReportPdf(report, name, context);
  const bytes = await appendLabOriginals(reportPdf, [{ ref: name, source: original }]);
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Humla-analys-' + name.replace(/[^\w-]/g, '_') + '.pdf';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AnalysisReader({ endpoint, save, onImported }: {
  endpoint: string;
  save: (file: File, data: LabAnalysis) => Promise<void>;
  onImported: (data: LabAnalysis, file: File) => void;
}) {
  const inputId = useId();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(false);
  const [analysis, setAnalysis] = useState<LabAnalysis | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');

  async function process(files: File[], retry?: LabAnalysis) {
    if (running.current || !files.length) return;
    running.current = true;
    setBusy(true);
    setError('');
    setSaved(false);
    setFile(null);
    setAnalysis(null);
    const errors: string[] = [];
    let completed = 0;
    try {
      for (const [index, selected] of files.entries()) {
        setProgress('Tolkar ' + (index + 1) + ' av ' + files.length + ' · ' + selected.name);
        let result = retry;
        try {
          if (!result) {
            if (selected.size > 4 * 1024 * 1024) throw new Error('PDF-filen är större än 4 MB.');
            const body = new FormData();
            body.set('file', selected);
            const response = await fetch(endpoint, { method: 'POST', body });
            if (!response.ok) {
              const message = await response.json().catch(() => null);
              throw new Error(message?.error ?? 'Tolkningen kunde inte slutföras.');
            }
            result = await response.json() as LabAnalysis;
          }
          await save(selected, result);
          onImported(result, selected);
          completed++;
          setAnalysis(result);
          setFile(selected);
          setSaved(true);
        } catch (failure) {
          errors.push(selected.name + ' · ' + (failure instanceof Error ? failure.message : 'Analysen kunde inte sparas.'));
          if (files.length === 1 && result) {
            setAnalysis(result);
            setFile(selected);
          }
        }
      }
      setError(errors.join('\n'));
      setProgress(files.length > 1 ? completed + ' av ' + files.length + ' analyser klara.' : '');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const badge = analysis ? labBadge(analysis) : '';
  return <div style={{ margin: '1rem 0', display: 'grid', gap: '0.75rem' }}>
    <label htmlFor={inputId} onDragOver={event => { event.preventDefault(); setActive(true); }}
      onDragLeave={() => setActive(false)}
      onDrop={event => {
        event.preventDefault();
        setActive(false);
        const files = event.dataTransfer.files;
        void process(Array.from(files));
      }}
      style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem',
        border: '2px dashed #64748b', borderColor: active ? '#0284c7' : undefined,
        padding: '1rem', borderRadius: '0.75rem', cursor: busy ? 'wait' : 'pointer' }}>
      <UploadCloud aria-hidden />
      <strong>Släpp en eller flera Eurofins-PDF:er här</strong>
      <input id={inputId} type="file" accept="application/pdf,.pdf" multiple disabled={busy} onChange={event => {
        const picked = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        void process(picked);
      }}/>
    </label>
    {progress && <div role="status">{progress}</div>}
    {error && <div role="alert" style={{ whiteSpace: 'pre-line' }}>{error} {analysis && file && !saved &&
      <button type="button" className="secondary" onClick={() => void process([file], analysis)}>Försök spara igen</button>}</div>}
    {analysis && <div style={{ display: 'grid', gap: '0.5rem' }}>
      <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <strong style={{ background: badge === 'FA' ? '#991b1b' : badge === 'MRR' ? '#166534' : '#1e3a8a',
          color: '#fff', padding: '0.4rem 0.9rem', borderRadius: '0.5rem', fontSize: '1.4rem' }}>{badge}</strong>
        <span>{analysis.matrix} · {analysis.sample}{analysis.date && ' · ' + analysis.date}</span>
        {saved && <span>Sparad i analysbiblioteket</span>}
        <button type="button" className="secondary" disabled={!file} onClick={() => {
          if (file) void downloadLabReport(savedLabReport(analysis), analysis.sample, file, { origin: analysis.location, lot: analysis.marked }).catch(failure => setError(failure instanceof Error ? failure.message : 'Rapporten kunde inte hämtas.'));
        }}>Hämta PDF med original</button>
      </div>
      {labSummary(analysis).map(note => <div key={note}>{note}</div>)}
      <details>
        <summary>Alla parametrar ({analysis.rows.length})</summary>
        <div style={{ overflowX: 'auto' }}>
          <table><thead><tr>{labColumns.map(label => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{analysis.rows.map((row, i) => <tr key={i}>{labCells(row).map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody></table>
        </div>
        <p>{labLimitNote}</p>
        {labSources.map(source => <p key={source}>{source}</p>)}
      </details>
    </div>}
  </div>;
}
