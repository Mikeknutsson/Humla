import 'server-only';

import {fortnoxStore, type FortnoxOwner} from './server';
import type {SawInvoiceCoverage} from './saw-invoices';

export async function saveSawControl(member: FortnoxOwner, coverage: SawInvoiceCoverage) {
  try {
    await fortnoxStore(member, 'save_saw', {id: coverage.from + '_' + coverage.to, payload: coverage});
  } catch {
    throw Error('Underlaget gick inte att spara.');
  }
}

export async function readSawControl(member: FortnoxOwner, from: string, to: string) {
  const state = await fortnoxStore<{
    connected: boolean; snapshot: {payload: SawInvoiceCoverage; fetched_at: string} | null;
  }>(member, 'read_saw', {from, to});
  return {connected: state.connected, snapshot: state.snapshot ? {
    ...state.snapshot.payload, fetchedAt: state.snapshot.fetched_at,
  } : null};
}
