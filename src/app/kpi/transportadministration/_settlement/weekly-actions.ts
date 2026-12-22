'use server';

import {createClient} from '@/lib/supabase/server';
import type {Partner, ReviewState} from './weekly-types';

export async function saveWeeklyReview(input: {
 partner: Partner; id: string; fingerprint: string; revision: number; day: string;
 state: ReviewState; note: string; registration: string; reference: string;
}) {
 const note=input.note.trim();
 if (input.state==='reviewed'&&!note) return 'Skriv en kort anteckning om vad du har kontrollerat.';
 const db = await createClient();
 const {data: {user}} = await db.auth.getUser();
 if (!user) return 'Din session har gått ut. Logga in igen.';
 const {data: member} = await db.from('hub_tenant_members').select('tenant_id')
  .eq('user_id', user.id).eq('status', 'active').maybeSingle();
 if (!member) return 'Aktiv arbetsyta saknas.';
 const {error} = await db.rpc('hub_save_workify_weekly_review', {
  p_tenant: member.tenant_id, p_partner: input.partner, p_row_id: input.id,
  p_fingerprint: input.fingerprint, p_revision: input.revision, p_day: input.day,
  p_state: input.state, p_note: note, p_registration: input.registration, p_reference: input.reference,
 });
 if (error?.code === '40001') return 'Raden har ändrats. Ladda om underlaget och kontrollera den igen.';
 if (error?.code === '42501') return 'Din behörighet räcker inte för att spara granskningen.';
 if (error?.code === '22023') return 'Kontrollera registreringsnumret, referensen och anteckningen.';
 if (error) return 'Granskningen kunde inte sparas. Försök igen.';
 return null;
}
