import { PDFDocument, StandardFonts, rgb, type PDFPage } from 'pdf-lib';
import { labColumns } from '@/lib/hub/lab-analysis';
import { reportLogo } from './report-logo';

type ReportContext = { origin?: string; lot?: string };
type ResultRow = string[];
const charcoal = rgb(0.16, 0.15, 0.13);
const muted = rgb(0.33, 0.34, 0.36);
const gold = rgb(0.99, 0.76, 0.2);
const paleGold = rgb(1, 0.95, 0.79);
const gray = rgb(0.96, 0.96, 0.95);
const border = rgb(0.85, 0.85, 0.83);
const white = rgb(1, 1, 1);
const red = rgb(0.61, 0.13, 0.13);
const tierColors = {
  KM: paleGold,
  MKM: rgb(0.90, 0.79, 0.67),
  IFA: rgb(1, 0.72, 0.45),
  FA: rgb(0.93, 0.42, 0.39),
} as const;

function tierColor(level: string) {
  return tierColors[level as keyof typeof tierColors];
}

function displayedLevel(row: ResultRow) {
  const level = row[7];
  return tierColor(level) && (level !== 'KM' || row[2] !== '-') ? level : '';
}
const green = rgb(0.13, 0.37, 0.24);
const paleGreen = rgb(0.9, 0.96, 0.92);
const margin = 36;
const size: [number, number] = [595.28, 841.89];
const contentWidth = size[0] - 2 * margin;
const columns = [158, 85, 38, 38, 38, 44, 44, 50, contentWidth - 495];

function clean(value: string) {
  return value.normalize('NFC').replace(/≥/g, '>=').replace(/≤/g, '<=')
    .replace(/μ/g, 'µ').replace(/[^\u0020-\u007e\u00a0-\u00ff–—]/g, '?');
}

const metals = /^(?:antimon|arsenik|barium|bly|kadmium|kobolt|koppar|krom|kvicksilver|molybden|nickel|vanadin|zink|summa pah med|pah-[lmh])\b/i;
const petroleum = /^(?:torrsubstans|bensen|toluen|etylbensen|(?:m\/p\/o-)?xylen|summa tex|(?:summa )?(?:alifater|aromater)|metylkrysener|metylpyrener|oljetyp)\b/i;
const pah = /^(?:benso|krysen|indeno|dibenso|naftalen|acenaft|fluoren|fenantren|antracen|fluoranten|pyren|summa .*pah)/i;

