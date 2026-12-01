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

export type WasteProject = {
  source: ProjectSource['source'];
  originalUrl?: string;
  fields: ProjectSource['fields'];
  rows: WasteRow[];
  missing: number;
};

export function prepareWasteProject(data: ProjectSource): WasteProject {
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

  return {source:data.source, originalUrl, fields:data.fields, rows, missing};
}
