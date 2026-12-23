export const labSources = [
  'MRR: Angivna totalhalter (URR i underlaget daterat 2016-02-12).',
  'KM och MKM: Naturvårdsverket, generella riktvärden för förorenad mark, v2.3 (2025).',
  'FA: Avfall Sverige 2019:01, enligt Eurofins sammanställning 2025-03-11.',
  'IFA i tabellen betyder över MKM och under angiven FA-halt. FA är en signal för fortsatt avfallsklassning.',
];

type Limits = { mrr?: number; km: number; mkm: number; fa?: number };
const rules = new Map<string, Limits>();
function rule(names: string, km: number, mkm: number, fa?: number, mrr?: number) {
  const limits = { mrr, km, mkm, fa };
  for (const name of names.split('|')) rules.set(name, limits);
}

rule('antimon|antimon sb', 12, 30, 10000);
rule('arsenik|arsenik as', 10, 25, 1000, 10);
rule('barium|barium ba', 200, 300, 50000);
rule('bly|bly pb', 50, 180, 2500, 20);
rule('kadmium|kadmium cd', 0.7, 2.5, 1000, 0.2);
rule('kobolt|kobolt co', 15, 35, 1000);
rule('koppar|koppar cu', 80, 200, 2500, 40);
rule('krom|krom cr|krom totalt|krom totalt cr', 80, 150, 10000, 40);
rule('krom (vi)|krom (vi) cr|krom vi', 2, 8, 1000);
rule('kvicksilver|kvicksilver hg', 0.25, 2.5, 50, 0.1);
rule('molybden|molybden mo', 40, 100, 10000);
rule('nickel|nickel ni', 40, 120, 1000, 35);
rule('vanadin|vanadin v', 100, 200, 10000);
rule('zink|zink zn', 250, 500, 2500, 120);
rule('pah-l|summa pah med låg molekylvikt', 3, 15, 1000, 0.6);
rule('pah-m|summa pah med medelhög molekylvikt', 3.5, 20, 1000, 2);
rule('pah-h|summa pah med hög molekylvikt', 1, 10, 50, 0.5);
rule('bensen', 0.012, 0.04, 1000);
rule('toluen', 10, 40, 1000);
rule('etylbensen', 10, 50, 1000);
rule('xylen|m/p/o-xylen', 10, 50, 1000);
rule('alifater >c5-c8', 25, 150, 700);
rule('alifater >c8-c10', 25, 120, 700);
rule('alifater >c10-c12', 100, 500, 1000);
rule('alifater >c12-c16', 100, 500, 10000);
rule('summa alifater >c5-c16', 100, 500);
rule('alifater >c16-c35', 100, 1000, 10000);
rule('aromater >c8-c10', 10, 50, 1000);
rule('aromater >c10-c16', 3, 15, 1000);
rule('summa aromater >c16-c35|aromater >c16-c35', 10, 30, 1000);
rule('pcb-7|pcb 7|summa pcb7|summa pcb 7', 0.008, 0.2, 10);
rule('cyanid total', 30, 120, 100000);
rule('cyanid fri', 0.4, 1.5, 800);
rule('hexaklorbensen', 0.035, 0.1, 50);
rule('mtbe', 0.2, 0.6, 200);
rule('summa fenol och kresoler', 1.5, 5);
rule('summa klorfenoler (mono - penta)', 0.5, 3);
rule('summa mono- och diklorbensener', 1, 15);
rule('triklorbensener', 1, 10);
rule('summa tetra- och pentaklorbensener', 0.5, 2);
rule('diklormetan', 0.08, 0.25, 10000);
rule('dibromklormetan', 0.5, 2, 1000);
rule('bromdiklormetan', 0.06, 1, 1000);
rule('triklormetan', 0.4, 1.2, 10000);
rule('koltetraklorid|tetraklormetan|koltetraklorid (tetraklormetan)', 0.08, 0.35, 1000);
rule('1,2-dikloretan', 0.02, 0.06, 250);
rule('1,2-dibrometan', 0.0015, 0.025, 50);
rule('1,1,1-trikloretan', 5, 30, 1000);
rule('trikloreten', 0.2, 0.6, 1000);
rule('tetrakloreten', 0.4, 1.2, 1000);
rule('dinitrotoluen (2,4)|2,4-dinitrotoluen', 0.05, 0.5, 1000);
rule('ddt, ddd, dde', 0.1, 1);
rule('aldrin-dieldrin', 0.02, 0.18);
rule('kvintozen-pentakloranilin', 0.12, 0.4);
rule('organiska tennföreningar', 0.25, 0.5);
rule('tributyltenn (tbt)|tributyltenn', 0.15, 0.3);
rule('dibutyltenn (dbt)|dibutyltenn', 1.5, 5);
rule('monobutyltenn (mbt)|monobutyltenn', 0.25, 0.8);
rule('irgarol', 0.004, 0.015);
rule('diuron', 0.005, 0.08);