export async function makeLabReportPdf(report: string, name: string, context: ReportContext = {}) {
  const lines = report.split(/\r?\n/);
  const classification = lines[0]?.match(/^Haltklassning: (.+)$/)?.[1] ?? 'Granska';
  const details = lines.find(line => line.startsWith('Prov: '))?.slice(6).split(' · ') ?? [];
  const [sample = name, matrix = '', sampleDate = ''] = details;
  const headingIndex = lines.indexOf(labColumns.join(' | '));
  const summary = headingIndex < 0 ? [] : lines.slice(2, headingIndex).filter(Boolean);
  const assessment = summary.find(line => line.startsWith('Högsta påvisade jämförelsenivå:')) ?? '';
  const assessmentLine = assessment.replace('Högsta påvisade jämförelsenivå:', 'Högsta jämförelsenivå:');
  const materialNote = summary.find(line => line.startsWith('Markvärden visas som referens'));
  const externalNotes = summary.filter(line => /^(Laboratorium: TEKOMO|TEKOMO:|Datum avser|Enheter och resultat|Kontrollera originalets utlåtande)/.test(line));
  const incomplete = summary.some(line => /^(Saknas|Osäkra|Motstridiga|Kontrollera)/.test(line));

  const results: ResultRow[] = [];
  const sources: string[] = [];
  if (headingIndex >= 0) {
    for (const line of lines.slice(headingIndex + 1)) {
      if (!line) continue;
      const cells = line.split(' | ');
      if (cells.length === labColumns.length) results.push(cells);
      else sources.push(line);
    }
  }

  const pdf = await PDFDocument.create();
  pdf.setTitle('Klassningsrapport – ' + sample);
  pdf.setAuthor('Elleholms Maskin AB');
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedJpg(reportLogo);
  let page: PDFPage;
  let y = 0;

  function wrap(value: string, width: number, fontSize: number, strong = false) {
    const font = strong ? bold : normal;
    const wrapped: string[] = [];
    let line = '';
    for (const word of clean(value).split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (line && font.widthOfTextAtSize(next, fontSize) > width) {
        wrapped.push(line);
        line = '';
      }
      if (font.widthOfTextAtSize(word, fontSize) > width) {
        for (const character of word) {
          if (font.widthOfTextAtSize(line + character, fontSize) > width) {
            wrapped.push(line);
            line = '';
          }
          line += character;
        }
      } else {
        line = line ? line + ' ' + word : word;
      }
    }
    return [...wrapped, line];
  }

  function write(value: string, x: number, baseline: number, fontSize: number, strong = false, color = charcoal) {
    page.drawText(clean(value), { x, y: baseline, size: fontSize, font: strong ? bold : normal, color });
  }

  function newPage(first = false) {
    page = pdf.addPage(size);
    const top = size[1] - margin;
    page.drawImage(logo, { x: margin, y: top - 32, width: 122, height: 32 });
    const label = 'MILJÖTEKNISK ANALYS';
    write(label, size[0] - margin - bold.widthOfTextAtSize(label, 8), top - 19, 8, true, muted);
    page.drawRectangle({ x: margin, y: top - 44, width: contentWidth, height: 2, color: gold });
    y = top - (first ? 73 : 66);
    if (!first) {
      write('Klassningsrapport / ' + sample, margin, y, 11, true);
      y -= 25;
    }
    return page;
  }

  function paragraph(value: string, fontSize = 9, strong = false) {
    for (const line of wrap(value, contentWidth, fontSize, strong)) {
      if (y < 62) newPage();
      write(line, margin, y, fontSize, strong);
      y -= fontSize + 4;
    }
  }

  function tableHeader() {
    page.drawRectangle({ x: margin, y: y - 18, width: contentWidth, height: 18, color: charcoal });
    let x = margin;
    labColumns.forEach((label, index) => {
      const offset = index < 2 ? 6 : (columns[index] - bold.widthOfTextAtSize(label, 8)) / 2;
      write(label, x + offset, y - 12, 8, true, white);
      x += columns[index];
    });
    y -= 18;
  }

  function section(title: string, continued = false) {
    write(title + (continued ? ' (forts.)' : ''), margin, y - 1, 11, true);
    y -= 12;
    tableHeader();
  }

  function table(title: string, rows: ResultRow[]) {
    if (!rows.length) return;
    if (y < 112) newPage();
    section(title);
    rows.forEach((row, index) => {
      const level = displayedLevel(row);
      const emphasis = tierColor(level);
      const wrapped = row.map((cell, index) => wrap(index === 7 ? level :
        index === 1 ? cell.replace(/(\d)\.(?=\d)/g, '$1,') : cell,
      columns[index] - 10, 8, index === 7 && !!emphasis));
      const height = Math.max(...wrapped.map(cells => cells.length)) * 10 + 5;
      if (y - height < 58) {
        newPage();
        section(title, true);
      }
      if (index % 2 === 0) page.drawRectangle({ x: margin, y: y - height, width: contentWidth, height, color: gray });
      let x = margin;
      wrapped.forEach((cellLines, column) => {
        const highlight = column === 7 && !!emphasis;
        if (highlight) page.drawRectangle({ x: x + 3, y: y - height + 1, width: columns[column] - 6, height: height - 2, color: emphasis });
        cellLines.forEach((line, i) => {
          const font = highlight ? bold : normal;
          const offset = column < 2 ? 6 : (columns[column] - font.widthOfTextAtSize(line, 8)) / 2;
          write(line, x + offset, y - 10 - 10 * i, 8, highlight, charcoal);
        });
        x += columns[column];
      });
      y -= height;
    });
    y -= 20;
  }

  const firstPage = newPage(true);
  paragraph('Klassningsrapport', 23, true);
  y -= 7;
  paragraph([sample, matrix, sampleDate].filter(Boolean).join('  ·  '), 11, true);
  if (context.origin && !context.origin.startsWith('Ursprung saknas')) paragraph('Provplats  ' + context.origin);
  if (context.lot) paragraph('Provmärkning  ' + context.lot);
  y -= 12;

  const badgeColor = classification === 'FA' ? red : classification === 'MRR' ? green : charcoal;
  const badgeBg = tierColor(classification) ?? (classification === 'MRR' ? paleGreen : gray);
  firstPage.drawRectangle({ x: margin, y: y - 52, width: contentWidth, height: 54, color: badgeBg });
  firstPage.drawRectangle({ x: margin, y: y - 52, width: 4, height: 54, color: badgeColor });
  write('HALTKLASSNING', margin + 14, y - 14, 8, true, badgeColor);
  write(classification, margin + 14, y - 39, 21, true, badgeColor);
  y -= 73;

  if (assessmentLine || materialNote || incomplete || externalNotes.length) {
    paragraph('Sammanfattning', 12, true);
    if (assessmentLine) paragraph(assessmentLine, 10, true);
    if (materialNote) paragraph('Jordens riktvärden visas som referens för ' + matrix.toLowerCase() + '.', 9);
    if (incomplete) paragraph('Underlaget behöver kompletteras för en fullständig bedömning.', 9);
    for (const note of externalNotes) paragraph(note, 9);
    y -= 16;
  }

  const groups = [
    { title: 'Metaller och PAH-grupper', rows: [] as ResultRow[] },
    { title: 'Petroleum och aromater', rows: [] as ResultRow[] },
    { title: 'Enskilda PAH och PAH-summor', rows: [] as ResultRow[] },
    { title: 'Övriga analysresultat', rows: [] as ResultRow[] },
  ];
  for (const row of results) {
    const group = metals.test(row[0]) ? 0 : petroleum.test(row[0]) ? 1 : pah.test(row[0]) ? 2 : 3;
    groups[group].rows.push(row);
  }
  groups.forEach(group => table(group.title, group.rows));

  if (sources.length) {
    if (y < 130) newPage();
    paragraph('Bedömningsgrunder', 10, true);
    paragraph(externalNotes.length ? 'Resultaten återges i originalets enheter. Ingen automatisk klassning av TEKOMO-provet.' : 'MRR avser totalhalter. KM/MKM: Naturvårdsverket v2.3 (2025). FA: Avfall Sverige 2019:01.', 8);
    paragraph('IFA: över MKM och under FA. Streck: värde saknas. Sida: laboratoriets originalrapport.', 8);
  }

  const pages = pdf.getPages();
  pages.forEach((sheet, i) => {
    sheet.drawLine({ start: { x: margin, y: 40 }, end: { x: size[0] - margin, y: 40 }, thickness: 0.5, color: border });
    const footer = 'Elleholms Maskin AB  ·  ' + sample;
    sheet.drawText(clean(footer), { x: margin, y: 26, size: 8, font: normal, color: muted });
    const number = 'Sida ' + (i + 1) + ' av ' + pages.length;
    sheet.drawText(number, { x: size[0] - margin - normal.widthOfTextAtSize(number, 8), y: 26, size: 8, font: normal, color: muted });
  });
  return pdf.save();
}

