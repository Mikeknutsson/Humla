import {PDFDocument, rgb} from 'pdf-lib';

export type PdfTarget = {
 partner: string;
 reference: string;
 day: string;
 registration: string | null;
 lineCount: number;
};

type TextItem = {text: string; x: number; y: number; width: number; height: number};
type PdfLine = {page: number; text: string; x: number; y: number; width: number; height: number};

const transport = /^(\d{2}-\d{2}-\d{2})\s+([A-ZÅÄÖ0-9_-]+)\s+\d{4}\s+/i;
const booking = /Trpbestnr\s*:\s*(\d{8})(?!\d)/i;
const reg = /^[A-Z]{3}\d{2}[A-Z0-9]$/;
const resource = /^Resurs .+, Inkört$/iu;
const resourceReg = /\(([A-Z]{3}\s?\d{2}[A-Z0-9])\s*\), Inkört$/iu;
const order = /^(\d{5,9})\s+.+?\b(20\d\d-\d\d-\d\d)\b/;

function collectMarks(lines: PdfLine[], target: PdfTarget) {
 const groups: PdfLine[][] = [];
 let registration: string | null = null;
 let pending: {line: PdfLine; registration: string | null; day: string} | null = null;
 for (const [index, line] of lines.entries()) {
  if (target.partner === 'stena') {
   const upper = line.text.toUpperCase();
   if (reg.test(upper)) registration = upper;
   const start = line.text.match(transport);
   if (start) {
    const vehicle = start[2].toUpperCase();
    pending = {line, registration: reg.test(vehicle) ? vehicle : registration, day: '20' + start[1]};
   }
   const reference = line.text.match(booking)?.[1];
   if (reference) {
    if (pending && reference === target.reference && pending.day === target.day && pending.registration === target.registration) {
     groups.push(pending.line === line ? [line] : [pending.line, line]);
    }
    pending = null;
   }
  } else {
   if (resource.test(line.text)) registration = line.text.match(resourceReg)?.[1]?.replace(/\s/g, '').toUpperCase() ?? null;
   const start = line.text.match(order);
   if (start?.[1] !== target.reference || start[2] !== target.day || registration !== target.registration) continue;
   const next = lines[index + 1];
   const sameTransport = next?.page === line.page && line.y - next.y <= 28 && /\sá\s/u.test(next.text);
   groups.push(sameTransport ? [line, next] : [line]);
  }
 }
 return groups.length === target.lineCount ? groups.flat() : [];
}

function textLines(items: TextItem[], page: number): PdfLine[] {
 const rows: TextItem[][] = [];
 for (const item of items.sort((a, b) => b.y - a.y || a.x - b.x)) {
  const last = rows.at(-1);
  if (last && Math.abs(last[0].y - item.y) <= 2) last.push(item);
  else rows.push([item]);
 }
 return rows.map(row => {
  row.sort((a, b) => a.x - b.x);
  const x = row[0].x;
  return {
   page, x, y: row[0].y, text: row.map(item => item.text).join(' ').replace(/\s+/g, ' '),
   width: Math.max(...row.map(item => item.x + item.width)) - x,
   height: Math.max(...row.map(item => item.height)),
  };
 });
}

export async function highlightSettlementPdf(bytes: Uint8Array, target: PdfTarget) {
 await import('pdf-parse/worker');
 await import('pdf-parse');
 const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs');
 const task = getDocument({data: bytes.slice(), isEvalSupported: false, useSystemFonts: true});
 const lines: PdfLine[] = [];
 try {
  const original = await task.promise;
  if (original.numPages > 100) return {bytes, page: null};
  for (let index = 1; index <= original.numPages; index++) {
   const page = await original.getPage(index);
   if (page.rotate !== 0) return {bytes, page: null};
   const text = await page.getTextContent();
   const items = text.items.flatMap(item => 'str' in item && item.str.trim() ? [{
    text: item.str.trim(), x: item.transform[4], y: item.transform[5], width: item.width, height: item.height,
   }] : []);
   lines.push(...textLines(items, index));
   page.cleanup();
  }
 } finally {
  await task.destroy();
 }

 const marks = collectMarks(lines, target);
 if (!marks.length) return {bytes, page: null};
 const marked = await PDFDocument.load(bytes);
 for (const line of marks) {
  marked.getPage(line.page - 1).drawRectangle({
   x: line.x - 3, y: line.y - 3, width: line.width + 6, height: Math.max(8, line.height) + 5,
   color: rgb(1, .84, .19), opacity: .31, borderColor: rgb(.72, .43, .04), borderWidth: .8, borderOpacity: .8,
  });
 }
 return {bytes: await marked.save(), page: marks[0].page};
}
