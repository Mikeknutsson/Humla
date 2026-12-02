import {blankReport, weightGrams, type ReportRow, type WasteReport} from '../waste-report/report';
import type {ReceiptBundle} from '../waste-report/lookup';

export const gravelApiPath = '/api/kpi/grusrapport';

export type Shipment = {
  date: string;
  order: string | null;
  material: string;
  kg: string;
  registration: string | null;
  reference: string | null;
};

export type Weighing = Shipment & {
  facility: string | null;
  documentId: string | null;
  receiptKey?: string | null;
  archive: {bundle: ReceiptBundle; libraryId: string; page: number} | null;
};

export type GravelSource = {
  number: string;
  name: string;
  customer: string;
  address: string;
  invoices: Shipment[];
  registered?: (Shipment & {status: 'readyforinvoicing' | 'reported'})[];
  weighings: Weighing[];
};

type Delivery = Shipment & {
  grams: number;
  evidence: 'Kvitto' | 'Fakturaunderlag' | 'Vågpost';
  weighing?: Weighing;
};

export function validGravelDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0,10) === value;
}

function materialKey(value: string) {
  const name = value.toLocaleLowerCase('sv-SE').replace(/^försäljning\s+/,'')
    .replace(/[–−]/g,'-').replace(/\s*-\s*/g,'-').trim();
  return name === 'frånharp' ? 'grovfyll' : name;
}

export function prepareGravelDeliveries(source: GravelSource) {
  const rows: Delivery[] = [];
  const invoices = [...source.invoices];
  const credits = new Set(invoices.filter(row => row.kg.startsWith('-'))
    .map(row => JSON.stringify([row.order,materialKey(row.material)])));
  const ambiguous = new Set<string>();
  const seen = new Set<string>();

  for (const weighing of source.weighings) {
    const grams = weightGrams(weighing.kg);
    const key = JSON.stringify([weighing.reference,weighing.date,weighing.order]);
    if (grams === null || seen.has(key)) continue;
    seen.add(key);
    const match = weighing.order && invoices.findIndex(row => row.order === weighing.order && row.date === weighing.date
      && materialKey(row.material) === materialKey(weighing.material) && weightGrams(row.kg) === grams);
    const invoice = typeof match === 'number' && match >= 0 ? invoices.splice(match,1)[0] : undefined;
    const receipt = Boolean(weighing.archive || weighing.documentId);
    const creditKey = JSON.stringify([weighing.order,materialKey(weighing.material)]);
    if (!receipt && invoice && !credits.has(creditKey)) {
      rows.push({...invoice,grams,evidence:'Fakturaunderlag'});
    } else {
      rows.push({...weighing,grams,evidence:receipt?'Kvitto':'Vågpost',weighing});
    }
  }

  for (const invoice of invoices) {
    const grams = weightGrams(invoice.kg);
    const key = JSON.stringify([invoice.order,materialKey(invoice.material)]);
    if (grams === null || credits.has(key)) continue;
    if (source.weighings.some(row => row.order && row.order === invoice.order
      && materialKey(row.material) === materialKey(invoice.material))) {
      ambiguous.add(key);
      continue;
    }
    rows.push({...invoice,grams,evidence:'Fakturaunderlag'});
  }

  rows.sort((a,b) => a.date.localeCompare(b.date) || (a.order ?? '').localeCompare(b.order ?? ''));
  const warnings = [
    credits.size ? 'Fakturarader med krediteringar behöver stämmas av. Berörda fakturamängder har utelämnats om de saknar verifierat kvitto eller vågpost.' : '',
    ambiguous.size ? 'Kvarvarande fakturarader på order med vågposter behöver stämmas av och ingår inte i summeringen.' : '',
    rows.some(row => row.evidence === 'Vågpost') ? 'Vissa invägda leveranser har en vågpost men saknar tillgänglig kvittofil och matchat fakturaunderlag.' : '',
  ].filter(Boolean);
  const registered = (source.registered ?? []).flatMap(row => {
    const grams = weightGrams(row.kg);
    return grams === null ? [] : [{...row,grams}];
  });
  return {rows,warnings,total:rows.reduce((sum,row) => sum + row.grams,0),registered,
    registeredTotal:registered.reduce((sum,row) => sum + row.grams,0)};

}

export function buildGravelReport(source: GravelSource, date: string, author: string, from: string, to: string,
  attachments: ReadonlyMap<Weighing,File>) {
  const {rows,warnings,total,registeredTotal} = prepareGravelDeliveries(source);
  if (!rows.length) throw new Error('Det finns inga leveranser att exportera.');
  const fields = {...blankReport(date,author),projectNumber:source.number,projectName:source.name,
    customer:source.customer,address:source.address,note:[
      ...warnings,
      registeredTotal ? 'Projektet har även mängder registrerade i Workify som behöver stämmas av mot kvitton och fakturaunderlag.' : '',
    ].filter(Boolean).join(' ')};
  const receiptFiles = new Map<File,number>();
  const groups = new Map<string,{fraction:string;code:string;receiver:string;grams:number}>();
  const details: ReportRow[] = rows.map(row => {
    const attachment = row.weighing ? attachments.get(row.weighing) ?? null : null;
    if (row.evidence === 'Kvitto' && !attachment) throw new Error('Ett kvitto saknas. Hämta underlaget igen.');
    let appendix = attachment ? receiptFiles.get(attachment) ?? null : null;
    if (attachment && !appendix) {
      appendix = receiptFiles.size+1;
      receiptFiles.set(attachment,appendix);
    }
    const key = materialKey(row.material);
    const group = groups.get(key);
    if (group) group.grams += row.grams;
    else groups.set(key,{fraction:key === 'grovfyll' ? 'Grovfyll' : row.material,code:'',receiver:'',grams:row.grams});
    const reference = row.evidence === 'Fakturaunderlag'
      ? [row.reference && `Ref. ${row.reference}`,row.order && `Order ${row.order}`].filter(Boolean).join(' / ')
      : [row.reference,row.order && `Order ${row.order}`].filter(Boolean).join(' / ');
    return {
      date:row.date,fraction:key === 'grovfyll' ? 'Grovfyll' : row.material,code:row.evidence,grams:row.grams,
      weight:row.kg,receiver:row.weighing?.facility ?? '',registration:row.registration ?? '',
      reference,attachment,appendix,archivedAppendix:null,
    };
  });

  for (const row of details) if (row.code === 'Fakturaunderlag') row.appendix = receiptFiles.size+1;
  const report: WasteReport = {fields,rows:details,groups:[...groups.values()],total,hazardous:0,
    from:from || rows[0].date,to:to || rows[rows.length-1].date};
  return report;
}
