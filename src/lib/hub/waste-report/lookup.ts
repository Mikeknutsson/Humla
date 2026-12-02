import {wasteCodeAt} from '../transport-document/waste-codes';
import {blankRow, weightGrams, type ReportFields, type WasteRow} from './report';

export const projectNumberPattern = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,34}$/;
export const wasteLookupPath = '/api/kpi/avfallsrapport';

type SourceRow = Partial<Record<Exclude<keyof WasteRow,'attachment'>, string | null>>;
export type ProjectSource = {
  source: 'archive' | 'weighing';
  libraryId?: string;
  fields: Partial<ReportFields> & Pick<ReportFields,'projectName'|'projectNumber'>;
  rows: SourceRow[];
};

export type ReceiptBundle = {
  sha256: string;
  size: number;
  batches: number;
  pages: number;
  count: number;
  preliminary?: true;
};

export type WasteProject = {
  source: ProjectSource['source'];
  originalUrl?: string;
  receipts?: ReceiptBundle & {libraryId: string};
  fields: ProjectSource['fields'];
  rows: WasteRow[];
  missing: number;
};

export function prepareWasteProject(data: ProjectSource, bundle: ReceiptBundle | null = null): WasteProject {
  const rows = data.rows.map(source => {
    const row = blankRow();
    const date = source.date ?? '';
    return {
      ...row,date,
      fraction: source.fraction?.trim() ?? '',
      code: wasteCodeAt(source.code ?? '',date) ?? '',
      weight: source.weight ?? '',
      receiver: source.receiver?.trim() ?? '',
      registration: source.registration ?? '',
      reference: source.reference?.trim() ?? '',
    };
  });

  const missing = rows.filter(row => !row.date || !row.code || !row.fraction ||
    !row.receiver || !row.reference || weightGrams(row.weight) === null).length;
  const originalUrl = data.source === 'archive' && data.libraryId && /^libfile[_-][a-f0-9]+$/.test(data.libraryId)
    ? `https://chatgpt.com/library?file_id=${data.libraryId}&account_id=personal` : undefined;

  const receipts = bundle && data.libraryId && (bundle.preliminary || bundle.count === rows.length)
    ? {...bundle,libraryId:data.libraryId} : undefined;

  return {source:data.source, originalUrl, receipts, fields:data.fields, rows, missing};
}

export async function downloadWasteReceipts(project: WasteProject) {
  const source = project.receipts;
  if (!source) return null;

  return downloadReceiptBundle(project.fields.projectNumber,source);
}

export async function downloadReceiptBundle(projectNumber: string, source: ReceiptBundle & {libraryId: string}) {
  const bytes = new Uint8Array(source.size);
  let offset = 0;
  for (let part = 0; part < source.batches; part++) {
    const params = new URLSearchParams({
      projekt:projectNumber, arkiv:source.libraryId, summa:source.sha256, del:String(part),
    });
    const response = await fetch(`${wasteLookupPath}?${params}`,{cache:'no-store'});
    if (!response.ok) throw new Error('Kvittona kunde inte hämtas. Hämta projektet igen och försök på nytt.');
    const chunk = new Uint8Array(await response.arrayBuffer());
    if (!chunk.length || offset + chunk.length > bytes.length) throw new Error('Kvittofilen är ofullständig.');
    bytes.set(chunk,offset);
    offset += chunk.length;
  }

  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const digest = Array.from(hash,b => b.toString(16).padStart(2,'0')).join('');
  if (offset !== bytes.length || digest !== source.sha256) throw new Error('Kvittofilen är ofullständig.');
  return {bytes,pages:source.pages};
}
