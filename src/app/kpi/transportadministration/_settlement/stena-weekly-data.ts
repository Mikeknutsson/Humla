import 'server-only';

import type {createClient} from '@/lib/supabase/server';
import type {RowReview} from '../avrakningskontroll/review';
import type {WeeklyReport, WeeklyRow} from './weekly-types';

type StenaRow = RowReview & {
 id: string;
 date: string;
 registration: string | null;
 booking: string | null;
 fallback_fact_id: string | null;
 workify_orders: string[] | null;
 workify: number | null;
 history: number | null;
 settled: number | null;
 settled_file: string | null;
 review_reason: string | null;
 status: string;
};
type Correction = Pick<WeeklyRow, 'fingerprint' | 'corrected_registration' | 'corrected_reference'>;
const existingPageSize = 80;

export async function stenaWeeklyData(db: Awaited<ReturnType<typeof createClient>>, tenant: string, month: string): Promise<WeeklyReport | null> {
 const fetchPage = (page: number) => db.rpc('hub_stena_settlement_workspace_search', {
  p_tenant: tenant, p_month: month + '-01', p_page: page, p_only_review: false, p_search: '',
 });
 const first = await fetchPage(0);
 if (first.error || !first.data) return null;
 const rows = first.data.rows as StenaRow[];
 const pageCount = Math.ceil(first.data.filtered_count / existingPageSize);
 for (let page = 1; page < pageCount; page += 4) {
  const batch = await Promise.all(Array.from({length: Math.min(4, pageCount - page)}, (_, index) => fetchPage(page + index)));
  if (batch.some(result => result.error || !result.data)) return null;
  rows.push(...batch.flatMap(result => result.data.rows as StenaRow[]));
 }
 const workifyRows = rows.filter(row => row.workify !== null);
 const [corrections, comments] = await Promise.all([
  db.rpc('hub_workify_weekly_review_workspace', {
   p_tenant: tenant, p_partner: 'stena', p_row_ids: workifyRows.map(row => row.id),
  }),
  db.rpc('hub_workify_weekly_article_comments', {
   p_tenant: tenant, p_partner: 'stena', p_stena_rows: workifyRows.map(({id,fallback_fact_id}) => ({id,fallback_fact_id})),
  }),
 ]);
 if (corrections.error || comments.error) return null;
 const articleComments = comments.data as Record<string,string>;
 const byId = new Map((corrections.data as Array<Correction & {row_id: string}>).map(row => [row.row_id, row]));
 return {
  ready: first.data.report_available,
  rows: workifyRows.map(row => {
   const correction = byId.get(row.id);
   const active = correction?.fingerprint === row.fingerprint ? correction : undefined;
   const source: WeeklyRow['source_status'] = row.settled !== null
    ? row.review_reason ? 'review' : 'matched'
    : row.status === 'multiple_bookings' || row.review_reason === 'history_difference'
     ? 'review'
     : row.status === 'workify_only' || row.history === null ? 'missing' : 'waiting';
   return {
    id: row.id, fingerprint: row.fingerprint, day: row.date, registration: row.registration,
    workify_order: row.workify_orders?.join(', ') || null, reference: row.booking, article_comment: articleComments[row.id] ?? null,
    workify_amount: row.workify, settled_amount: row.settled, source_status: source,
    invoice: row.settled_file, coverage: null, revision: row.revision, review_state: row.review_state,
    changed_since_review: row.changed_since_review, note: row.note,
    corrected_registration: active?.corrected_registration ?? null,
    corrected_reference: active?.corrected_reference ?? null,
   };
  }),
 };
}