const baseline = [
  'arsenik', 'bly', 'kadmium', 'koppar', 'krom totalt', 'kvicksilver',
  'nickel', 'zink', 'pah-l', 'pah-m', 'pah-h',
];
const tiers = ['MRR', 'KM', 'MKM', 'IFA', 'FA'] as const;
type Tier = typeof tiers[number];

function classify(value: number, limits: Limits): Tier | null {
  if (limits.mrr !== undefined && value <= limits.mrr) return 'MRR';
  if (value <= limits.km) return 'KM';
  if (value <= limits.mkm) return 'MKM';
  if (limits.fa === undefined) return null;
  return value >= limits.fa ? 'FA' : 'IFA';
}

type Row = {
  name: string;
  result: string;
  unit: string;
  page: number;
  limits?: Limits;
  tier: Tier | null;
  uncertain: boolean;
};

const rowPattern = /^(.+?)\s+([<>≤≥]?\s*(?:\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?))\s*(mg\s*\/\s*kg(?:\s*TS)?|[µμu]g\s*\/\s*kg(?:\s*TS)?|mg\s*\/\s*l|[µμu]g\s*\/\s*l|g\s*\/\s*kg(?:\s*TS)?|%|pH)(?=\s|$)/iu;

type PageText = { num: number; text: string };
export type LabAnalysis = {
  matrix: string; soil: boolean; sample: string; marked: string; location: string; date: string; rows: Row[];
  missing: string[]; uncertain: string[]; incomplete: boolean; conflicts: boolean; unsupportedRows: boolean;
  tier: Tier | null; drivers: string[]; lab?: string; dateKind?: 'sampling' | 'arrival'; importNotes?: string[];
};

