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

  if (assessmentLine || materialNote || incomplete) {
    paragraph('Sammanfattning', 12, true);
    if (assessmentLine) paragraph(assessmentLine, 10, true);
    if (materialNote) paragraph('Jordens riktvärden visas som referens för ' + matrix.toLowerCase() + '.', 9);
    if (incomplete) paragraph('Underlaget behöver kompletteras för en fullständig bedömning.', 9);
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
    paragraph('MRR avser totalhalter. KM/MKM: Naturvårdsverket v2.3 (2025). FA: Avfall Sverige 2019:01.', 8);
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
