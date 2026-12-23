'use client';

import { useId, useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { labBadge, labCells, labColumns, labLimitNote, labSources, labSummary, type LabAnalysis } from '@/lib/hub/lab-analysis';

export function savedLabReport(data: LabAnalysis) {
  return [
    'Haltklassning: ' + labBadge(data),
    'Prov: ' + data.sample + ' · ' + data.matrix + ' · ' + data.date,
    ...labSummary(data),
    '',
    labColumns.join(' | '),
    ...data.rows.map(row => labCells(row).join(' | ')),
    '',
    labLimitNote,
    ...labSources,
  ].join('\n');
}

export async function downloadLabReport(report: string, name: string) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const title = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([595, 842]);
  let y = 800;
  const draw = (line: string, heading = false) => {
    if (y < 42) {
      page = doc.addPage([595, 842]);
      y = 800;
    }
    page.drawText(line, { x: 32, y, size: heading ? 15 : 9, font: heading ? title : font });
    y -= heading ? 26 : 13;
  };
  draw('Elleholms Maskin AB  |  Analysrapport', true);
  const width = [148, 88, 42, 42, 42, 49, 49, 44, 25];
  const clean = (value: string) => value.normalize('NFC').replace(/≥/g, '>=').replace(/≤/g, '<=')
    .replace(/μ/g, 'µ').replace(/[^\u0020-\u007e\u00a0-\u00ff–—]/g, '?');
  function wrap(value: string, maxWidth: number, size: number) {
    const lines: string[] = [];
    let line = '';
    for (const word of value.split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (font.widthOfTextAtSize(next, size) > maxWidth && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    return [...lines, line];
  }
  function drawTableRow(cells: string[], header = false) {
    const wrapped = cells.map((cell, index) => wrap(clean(cell), width[index] - 4, 8));
    const height = Math.max(...wrapped.map(lines => lines.length)) * 11 + 4;
    if (y - height < 42) {
      page = doc.addPage([595, 842]);
      y = 800;
      if (!header) drawTableRow(labColumns, true);
    }
    let x = 32;
    wrapped.forEach((lines, index) => {
      lines.forEach((line, lineIndex) => page.drawText(line, { x, y: y - 11 * lineIndex, size: 8, font: header ? title : font }));
      x += width[index];
    });
    y -= height;
  }
  for (const input of report.split('\n')) {
    const cells = input.split(' | ');
    if (cells.length === labColumns.length) drawTableRow(cells, cells[0] === labColumns[0]);
    else for (const line of wrap(clean(input), 525, 9)) draw(line);
  }
  const bytes = await doc.save();
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Humla-analys-' + name.replace(/[^\w-]/g, '_') + '.pdf';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AnalysisReader({ endpoint, save }: {
  endpoint: string;
  save: (file: File, data: LabAnalysis) => Promise<void>;
}) {
  const inputId = useId();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(false);
  const [analysis, setAnalysis] = useState<LabAnalysis | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  async function process(selected: File, retry?: LabAnalysis) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    setSaved(false);
    setFile(selected);
    setAnalysis(retry ?? null);
    try {
      let result = retry;
      if (!result) {
        if (selected.size > 4 * 1024 * 1024) throw new Error('Automatisk tolkning tar PDF-filer på högst 4 MB.');
        const body = new FormData();
        body.set('file', selected);
        const response = await fetch(endpoint, { method: 'POST', body });
        if (!response.ok) {
          const message = await response.json().catch(() => null);
          throw new Error(message?.error ?? 'Tolkningen kunde inte slutföras.');
        }
        result = await response.json() as LabAnalysis;
        setAnalysis(result);
      }
      await save(selected, result);
      setSaved(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Analysen kunde inte sparas.');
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
        if (files.length === 1) void process(files[0]);
        else if (!running.current) setError('Släpp en rapport i taget.');
      }}
      style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem',
        border: '2px dashed #64748b', borderColor: active ? '#0284c7' : undefined,
        padding: '1rem', borderRadius: '0.75rem', cursor: busy ? 'wait' : 'pointer' }}>
      <UploadCloud aria-hidden />
      <strong>Släpp en Eurofins-PDF här eller välj fil</strong>
      <input id={inputId} type="file" accept="application/pdf,.pdf" disabled={busy} onChange={event => {
        const picked = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (picked) void process(picked);
      }}/>
    </label>
    {busy && <div role="status">{analysis ? 'Sparar i analysbiblioteket…' : 'Tolkar analysen…'}</div>}
    {error && <div role="alert">{error} {analysis && file && !saved &&
      <button type="button" className="secondary" onClick={() => void process(file, analysis)}>Försök spara igen</button>}</div>}
    {analysis && <div style={{ display: 'grid', gap: '0.5rem' }}>
      <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <strong style={{ background: badge === 'FA' ? '#991b1b' : badge === 'MRR' ? '#166534' : '#1e3a8a',
          color: '#fff', padding: '0.4rem 0.9rem', borderRadius: '0.5rem', fontSize: '1.4rem' }}>{badge}</strong>
        <span>{analysis.matrix} · {analysis.sample}{analysis.date && ' · ' + analysis.date}</span>
        {saved && <span>Sparad i analysbiblioteket</span>}
        <button type="button" className="secondary" onClick={() =>
          void downloadLabReport(savedLabReport(analysis), analysis.sample).catch(() => setError('Rapporten kunde inte hämtas.'))}>Hämta PDF</button>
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
