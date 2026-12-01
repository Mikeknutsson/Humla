import {wasteCodeAt} from '../transport-document/waste-codes';

export type ReportFields = {
  projectNumber: string;
  projectName: string;
  customer: string;
  address: string;
  author: string;
  date: string;
  version: string;
  carrier: string;
  organisation: string;
  note: string;
};

export type WasteRow = {
  date: string;
  fraction: string;
  code: string;
  weight: string;
  receiver: string;
  registration: string;
  reference: string;
  attachment: File | null;
};

const defaultCarrier = 'Elleholms Maskin AB';
export const pdfCompanyFooter = defaultCarrier + ' | Nabbavägen 2 | 375 91 Mörrum';
export const blankReport = (date = '', author = ''): ReportFields => ({
  projectNumber:'', projectName:'', customer:'', address:'', author, date, version:'1',
  carrier:defaultCarrier, organisation:'556863-2383', note:'',
});
export const blankRow = (): WasteRow => ({
  date:'', fraction:'', code:'', weight:'', receiver:'', registration:'', reference:'', attachment:null,
});

const number = new Intl.NumberFormat('sv-SE', {maximumFractionDigits: 3});
const tonnes = new Intl.NumberFormat('sv-SE', {minimumFractionDigits: 2, maximumFractionDigits: 6});
export const formatKg = (grams: number) => number.format(grams / 1000);
export const formatTonnes = (grams: number) => tonnes.format(grams / 1000000);

export function weightGrams(input: string) {
  const clean = input.trim().replace(/\s/g,'').replace(',','.');
  if (!/^\d{1,10}(?:\.\d{1,3})?$/.test(clean)) return null;
  const [whole, fraction = ''] = clean.split('.');
  const grams = Number(whole) * 1000 + Number(fraction.padEnd(3,'0'));
  return grams > 0 ? grams : null;
}

function validDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0,10) === date;
}

export type ReportRow = WasteRow & {grams: number; appendix: number | null; archivedAppendix: number | null};
export type WasteGroup = Pick<ReportRow,'fraction'|'code'|'receiver'|'grams'>;
export type WasteReport = {
  fields: ReportFields; rows: ReportRow[]; groups: WasteGroup[];
  from: string; to: string; total: number; hazardous: number;
};

export function buildWasteReport(input: ReportFields, rows: WasteRow[],
  archivedRows: ReadonlyArray<Pick<WasteRow,'date'|'reference'>> = []): WasteReport {
  const trim = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu,' ').replace(/[\u00ad\u200b]/gu,'');
  const fields: ReportFields = {
    projectNumber:trim(input.projectNumber), projectName:trim(input.projectName), customer:trim(input.customer),
    address:trim(input.address), author:trim(input.author), date:input.date, version:trim(input.version),
    carrier:trim(input.carrier), organisation:trim(input.organisation), note:trim(input.note),
  };
  if (!fields.projectNumber || !fields.projectName || !fields.author || !fields.carrier || !fields.version || !validDate(fields.date)) {
    throw new Error('Fyll i projektnummer, projektnamn, upprättad av, transportör, version och rapportdatum.');
  }
  if (!rows.length) throw new Error('Lägg till minst ett våg- eller mottagningsunderlag.');

  const seen = new Set<string>();
  const ordered = rows.map((row,index) => {
    const number = index + 1;
    const fraction = trim(row.fraction);
    const receiver = trim(row.receiver);
    const reference = trim(row.reference);
    const registration = trim(row.registration).toUpperCase();
    if (!validDate(row.date) || row.date > fields.date) {
      throw new Error(`Rad ${number}: ange ett underlagsdatum senast på rapportdatumet.`);
    }
    const code = wasteCodeAt(row.code, row.date);
    const grams = weightGrams(row.weight);
    if (!code) throw new Error(`Rad ${number}: välj en avfallskod som gäller på underlagsdatumet.`);
    if (!fraction || !receiver || !reference || grams === null) {
      throw new Error(`Rad ${number}: ange fraktion, positiv nettovikt i kg, mottagare och underlagsnummer.`);
    }
    const key = JSON.stringify([row.date,code,grams,fraction,receiver,registration,reference]).toLocaleLowerCase('sv-SE');
    if (seen.has(key)) throw new Error(`Rad ${number}: samma underlag och avfallspost finns redan i rapporten.`);
    seen.add(key);
    return {...row, fraction, receiver, reference, registration, code, grams, appendix:null, archivedAppendix:null};
  }).sort((a,b) => a.date.localeCompare(b.date));

  const groups = new Map<string,WasteGroup>();
  let total = 0;
  let hazardous = 0;
  const appendixKey = (row: Pick<WasteRow,'date'|'reference'>) => JSON.stringify([row.date,trim(row.reference)]);
  const archived = new Map(archivedRows.map((row,index) => [appendixKey(row),index+1]));
  let appendix = archivedRows.length;
  const resultRows: ReportRow[] = ordered.map(row => {
    const {fraction,code,receiver,grams} = row;
    const key = JSON.stringify([fraction,code,receiver]).toLocaleLowerCase('sv-SE');
    const group = groups.get(key);
    if (group) group.grams += grams;
    else groups.set(key,{fraction,code,receiver,grams});
    total += grams;
    if (code.endsWith('*')) hazardous += grams;
    return {...row, archivedAppendix:archived.get(appendixKey(row)) ?? null, appendix:row.attachment ? ++appendix : null};
  });
  return {fields,rows:resultRows,groups:[...groups.values()],from:resultRows[0].date,to:resultRows[resultRows.length-1].date,total,hazardous};
}