export function interpretLabPages(pages: PageText[]): LabAnalysis {
  const identities = new Set<string>();
  const matrices = new Set<string>();
  const rows: Row[] = [];
  const seen = new Set<string>();
  let marked = '';
  let location = '';
  let date = '';
  let unsupportedRows = false;
  for (const page of pages) {
    const source = page.text.normalize('NFKC');
    const pageIdentity = source.match(/^\s*Provnummer:\s*([\w-]+)/im)?.[1];
    if (pageIdentity) identities.add(pageIdentity);
    const pageMatrix = source.match(/^\s*Matris:\s*([^\n\t]+)/im)?.[1]?.trim();
    if (pageMatrix) matrices.add(pageMatrix);
    marked ||= source.match(/^\s*Provmärkning:\s*([^\n\t]+)/im)?.[1]?.trim() ?? '';
    location ||= source.match(/^\s*Provtagningsplats:\s*([^\n\t]+)/im)?.[1]?.trim() ?? '';
    date ||= source.match(/Provtagningsdatum\**\s+(\d{4}-\d{2}-\d{2})/i)?.[1] ?? '';
    let leaching = /(?:L\s*\/\s*S\s*[=:]?\s*(?:2|10)\b|EN\s*12457|perkolationstest)/i.test(source);
    for (const raw of source.split('\n')) {
      const line = raw.trim().replace(/\s+/g, ' ');
      if (!line) continue;
      if (/\b(?:utlakning|laktest|lakvatten|eluat)\b/i.test(line)) leaching = true;
      const match = line.match(rowPattern) ?? line.match(/^(.+?)\s+(Utgår|Ej analyserad|Ej bestämd)(?=\s|$)()/i);
      if (!match) {
        if (/^[^\t]+\t[<>≤≥]?\s*\d+(?:[.,]\d+)?\t[^\t]+\t.*\d+\s*%/.test(raw)) unsupportedRows = true;
        continue;
      }
      const [, name, result, rawUnit] = match;
      const unit = rawUnit.replace(/\s/g, '').toLowerCase();
      const dryWeight = /^(?:mg|μg|ug|g)\/kgts$/.test(unit);
      const limits = dryWeight && !leaching ? rules.get(name.toLowerCase()) : undefined;
      const key = [name.toLowerCase(), result.replace(/\s/g, '').replace(',', '.'), unit, leaching].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const value = Number(result.replace(/[<>≤≥\s]/g, '').replace(',', '.')) *
        (unit.startsWith('μg') || unit.startsWith('ug') ? 0.001 : unit.startsWith('g/') ? 1000 : 1);
      const upperBound = /^[<≤]/.test(result);
      const lowerBound = /^[>≥]/.test(result);
      const tier = limits && Number.isFinite(value) ? classify(value, limits) : null;
      const uncertain = Boolean(limits && (tier === null ||
        (upperBound && value > (limits.mrr ?? limits.km)) || (lowerBound && tier !== 'FA')));
      rows.push({ name, result, unit: dryWeight ? rawUnit.replace(/ts$/i, 'TS') : rawUnit, page: page.num,
        limits, tier: uncertain ? null : tier, uncertain });
    }
  }

  if (identities.size !== 1 || matrices.size !== 1 || !rows.length) {
    throw new Error('Välj en läsbar laboratorierapport i ett format som stöds. Skannade eller okända rapportformat behöver hanteras manuellt.');
  }
  const matrix = [...matrices][0];
  const soil = /^(?:jord|schaktmassor|matjord|jordmassor)$/i.test(matrix);
  const detectedRules = new Set(rows.filter(row => row.limits).map(row => row.limits));
  const missing = baseline.filter(name => !detectedRules.has(rules.get(name)));
  const ranked = rows.filter(row => row.tier !== null &&
    (row.limits?.mrr !== undefined || row.tier !== 'KM'));
  const highest = Math.max(-1, ...ranked.map(row => tiers.indexOf(row.tier!)));
  const uncertain = rows.filter(row => row.uncertain).map(row => row.name);
  const duplicate = rows.some((row, i) => row.limits &&
    rows.slice(0, i).some(previous => previous.limits === row.limits &&
      (previous.result !== row.result || previous.unit !== row.unit)));
  const incomplete = missing.length > 0 || uncertain.length > 0 || duplicate || unsupportedRows;
  return {
    matrix, soil, sample: [...identities][0], marked, location, date, rows, missing, uncertain, incomplete,
    lab: pages.some(page => /eurofins/i.test(page.text)) ? 'Eurofins' : 'Okänt laboratorium', dateKind: 'sampling',
    conflicts: duplicate,
    unsupportedRows,
    tier: highest >= 0 ? tiers[highest] : null,
    drivers: ranked.filter(row => tiers.indexOf(row.tier!) === highest)
      .sort((a, b) => pressure(b) - pressure(a)).map(row => row.name),
  };
}




