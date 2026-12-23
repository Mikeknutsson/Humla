export const chronicCodes = ['H410', 'H411', 'H412', 'H413'] as const;
export type ChronicCode = typeof chronicCodes[number];
export type Substance = { id: number; name: string; amount: string; h400: boolean; h420: boolean; chronic: ChronicCode | '' };

function numeric(input: string) {
  const clean = input.trim();
  return /^\d+(?:[.,]\d+)?$/.test(clean) ? Number(clean.replace(',', '.')) : NaN;
}

export function evaluateHp14(substances: Substance[], dry: boolean, solids: string) {
  const fraction = dry ? numeric(solids) / 100 : 1;
  if (!(fraction > 0 && fraction <= 1)) throw Error('Ange torrsubstans över 0 och högst 100 %.');
  const names = new Set<string>();
  const entries = substances.map(row => {
    const name = row.name.trim();
    const identity = name.toLowerCase().replace(/\s+/g, ' ');
    const amount = numeric(row.amount) * fraction;
    if (!name || (!row.h400 && !row.h420 && !row.chronic) || !Number.isFinite(amount) || amount > 1_000_000) {
      throw Error('Ange ämne, uppmätt halt i mg/kg och minst en verifierad farokod på varje rad.');
    }
    if (names.has(identity)) throw Error('Ämnet ' + name + ' är inlagt flera gånger.');
    names.add(identity);
    const chronic = row.chronic && amount >= (row.chronic === 'H410' ? 1000 : 10000) ? row.chronic : '';
    return { name, amount, acute: row.h400 && amount >= 1000 ? amount : 0, ozone: row.h420 ? amount : 0,
      chronic: chronic ? amount : 0, weighted: chronic === 'H410' ? 100 * amount : chronic === 'H411' ? 10 * amount : chronic === 'H412' ? amount : 0 };
  });
  const sum = (key: 'acute' | 'chronic' | 'weighted') => entries.reduce((total, entry) => total + entry[key], 0);
  const individual = entries.reduce((max, entry) => Math.max(max, entry.ozone), 0);
  return [
    { label: 'H420 · högsta enskilda halt', value: individual, limit: 1000, names: entries.filter(entry => entry.ozone === individual && individual > 0).map(e => e.name) },
    { label: 'H400 · akut summa', value: sum('acute'), limit: 250000, names: entries.filter(e => e.acute > 0).map(e => e.name) },
    { label: 'H410–H412 · viktad kronisk summa', value: sum('weighted'), limit: 250000, names: entries.filter(e => e.weighted > 0).map(e => e.name) },
    { label: 'H410–H413 · oviktad kronisk summa', value: sum('chronic'), limit: 250000, names: entries.filter(e => e.chronic > 0).map(e => e.name) },
  ].map(rule => ({ ...rule, met: rule.value >= rule.limit, value: rule.value / 10000, limit: rule.limit / 10000 }));
}
