export type Partner = 'stena' | 'bjorklunds-grus' | 'flexilast';
export type ReviewState = 'todo' | 'in_progress' | 'reviewed';

export const sourceLabels = {
 matched: 'Verifierad mot PDF',
 missing: 'Saknas i PDF-avräkning',
 review: 'Avvikelse eller osäker koppling',
 outside: 'Utanför avräkningarnas datum',
 no_workify: 'Workify-koppling saknas',
 waiting: 'Inväntar verifierad PDF',
};

export type WeeklyRow = {
 id: string;
 fingerprint: string;
 day: string;
 registration: string | null;
 workify_order: string | null;
 reference: string | null;
 article_comment?: string | null;
 workify_amount: number | null;
 settled_amount: number | null;
 pdf_verified: boolean;
 source_status: keyof typeof sourceLabels;
 invoice: string | null;
 coverage: string | null;
 revision: number;
 review_state: ReviewState;
 changed_since_review: boolean;
 note: string | null;
 corrected_registration: string | null;
 corrected_reference: string | null;
};

export type WeeklyReport = {ready: boolean; rows: WeeklyRow[]};

export function reviewStatus(row: WeeklyRow) {
 if (row.changed_since_review) return 'changed';
 if (row.review_state === 'reviewed') return 'approved';
 if (row.review_state === 'in_progress') return 'progress';
 if (row.revision === 0 && row.pdf_verified && row.source_status === 'matched') return 'automatic';
 return 'remaining';
}

const dayMs = 86_400_000;

export function weekFor(day: string) {
 const date = new Date(day + 'T00:00:00Z');
 const monday = date.getTime() - ((date.getUTCDay() + 6) % 7) * dayMs;
 const thursday = new Date(monday + 3 * dayMs);
 const year = thursday.getUTCFullYear();
 const number = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / (7 * dayMs)) + 1;
 return {
  monday: new Date(monday).toISOString().slice(0, 10),
  sunday: new Date(monday + 6 * dayMs).toISOString().slice(0, 10),
  label: `Vecka ${number}, ${year}`,
 };
}
