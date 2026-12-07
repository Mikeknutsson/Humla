export type Direction = 'external' | 'internal';
export type BudgetKind = 'reference' | 'working' | 'scenario' | 'approved' | 'forecast';

export interface BudgetVersion {
  id: string;
  fiscal_year: number;
  name: string;
  version: number;
  revision: number;
  kind: BudgetKind;
  created_at: string;
  source_version: string | null;
}

export interface BudgetUnit {
  period: string;
  unit_id: string;
  object_id: string | null;
  unit_name: string;
  business_group: string;
  cost_center: string | null;
  margin_target: number | null;
}

export interface BudgetLine {
  id: number;
  object_id: string | null;
  unit_name: string;
  business_group: string;
  cost_center: string;
  period: string;
  kind: 'revenue' | 'cost';
  category: string;
  direction: Direction;
  amount: number;
  margin_target: number | null;
  factor_source?: 'unit' | 'group' | 'even' | 'unassigned';
  actual?: boolean;
  note?: string;
}

export interface MonthlyFact extends Omit<BudgetLine, 'id' | 'amount' | 'margin_target' | 'actual'> {
  fiscal_year: number;
  actual: number;
  normalized: number;
  rows: number;
}

export interface BudgetDetail extends BudgetVersion {
  budget: BudgetLine[];
  basis: {
    generation: string;
    synced_at: string;
    history_years: number[];
    closed_through: string;
    units: BudgetUnit[];
    monthly: MonthlyFact[];
    coverage: {period: string; cost_center: string; kind: 'revenue' | 'cost'; rows: number}[];
    one_offs: {fact_id: string; occurred_on: string; cost_center: string; account: string; source: string; amount: number; excluded: boolean}[];
  };
  changes: {revision: number; changed_at: string; action: string; details: Record<string, unknown>}[];
}

export const centers: Record<string,string> = {'20': 'Sortergården', '30': 'Transport'};
export const kinds: Record<BudgetKind,string> = {
  reference: 'Historisk referensbudget', working: 'Arbetsbudget', scenario: 'Scenario',
  approved: 'Fastställd budget', forecast: 'Rullande prognos',
};

export const categories: Record<string,string> = {
  transport: 'Transport', material: 'Material och ballast', tipp_deponi: 'Tipp och deponi',
  personnel: 'Personal', fuel: 'Bränsle', service_repair: 'Service och reparation',
  fixed: 'Fasta kostnader', depreciation: 'Avskrivningar', management: 'Arbetsledning',
  overhead: 'Overhead', hired: 'Inhyrda resurser', other: 'Övrigt', unclassified: 'Ej klassificerat',
};

export const finance = new Intl.NumberFormat('sv-SE', {style:'currency',currency:'SEK',maximumFractionDigits:0});
export const percent = new Intl.NumberFormat('sv-SE', {maximumFractionDigits:1, minimumFractionDigits:1});
const month = new Intl.DateTimeFormat('sv-SE', {month:'short',timeZone:'UTC'});

export function monthsFor(year: number) {
  return Array.from({length: 12}, (_, index) => {
    const date = new Date(Date.UTC(year, index + 8, 1));
    return {period: date.toISOString().slice(0,10), label: month.format(date).replace('.', '')};
  });
}

export function totals(lines: Pick<BudgetLine,'kind'|'amount'|'category'>[]) {
  let revenue = 0;
  let cost = 0;
  let overhead = 0;
  for (const line of lines) {
    const ore = Math.round(line.amount * 100);
    if (line.kind === 'revenue') revenue += ore;
    else {
      cost += ore;
      if (line.category === 'overhead') overhead += ore;
    }
  }
  return {
    revenue: revenue / 100, cost: cost / 100, result: (revenue - cost) / 100,
    beforeOverhead: (revenue - cost + overhead) / 100,
    margin: revenue > 0 ? (revenue - cost) * 100 / revenue : null,
  };
}

export function seasonShares(amounts: number[]) {
  const values = amounts.map(value => Math.max(0, Math.round(value * 100)));
  const total = values.reduce((sum,value) => sum + value, 0);
  if (!total) return null;
  let cumulative = 0;
  return values.map(value => {
    const previous = Math.round(cumulative * 10000 / total);
    cumulative += value;
    return Math.round(cumulative * 10000 / total) - previous;
  });
}

export const referenceShares = [
  [9,8,8,3], [10,8,9,3], [10,9,12,5], [7,6,8,2], [7,7,6,6], [7,9,7,10],
  [9,7,8,8], [9,12,8,13], [9,9,9,12], [9,12,9,17], [5,6,6,10], [9,7,10,11],
];

export type BudgetFilters = {center?:string;unit?:string;month?:string;direction?:string};

export function budgetMatches(closedThrough:string, filters:BudgetFilters) {
  return (line:Pick<BudgetLine,'object_id'|'period'|'cost_center'|'direction'>) =>
    (!filters.center||line.cost_center===filters.center) && (!filters.unit||line.object_id===filters.unit) &&
    (!filters.direction||line.direction===filters.direction) &&
    (!filters.month||(filters.month==='ytd'?line.period<=closedThrough:line.period===filters.month));
}
