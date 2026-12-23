'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import type { LabAnalysis } from '@/lib/hub/lab-analysis';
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

export default function LabLibrary({ tenant, entries }: { tenant: string; entries: LibraryEntry[] }) {
  const router = useRouter();
  const [error, setError] = useState('');

  async function save(file: File, data: LabAnalysis) {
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
      id, tenant_id: tenant, storage_path: path, source_sha256: hash, filename: file.name.slice(0, 255),
      origin: data.location.slice(0, 500) || 'Ursprung saknas i analysrapporten',
      sample_date: data.date, report_ref: data.sample, material: data.matrix,
      lot: data.marked, lab: 'Eurofins', accredited: false, sampler: '', method: '',
      parameters, result: 'unreviewed', consultation_ref: '', notes: '',
    });
    if (saveError) {
      await bucket.remove([path]);
      if (saveError.code === '23505') { router.refresh(); return; }
      throw new Error('Analysen kunde inte registreras i biblioteket.');
    }
    router.refresh();
  }

  return <>
    <p>Släpp en PDF här eller mejla den till <a href="mailto:humlaimport@gmail.com?subject=Analystolkare">humlaimport@gmail.com</a> med ämnet <strong>Analystolkare</strong>.</p>
    <AnalysisReader endpoint={route + '/tolka'} save={save}/>
    <h2>Analysbibliotek</h2>
    {error && <p role="alert">{error}</p>}
    {entries.length ? <div style={{ overflowX: 'auto' }}>
      <table>
        <thead><tr><th>Provdatum</th><th>Provnummer och material</th><th>Ursprung</th><th>Haltklassning</th><th>Dokument</th></tr></thead>
        <tbody>{entries.map(entry => <tr key={entry.id}>
          <td>{entry.sample_date}</td>
          <td><strong>{entry.report_ref}</strong><br/>{entry.material}</td>
          <td>{entry.origin}</td>
          <td><strong>{entry.parameters.match(/^Haltklassning: ([^\r\n]+)/)?.[1] ?? '–'}</strong></td>
          <td>
            <a href={route + '/original/' + entry.id} target="_blank" rel="noopener noreferrer" aria-label={'Öppna originalfilen ' + entry.filename}>Original</a>{' '}
            <button type="button" className="secondary" onClick={() => {
              setError('');
              void downloadLabReport(entry.parameters, entry.report_ref, { origin: entry.origin, lot: entry.lot }).catch(() => setError('Rapporten kunde inte hämtas.'));
            }}>Klassningsrapport</button>
          </td>
        </tr>)}</tbody>
      </table>
    </div> : <p>Inga analyser på den här sidan.</p>}
  </>;
}