// TEKOMO uses one column per sample and may continue a sample on another page.
// Restrict extraction to the results section, never the limit tables or narrative.
function interpretTekomoPages(pages: PageText[]): LabAnalysis[] {
  const full = pages.map(p => p.text).join('\n').normalize('NFKC');
  const location = full.match(/^\s*Objekt:\s*([^\n\t]+)/im)?.[1]?.trim() ?? '';
  const sampling = full.match(/^\s*Provtagningsdatum:\s*(\d{4}-\d{2}-\d{2})/im)?.[1];
  const arrival = full.match(/^\s*Ankomstdatum:\s*(\d{4}-\d{2}-\d{2})/im)?.[1];
  const date = sampling ?? arrival ?? '';
  const kind = /Analys av dioxin/i.test(full) ? 'Dioxin' : /Analys av PAH och olja/i.test(full) ? 'PAH/olja' : '';
  if (!location || !date || !kind) throw new Error('TEKOMO: okänd rapporttyp eller saknade provuppgifter.');
  const samples = new Map<string,{material:string; rows:Row[]}>();
  let inResults = false;
  const resultValue = /^[<>≤≥]?\s*\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?$/;
  for (const page of pages) {
    let ids: string[] = [], units: string[] = [], reading = false, limitsColumn = false;
    for (const raw of page.text.normalize('NFKC').split('\n')) {
      const line = raw.trim();
      if (/^Resultat\s*:/i.test(line)) { inResults = true; continue; }
      if (/^Utlåtande\s*:/i.test(line)) { inResults = false; reading = false; continue; }
      if (!inResults) continue;
      if (/^Adress\b/i.test(line)) { reading = false; break; }
      const cells = line.split(/\t+/).map(cell => cell.trim()).filter(Boolean);
      const headings = cells.map(cell => cell.match(/^(\d+)\.\s*(.+)$/u)).filter(m => m !== null);
      if (headings.length && headings.length >= cells.length - 1) {
        ids = headings.map(m => m[1]); units = []; reading = false; limitsColumn = false;
        for (const m of headings) {
          const material = m[2].split(',')[0].trim();
          const prior = samples.get(m[1]);
          if (prior && prior.material.toLowerCase() !== material.toLowerCase()) throw new Error('TEKOMO: motstridiga provrubriker.');
          if (!prior) samples.set(m[1], {material, rows:[]});
        }
        continue;
      }
      if (/^Parameter\b/i.test(line) && ids.length) {
        units = cells.slice(1,1+ids.length).map(cell => cell.match(/\((ng|mg|[µμu]g)\s*\/\s*kg(?:\s*TS)?\)/i)?.[0].slice(1,-1) ?? '');
        limitsColumn = cells.length === ids.length + 2 && /KM\s*\/\s*MKM/i.test(cells[cells.length-1]);
        if (units.length !== ids.length || units.some(unit=>!unit)) throw new Error('TEKOMO: okänd eller saknad enhet.');
        reading = true; continue;
      }
      if (!reading) continue;
      if (!line || /^Oljeföroreningar$|^PAH$/i.test(line)) { reading = false; continue; }
      const expected = ids.length + 1 + Number(limitsColumn);
      if (cells.length !== expected || !cells.slice(1,1+ids.length).every(value => resultValue.test(value))) {
        throw new Error('TEKOMO: en resultatrad kunde inte delas upp säkert.');
      }
      const name = cells[0].replace(/>\s+/g,'>');
      ids.forEach((id,index) => {
        const sample = samples.get(id)!;
        sample.rows.push({name, result: cells[index+1].replace(/\s/g,''), unit: units[index], page: page.num, tier:null, uncertain:false});
      });
    }
  }
  if (!samples.size || [...samples.values()].some(s=>!s.rows.length)) throw new Error('TEKOMO: inga fullständiga provresultat kunde läsas.');
  return [...samples].map(([id,s]) => ({
    lab:'TEKOMO', sample: 'TEKOMO ' + location + ' ' + date + ' ' + kind + ' P' + id,
    marked:'Prov '+id+' – '+s.material, location, date, dateKind: sampling ? 'sampling' : 'arrival',
    matrix:s.material, soil:false, rows:s.rows, missing:[], uncertain:[], incomplete:true,
    conflicts:false, unsupportedRows:false, tier:null, drivers:[],
    importNotes:[
      'TEKOMO: provnummer ' + id + ' i originalrapporten; Humla-referensen är sammansatt.',
      ...(sampling ? [] : ['Datum avser ankomst till laboratoriet; provtagningsdatum saknas.']),
      'Enheter och resultat återges från resultattabellen. Torrsubstansbas saknas eller är inte verifierad; ingen automatisk mark- eller avfallsklassning görs.',
      'Kontrollera originalets utlåtande, särskilt om provnummer eller material avviker från resultattabellen.',
    ],
  }));
}

export function interpretLabSamples(pages: PageText[]): LabAnalysis[] {
  const source = pages.map(page=>page.text).join('\n');
  if (/\bTEKOMO\s+AB\b|www\.tekomo\.com/i.test(source)) return interpretTekomoPages(pages);
  return [interpretLabPages(pages)];
}