export type ComparisonSample = {
  ref: string;
  date: string;
  material: string;
  label: string;
  report: string;
};

export async function makeComparisonPdf(samples: ComparisonSample[], project: string) {
  const doc = await PDFDocument.create();
  doc.setTitle('Sammanställning av analyser' + (project ? ' – ' + project : ''));
  doc.setAuthor('Elleholms Maskin AB');
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedJpg(reportLogo);
  const parsed = samples.map(sample => {
    const lines = sample.report.split(/\r?\n/);
    const level = lines[0]?.match(/^Haltklassning: (.+)$/)?.[1] ?? 'Granska';
    const start = lines.indexOf(labColumns.join(' | '));
    const rows = start < 0 ? [] : lines.slice(start + 1).map(line => line.split(' | '))
      .filter(cells => cells.length === labColumns.length);
    if (!rows.length) throw Error('Prov ' + sample.ref + ' saknar jämförbara analysrader.');
    return { ...sample, level, rows };
  });
  const distinctMatrices = new Set(parsed.map(sample => sample.material.trim().toLowerCase()));

  const width = 841.89;
  const height = 595.28;
  const left = 32;
  const tableWidth = width - 2 * left;
  const pages: PDFPage[] = [];
  const rowHeight = 12;
  const rowsPerPage = 33;
  const headersHeight = 45;

  function draw(page: PDFPage, value: string, x: number, y: number, maxWidth: number, size = 8, strong = false, color = charcoal) {
    const font = strong ? bold : normal;
    const text = clean(value);
    const safe = font.widthOfTextAtSize(text, size) <= maxWidth ? text :
      Array.from(text).reduce((short, char) => font.widthOfTextAtSize(short + char + '...', size) <= maxWidth ? short + char : short, '') + '...';
    page.drawText(safe, { x, y, size, font, color });
  }

  for (let offset = 0; offset < parsed.length; offset += 6) {
    const group = parsed.slice(offset, offset + 6);
    const compare = new Map<string, { name: string; limits: string[]; results: (ResultRow | undefined)[] }>();
    group.forEach((sample, index) => {
      const appearances = new Map<string, number>();
      for (const row of sample.rows) {
        const name = row[0];
        const limits = [row[2], row[3], row[4], row[6]];
        // Keep distinguishable versions of criteria and repeated laboratory rows separate.
        const identity = JSON.stringify([name.trim().toLowerCase(), limits]);
        const occurrence = (appearances.get(identity) ?? 0) + 1;
        appearances.set(identity, occurrence);
        const key = identity + ':' + occurrence;
        const entry = compare.get(key) ?? { name, limits, results: Array<ResultRow | undefined>(group.length).fill(undefined) };
        entry.results[index] = row;
        compare.set(key, entry);
      }
    });
    const data = [...compare.values()];
    const fixed = [175, 43, 43, 43, 49];
    const sampleWidth = (tableWidth - fixed.reduce((sum, cell) => sum + cell, 0)) / group.length;
    const columns = [...fixed, ...group.map(() => sampleWidth)];

    for (let rowStart = 0; rowStart < data.length; rowStart += rowsPerPage) {
      const page = doc.addPage([width, height]);
      pages.push(page);
      page.drawImage(logo, { x: left, y: height - 50, width: 103, height: 27 });
      page.drawRectangle({ x: left, y: height - 56, width: tableWidth, height: 2, color: gold });
      draw(page, 'Sammanställning av analyser', left, height - 77, tableWidth, 16, true);
      draw(page, project || (distinctMatrices.size === 1 ? group[0].material : 'Flera materialtyper'),
        left, height - 91, tableWidth, 9);
      let y = height - 101;
      page.drawRectangle({ x: left, y: y - headersHeight, width: tableWidth, height: headersHeight, color: charcoal });
      let x = left;
      ['Ämne', 'MRR', 'KM', 'MKM', 'FA'].forEach((label, index) => {
        draw(page, label, x + 5, y - 25, columns[index] - 10, 8, true, white);
        x += columns[index];
      });
      group.forEach((sample, index) => {
        const color = tierColor(sample.level) ?? (sample.level === 'MRR' ? paleGreen : gray);
        page.drawRectangle({ x: x + 0.5, y: y - 14, width: sampleWidth - 1, height: 14, color });
        const levelWidth = bold.widthOfTextAtSize(clean(sample.level), 9);
        draw(page, sample.level, x + Math.max(4, (sampleWidth - levelWidth) / 2), y - 10, sampleWidth - 8, 9, true);
        draw(page, sample.label || 'Prov ' + (offset + index + 1), x + 4, y - 23, sampleWidth - 8, 7.5, true, white);
        const refSize = Math.min(7.5, (sampleWidth - 8) / normal.widthOfTextAtSize(clean(sample.ref) || ' ', 1));
        draw(page, sample.ref, x + 4, y - 32, sampleWidth - 7, refSize, false, white);
        draw(page, distinctMatrices.size > 1 ? sample.material : sample.date, x + 4, y - 41, sampleWidth - 8, 7, false, white);
        x += sampleWidth;
      });
      y -= headersHeight;

      data.slice(rowStart, rowStart + rowsPerPage).forEach((row, index) => {
        if (index % 2 === 0) page.drawRectangle({ x: left, y: y - rowHeight, width: tableWidth, height: rowHeight, color: gray });
        let x = left;
        [...[row.name, ...row.limits], ...row.results.map(result => result?.[1].replace(/\s+mg\s*\/\s*kg\s+TS$/i, '') ?? '–')].forEach((value, column) => {
          const result = column >= fixed.length ? row.results[column - fixed.length] : undefined;
          const emphasis = result ? tierColor(displayedLevel(result)) : undefined;
          if (emphasis) page.drawRectangle({ x: x + 1, y: y - rowHeight + 0.5, width: columns[column] - 2, height: rowHeight - 1, color: emphasis });
          draw(page, value.replace(/(\d)\.(?=\d)/g, '$1,'), x + 5, y - 8.5, columns[column] - 10, 7.5, !!emphasis);
          x += columns[column];
        });
        y -= rowHeight;
      });

      draw(page, group.some(sample=>sample.report.includes('Laboratorium: TEKOMO')) ? 'TEKOMO: originalenheter, ej automatisk klassning; datum kan avse ankomst. Streck = värde saknas.' : 'Resultat och riktvärden i mg/kg TS om inget annat anges. Streck visar att värde saknas.', left, 42, tableWidth, 7.5, false, muted);

    }
  }

  pages.forEach((page, index) => {
    page.drawLine({ start: { x: left, y: 30 }, end: { x: width - left, y: 30 }, thickness: 0.5, color: border });
    draw(page, 'Elleholms Maskin AB', left, 17, 200, 8, false, muted);
    draw(page, 'Sida ' + (index + 1) + ' av ' + pages.length, width - left - 55, 17, 55, 8, false, muted);
  });
  return doc.save();
}


export async function appendLabOriginals(report: Uint8Array, originals: { ref: string; source: Blob | string }[]) {
  const combined = await PDFDocument.load(report);
  const included = new Set<string>();
  for (const { ref, source } of originals) {
    try {
      let bytes: ArrayBuffer;
      if (typeof source === 'string') {
        const response = await fetch(source, { cache: 'no-store' });
        if (!response.ok) throw Error('Originalet kunde inte hämtas.');
        bytes = await response.arrayBuffer();
      } else {
        bytes = await source.arrayBuffer();
      }
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const hash = Array.from(digest, value=>value.toString(16).padStart(2,'0')).join('');
      if (included.has(hash)) continue;
      included.add(hash);
      const original = await PDFDocument.load(bytes);
      if (!original.getPageCount()) throw Error('Originalet saknar sidor.');
      const pages = await combined.copyPages(original, original.getPageIndices());
      for (const page of pages) combined.addPage(page);
    } catch {
      throw Error('Originalrapporten för prov ' + ref + ' kunde inte bifogas.');
    }
  }
  return combined.save();
}