function pressure(row: Row) {
  const limits = row.limits;
  const boundary = row.tier === 'MRR' ? limits?.mrr : row.tier === 'KM' ? limits?.km :
    row.tier === 'MKM' ? limits?.mkm : limits?.fa;
  return boundary ? parseFloat(row.result.replace(/[<>≤≥ ]/g, '').replace(',', '.')) *
    (/^[µμu]g/.test(row.unit) ? 0.001 : /^g/.test(row.unit) ? 1000 : 1) / boundary : 0;
}

export function labBadge(data: LabAnalysis) {
  if (data.tier === 'FA') return 'FA';
  if (!data.soil || data.incomplete || !data.tier) return 'Granska';
  return data.tier;
}

export function labSummary(data: LabAnalysis) {
  const notes = [...(data.importNotes ?? [])];
  if (data.tier) notes.push('Högsta påvisade jämförelsenivå: ' + data.tier +
    (data.drivers[0] ? ' (' + data.drivers[0] + ')' : '') + '.');
  if (!data.soil && !data.importNotes) notes.push('Markvärden visas som referens för ' + data.matrix + '. Bedöm materialet separat.');
  if (data.missing.length) notes.push('Saknas i MRR-panelen: ' + data.missing.join(', ') + '.');
  if (data.uncertain.length) notes.push('Osäkra resultat eller ofullständiga haltgränser: ' + data.uncertain.join(', ') + '.');
  if (data.conflicts) notes.push('Motstridiga analysrader finns för samma ämne.');
  if (data.unsupportedRows) notes.push('Kontrollera hela originalrapporten. Vissa rader kunde inte avläsas säkert.');
  notes.push('Haltjämförelse per prov. Mottagning, riskbedömning och avfallskod bedöms separat. MRR kan även kräva bedömning av utlakning.');
  return notes;
}

export function labCells(row: Row) {
  const limit = (value?: number) => value === undefined ? '-' : String(value).replace('.', ',');
  return [row.name, row.result + (row.unit ? ' ' + row.unit : ''), limit(row.limits?.mrr),
    limit(row.limits?.km), limit(row.limits?.mkm),
    row.limits?.fa === undefined ? '-' : '< ' + limit(row.limits.fa),
    row.limits?.fa === undefined ? '-' : '≥ ' + limit(row.limits.fa),
    row.uncertain ? 'Osäker' : row.tier ?? '-', String(row.page)];
}

export const labColumns = ['Parameter', 'Resultat', 'MRR', 'KM', 'MKM', 'IFA*', 'FA', 'Nivå', 'Sida'];
export const labLimitNote = '* IFA avser en halt över MKM och under FA. Jämförelsevärden i mg/kg TS.';

type Glyph = { str: string; transform: number[]; width: number };

export function labPageText(items: (Glyph | object)[]) {
  const lines: { y: number; cells: Glyph[] }[] = [];
  for (const item of items) {
    if (!('str' in item)) continue;
    const glyph = item as Glyph;
    if (!glyph.str.trim()) continue;
    const y = glyph.transform[5];
    const line = lines.find(line => Math.abs(line.y - y) < 1.8);
    if (line) line.cells.push(glyph);
    else lines.push({ y, cells: [glyph] });
  }
  return lines.sort((a, b) => b.y - a.y).map(line => {
    let right = 0;
    let text = '';
    for (const cell of line.cells.sort((a, b) => a.transform[4] - b.transform[4])) {
      const left = cell.transform[4];
      text += (text && left - right > 3 ? '\t' : '') + cell.str;
      right = left + cell.width;
    }
    return text;
  }).join('\n');
}

export function savedLabReport(data: LabAnalysis) {
  return [
    'Haltklassning: ' + labBadge(data),
    'Prov: ' + data.sample + ' · ' + data.matrix + ' · ' + data.date,
    ...(data.lab ? ['Laboratorium: ' + data.lab] : []),
    ...labSummary(data),
    '',
    labColumns.join(' | '),
    ...data.rows.map(row => labCells(row).join(' | ')),
    '',
    labLimitNote,
    ...labSources,
  ].join('\n');
}

